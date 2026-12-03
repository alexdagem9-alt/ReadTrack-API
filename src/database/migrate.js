
import { pathToFileURL } from 'node:url';
import pool from '../config/db.js';

export async function runMigrations() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Add RBAC and account status columns
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'user',
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    `);

    // 2. Ensure role constraint exists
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

    // 3. Create services_config table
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

    // 4. Create audit_logs table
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

    // 5. Create helpful indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
      CREATE INDEX IF NOT EXISTS idx_books_user_id ON books(user_id);
      CREATE INDEX IF NOT EXISTS idx_reading_progress_book_id ON reading_progress(book_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
    `);

    // 6. Seed default service toggles
    await client.query(`
      INSERT INTO services_config (service_key, display_name, description, is_enabled)
      VALUES
        ('registration', 'User Self-Registration', 'Allows new readers to register public accounts via /api/users/register.', TRUE),
        ('books', 'Book Library Service', 'Enables creating, updating, listing, and deleting books via /api/books.', TRUE),
        ('reading_progress', 'Reading Progress Service', 'Enables logging and viewing reading sessions via /api/reading-progress.', TRUE),
        ('maintenance_mode', 'Platform Maintenance Mode', 'Restricts non-admin API traffic with 503 Maintenance notices while keeping Admin & Super Admin access active.', FALSE)
      ON CONFLICT (service_key) DO NOTHING;
    `);

    await client.query('COMMIT');
    console.log('RBAC & services migration completed successfully.');

  } catch (err) {
    await client.query('ROLLBACK');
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
