import pool from '../config/db.js';
import { isEligibleForInternalReader } from '../utils/rightsClassifier.js';

const VALID_STATUSES = new Set(['currently_reading', 'want_to_read', 'completed', 'paused']);
const VALID_FORMATS = new Set(['epub', 'pdf']);
const MAX_PG_INT = 2147483647;

function parseId(val) {
  const n = Number.parseInt(val, 10);
  return Number.isInteger(n) && n > 0 && n <= MAX_PG_INT ? n : null;
}

function formatShelfRow(row) {
  if (!row) return null;
  const book = {
    id: row.catalog_book_id,
    source: row.source,
    source_id: row.source_id,
    title: row.title,
    subtitle: row.subtitle,
    authors: row.authors,
    description: row.description,
    subjects: row.subjects,
    categories: row.categories,
    language: row.language,
    published_year: row.published_year,
    cover_url: row.cover_url,
    page_count: row.page_count,
    copyright_status: row.copyright_status,
    license_type: row.license_type,
    rights_verified: row.rights_verified,
    reading_access: row.reading_access,
    reading_url: row.reading_url,
    epub_url: row.epub_url,
    pdf_url: row.pdf_url,
    formats: row.formats,
    download_allowed: row.download_allowed,
    attribution: row.attribution,
    rights_checked_at: row.rights_checked_at,
  };
  book.eligible_for_reader = isEligibleForInternalReader(book);

  return {
    id: row.id,
    user_id: row.user_id,
    catalog_book_id: row.catalog_book_id,
    shelf_status: row.shelf_status,
    preferred_format: row.preferred_format,
    current_position: row.current_position,
    current_chapter: row.current_chapter,
    current_page: row.current_page,
    total_pages: row.total_pages,
    completion_percent: Number(row.completion_percent || 0),
    total_time_seconds: row.total_time_seconds,
    started_at: row.started_at,
    last_read_at: row.last_read_at,
    completed_at: row.completed_at,
    added_at: row.added_at,
    updated_at: row.updated_at,
    book,
  };
}

const SELECT_SHELF_BASE = `
  SELECT
    ul.*,
    cb.source,
    cb.source_id,
    cb.title,
    cb.subtitle,
    cb.authors,
    cb.description,
    cb.subjects,
    cb.categories,
    cb.language,
    cb.published_year,
    cb.cover_url,
    cb.page_count,
    cb.copyright_status,
    cb.license_type,
    cb.rights_verified,
    cb.reading_access,
    cb.reading_url,
    cb.epub_url,
    cb.pdf_url,
    cb.formats,
    cb.download_allowed,
    cb.attribution,
    cb.rights_checked_at
  FROM user_library ul
  JOIN catalog_books cb ON cb.id = ul.catalog_book_id
`;

// GET /api/library
export const getMyLibrary = async (req, res) => {
  try {
    const userId = req.user.id;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'recent';

    const conditions = ['ul.user_id = $1', 'cb.is_hidden = FALSE'];
    const params = [userId];

    if (VALID_STATUSES.has(status)) {
      params.push(status);
      conditions.push(`ul.shelf_status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(cb.title ILIKE $${params.length} OR cb.authors::text ILIKE $${params.length})`);
    }

    let orderClause = 'COALESCE(ul.last_read_at, ul.added_at) DESC, ul.id DESC';
    if (sort === 'title') {
      orderClause = 'LOWER(cb.title) ASC, ul.id DESC';
    } else if (sort === 'progress') {
      orderClause = 'ul.completion_percent DESC, ul.updated_at DESC';
    } else if (sort === 'added') {
      orderClause = 'ul.added_at DESC, ul.id DESC';
    }

    const result = await pool.query(
      `${SELECT_SHELF_BASE}
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${orderClause}`,
      params
    );

    const items = result.rows.map(formatShelfRow);
    return res.status(200).json({
      count: items.length,
      items,
    });
  } catch (error) {
    console.error('Get user library error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/library/by-catalog/:catalogBookId
export const getLibraryItemByCatalogId = async (req, res) => {
  try {
    const catalogBookId = parseId(req.params.catalogBookId);
    if (!catalogBookId) {
      return res.status(400).json({ message: 'Invalid catalog book ID' });
    }

    const result = await pool.query(
      `${SELECT_SHELF_BASE}
       WHERE ul.user_id = $1 AND ul.catalog_book_id = $2 AND cb.is_hidden = FALSE`,
      [req.user.id, catalogBookId]
    );

    if (result.rows.length === 0) {
      return res.status(200).json({ item: null });
    }

    return res.status(200).json({ item: formatShelfRow(result.rows[0]) });
  } catch (error) {
    console.error('Get library item by catalog id error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/library/:id
export const getLibraryItem = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid library item ID' });
    }

    const result = await pool.query(
      `${SELECT_SHELF_BASE}
       WHERE ul.id = $1 AND ul.user_id = $2 AND cb.is_hidden = FALSE`,
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Bookshelf entry not found' });
    }

    const [sessionsRes, bookmarksRes] = await Promise.all([
      pool.query(
        `SELECT * FROM reading_sessions
         WHERE user_library_id = $1 AND user_id = $2
         ORDER BY ended_at DESC, id DESC
         LIMIT 25`,
        [id, req.user.id]
      ),
      pool.query(
        `SELECT * FROM bookmarks
         WHERE user_library_id = $1 AND user_id = $2
         ORDER BY created_at DESC, id DESC`,
        [id, req.user.id]
      ),
    ]);

    return res.status(200).json({
      item: formatShelfRow(result.rows[0]),
      sessions: sessionsRes.rows,
      bookmarks: bookmarksRes.rows,
    });
  } catch (error) {
    console.error('Get library item error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// POST /api/library
export const addToLibrary = async (req, res) => {
  try {
    const { catalog_book_id, shelf_status = 'want_to_read', preferred_format } = req.body || {};
    const catalogBookId = parseId(catalog_book_id);
    if (!catalogBookId) {
      return res.status(400).json({ message: 'Valid catalog_book_id is required' });
    }

    const status = VALID_STATUSES.has(shelf_status) ? shelf_status : 'want_to_read';

    const bookRes = await pool.query(
      `SELECT id, epub_url, pdf_url, page_count, is_hidden
       FROM catalog_books
       WHERE id = $1 AND is_hidden = FALSE`,
      [catalogBookId]
    );

    if (bookRes.rows.length === 0) {
      return res.status(404).json({ message: 'Catalog book not found' });
    }

    const catBook = bookRes.rows[0];
    let format = VALID_FORMATS.has(preferred_format) ? preferred_format : null;
    if (!format) {
      format = catBook.epub_url ? 'epub' : catBook.pdf_url ? 'pdf' : 'epub';
    }

    const totalPages = Number.isInteger(catBook.page_count) && catBook.page_count > 0 ? catBook.page_count : 0;
    const now = new Date();
    const startedAt = status === 'currently_reading' ? now : null;
    const completedAt = status === 'completed' ? now : null;

    const existing = await pool.query(
      `SELECT id FROM user_library WHERE user_id = $1 AND catalog_book_id = $2`,
      [req.user.id, catalogBookId]
    );

    const isNew = existing.rows.length === 0;
    const upsertRes = await pool.query(
      `INSERT INTO user_library (
        user_id, catalog_book_id, shelf_status, preferred_format, total_pages,
        started_at, completed_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (user_id, catalog_book_id) DO UPDATE SET
        shelf_status = EXCLUDED.shelf_status,
        preferred_format = COALESCE(EXCLUDED.preferred_format, user_library.preferred_format),
        started_at = COALESCE(user_library.started_at, EXCLUDED.started_at),
        completed_at = COALESCE(user_library.completed_at, EXCLUDED.completed_at),
        updated_at = CURRENT_TIMESTAMP
      RETURNING id`,
      [req.user.id, catalogBookId, status, format, totalPages, startedAt, completedAt]
    );

    const fullRes = await pool.query(
      `${SELECT_SHELF_BASE} WHERE ul.id = $1 AND ul.user_id = $2`,
      [upsertRes.rows[0].id, req.user.id]
    );

    return res.status(isNew ? 201 : 200).json({
      message: isNew ? 'Book added to your bookshelf' : 'Bookshelf entry updated',
      item: formatShelfRow(fullRes.rows[0]),
    });
  } catch (error) {
    console.error('Add to library error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// PATCH /api/library/:id
export const updateLibraryItem = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid library item ID' });
    }

    const { shelf_status, preferred_format } = req.body || {};
    if (shelf_status !== undefined && !VALID_STATUSES.has(shelf_status)) {
      return res.status(400).json({
        message: 'shelf_status must be currently_reading, want_to_read, completed, or paused',
      });
    }
    if (preferred_format !== undefined && !VALID_FORMATS.has(preferred_format)) {
      return res.status(400).json({ message: 'preferred_format must be epub or pdf' });
    }

    const existing = await pool.query(
      `SELECT id, shelf_status, preferred_format, started_at, completed_at, completion_percent
       FROM user_library
       WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ message: 'Bookshelf entry not found' });
    }

    const cur = existing.rows[0];
    const nextStatus = shelf_status ?? cur.shelf_status;
    const nextFormat = preferred_format ?? cur.preferred_format;
    const nextCompletion = nextStatus === 'completed' ? 100 : cur.completion_percent;
    const nextStartedAt = nextStatus === 'currently_reading' && !cur.started_at ? new Date() : cur.started_at;
    const nextCompletedAt = nextStatus === 'completed' ? (cur.completed_at || new Date()) : null;

    await pool.query(
      `UPDATE user_library
       SET shelf_status = $1,
           preferred_format = $2,
           completion_percent = $3,
           started_at = $4,
           completed_at = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 AND user_id = $7`,
      [nextStatus, nextFormat, nextCompletion, nextStartedAt, nextCompletedAt, id, req.user.id]
    );

    const fullRes = await pool.query(
      `${SELECT_SHELF_BASE} WHERE ul.id = $1 AND ul.user_id = $2`,
      [id, req.user.id]
    );

    return res.status(200).json({
      message: 'Bookshelf updated',
      item: formatShelfRow(fullRes.rows[0]),
    });
  } catch (error) {
    console.error('Update library item error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE /api/library/:id
export const removeFromLibrary = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid library item ID' });
    }

    const deleted = await pool.query(
      `DELETE FROM user_library WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ message: 'Bookshelf entry not found' });
    }

    return res.status(200).json({ message: 'Book removed from your bookshelf' });
  } catch (error) {
    console.error('Remove from library error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};
