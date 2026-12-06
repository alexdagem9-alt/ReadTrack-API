export const MIGRATION_ID = '002_digital_library_upgrade';

/**
 * Upgrade schema for external book discovery, rights classification,
 * personal bookshelf, automatic reading sessions, bookmarks, and provider cache.
 * Preserves all existing core tables (users, books, reading_progress, services_config, audit_logs).
 */
export async function up(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(100) PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS catalog_books (
      id SERIAL PRIMARY KEY,
      source VARCHAR(40) NOT NULL,
      source_id VARCHAR(120) NOT NULL,
      canonical_key VARCHAR(255) NOT NULL,
      title VARCHAR(500) NOT NULL,
      subtitle VARCHAR(500),
      authors JSONB NOT NULL DEFAULT '[]'::jsonb,
      description TEXT,
      subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
      categories JSONB NOT NULL DEFAULT '[]'::jsonb,
      language VARCHAR(20) NOT NULL DEFAULT 'en',
      published_year INTEGER,
      isbn_10 VARCHAR(20),
      isbn_13 VARCHAR(20),
      cover_url TEXT,
      page_count INTEGER,
      download_count INTEGER NOT NULL DEFAULT 0,
      copyright_status VARCHAR(60) NOT NULL DEFAULT 'unknown',
      license_type VARCHAR(120),
      rights_verified BOOLEAN NOT NULL DEFAULT FALSE,
      reading_access VARCHAR(40) NOT NULL DEFAULT 'metadata_only'
        CHECK (reading_access IN (
          'verified_public_domain',
          'openly_licensed',
          'authorized_full_text',
          'external_preview',
          'metadata_only',
          'restricted'
        )),
      reading_url TEXT,
      epub_url TEXT,
      pdf_url TEXT,
      formats JSONB NOT NULL DEFAULT '{}'::jsonb,
      download_allowed BOOLEAN NOT NULL DEFAULT FALSE,
      attribution TEXT,
      rights_checked_at TIMESTAMP,
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
      moderated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      moderated_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (source, source_id)
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS user_library (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      catalog_book_id INTEGER NOT NULL REFERENCES catalog_books(id) ON DELETE CASCADE,
      shelf_status VARCHAR(30) NOT NULL DEFAULT 'want_to_read'
        CHECK (shelf_status IN ('currently_reading', 'want_to_read', 'completed', 'paused')),
      preferred_format VARCHAR(16) NOT NULL DEFAULT 'epub'
        CHECK (preferred_format IN ('epub', 'pdf')),
      current_position TEXT,
      current_chapter VARCHAR(255),
      current_page INTEGER NOT NULL DEFAULT 0,
      total_pages INTEGER NOT NULL DEFAULT 0,
      completion_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00
        CHECK (completion_percent >= 0 AND completion_percent <= 100),
      total_time_seconds INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMP,
      last_read_at TIMESTAMP,
      completed_at TIMESTAMP,
      added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, catalog_book_id)
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS reading_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_library_id INTEGER NOT NULL REFERENCES user_library(id) ON DELETE CASCADE,
      catalog_book_id INTEGER NOT NULL REFERENCES catalog_books(id) ON DELETE CASCADE,
      session_key VARCHAR(80),
      format VARCHAR(16) NOT NULL DEFAULT 'epub'
        CHECK (format IN ('epub', 'pdf')),
      start_position TEXT,
      end_position TEXT,
      current_page INTEGER NOT NULL DEFAULT 0,
      total_pages INTEGER NOT NULL DEFAULT 0,
      pages_read INTEGER NOT NULL DEFAULT 0,
      progress_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00
        CHECK (progress_percent >= 0 AND progress_percent <= 100),
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      session_date DATE NOT NULL DEFAULT CURRENT_DATE,
      started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ended_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, session_key)
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS bookmarks (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_library_id INTEGER NOT NULL REFERENCES user_library(id) ON DELETE CASCADE,
      format VARCHAR(16) NOT NULL DEFAULT 'epub'
        CHECK (format IN ('epub', 'pdf')),
      position TEXT NOT NULL,
      page_number INTEGER,
      chapter_title VARCHAR(255),
      label VARCHAR(150),
      excerpt TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS book_provider_cache (
      cache_key VARCHAR(255) PRIMARY KEY,
      provider VARCHAR(40) NOT NULL,
      query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
      payload JSONB NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_catalog_books_canonical_key ON catalog_books(canonical_key);
    CREATE INDEX IF NOT EXISTS idx_catalog_books_language ON catalog_books(language);
    CREATE INDEX IF NOT EXISTS idx_catalog_books_reading_access ON catalog_books(reading_access);
    CREATE INDEX IF NOT EXISTS idx_catalog_books_featured_visible ON catalog_books(is_featured, is_hidden);
    CREATE INDEX IF NOT EXISTS idx_catalog_books_fts ON catalog_books
      USING GIN (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(authors::text, '') || ' ' || coalesce(subjects::text, '')));

    CREATE INDEX IF NOT EXISTS idx_user_library_user_status ON user_library(user_id, shelf_status);
    CREATE INDEX IF NOT EXISTS idx_user_library_last_read ON user_library(user_id, last_read_at DESC);

    CREATE INDEX IF NOT EXISTS idx_reading_sessions_user_date ON reading_sessions(user_id, session_date DESC);
    CREATE INDEX IF NOT EXISTS idx_reading_sessions_library_ended ON reading_sessions(user_library_id, ended_at DESC);

    CREATE INDEX IF NOT EXISTS idx_bookmarks_user_library ON bookmarks(user_id, user_library_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_book_provider_cache_expires ON book_provider_cache(expires_at);
  `);

  await client.query(`
    INSERT INTO services_config (service_key, display_name, description, is_enabled)
    VALUES
      ('catalog_search', 'External Catalog Discovery', 'Enables searching and browsing public-domain and open-access book catalogs via /api/catalog.', TRUE),
      ('digital_reader', 'In-App Digital Reader', 'Enables the built-in EPUB and PDF reader for verified public-domain and authorized full-text books.', TRUE)
    ON CONFLICT (service_key) DO NOTHING;
  `);

  await client.query(
    `INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`,
    [MIGRATION_ID]
  );
}

/**
 * Reverses only the Phase 2 digital library upgrade tables and feature toggles.
 * Leaves all legacy core tables and existing user data completely untouched.
 */
export async function down(client) {
  await client.query(`
    DROP TABLE IF EXISTS book_provider_cache;
    DROP TABLE IF EXISTS bookmarks;
    DROP TABLE IF EXISTS reading_sessions;
    DROP TABLE IF EXISTS user_library;
    DROP TABLE IF EXISTS catalog_books;
  `);

  await client.query(
    `DELETE FROM services_config WHERE service_key = ANY($1)`,
    [['catalog_search', 'digital_reader']]
  );

  await client.query(`
    DELETE FROM schema_migrations WHERE id = $1
  `, [MIGRATION_ID]).catch(() => {});
}
