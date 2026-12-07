import { pathToFileURL } from 'node:url';
import bcrypt from 'bcrypt';
import pool from '../config/db.js';
import { up as applyDigitalLibraryUpgrade } from './migrations/002_digital_library_upgrade.js';

export async function runMigrations() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Serialize concurrent boots (e.g., Render zero-downtime rolling deploys)
    await client.query('SELECT pg_advisory_xact_lock(847291)');

    // 1. Ensure core tables exist on fresh databases (e.g., new Supabase project)
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS books (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        author VARCHAR(150),
        total_pages INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS reading_progress (
        id SERIAL PRIMARY KEY,
        book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
        pages_read INTEGER NOT NULL DEFAULT 0,
        reading_date DATE DEFAULT CURRENT_DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Add RBAC and account status columns if upgrading an older database
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'user',
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
    `);

    // 3. Ensure role constraint exists
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check'
        ) THEN
          ALTER TABLE users
            ADD CONSTRAINT users_role_check
            CHECK (role IN ('user', 'admin', 'super_admin'));
        END IF;
      END
      $$;
    `);

    // 4. Create services_config table
    await client.query(`
      CREATE TABLE IF NOT EXISTS services_config (
        service_key VARCHAR(64) PRIMARY KEY,
        display_name VARCHAR(120) NOT NULL,
        description TEXT,
        is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 5. Create audit_logs table
    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        action VARCHAR(80) NOT NULL,
        target_type VARCHAR(40),
        target_id VARCHAR(64),
        details JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6. Create helpful indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
      CREATE INDEX IF NOT EXISTS idx_books_user_id ON books(user_id);
      CREATE INDEX IF NOT EXISTS idx_reading_progress_book_id ON reading_progress(book_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
    `);

    // 7. Seed default service toggles
    await client.query(`
      INSERT INTO services_config (service_key, display_name, description, is_enabled)
      VALUES
        ('registration', 'User Self-Registration', 'Allows new readers to register public accounts via /api/users/register.', TRUE),
        ('books', 'Book Library Service', 'Enables creating, updating, listing, and deleting books via /api/books.', TRUE),
        ('reading_progress', 'Reading Progress Service', 'Enables logging and viewing reading sessions via /api/reading-progress.', TRUE),
        ('maintenance_mode', 'Platform Maintenance Mode', 'Restricts non-admin API traffic with 503 Maintenance notices while keeping Admin & Super Admin access active.', FALSE)
      ON CONFLICT (service_key) DO NOTHING;
    `);

    // 8. Optional env-driven Super Admin bootstrap (never uses hardcoded credentials)
    const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    const adminUsername = (process.env.BOOTSTRAP_ADMIN_USERNAME?.trim() || 'super_admin').slice(0, 50);

    if (adminEmail && typeof adminPassword === 'string' && adminPassword.length >= 8) {
      const existingAdmin = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
        [adminEmail]
      );
      if (existingAdmin.rows.length === 0) {
        const hash = await bcrypt.hash(adminPassword, 10);
        await client.query(
          `INSERT INTO users (username, email, password_hash, role, is_active)
           VALUES ($1, $2, $3, 'super_admin', TRUE)`,
          [adminUsername, adminEmail, hash]
        );
        console.log(`Bootstrapped super_admin account for ${adminEmail}.`);
      }
    }

    // 9. Apply Phase 2+ digital library schema extensions (non-destructive, idempotent)
    await applyDigitalLibraryUpgrade(client);

    await client.query('COMMIT');
    console.log('Database schema & RBAC migration completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then(() => pool.end())
    .catch(() => process.exit(1));
}
