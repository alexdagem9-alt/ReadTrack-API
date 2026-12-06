import pool from '../config/db.js';
import { sanitizePlainText } from '../utils/urlSecurity.js';

const MAX_PG_INT = 2147483647;
const VALID_FORMATS = new Set(['epub', 'pdf']);

function parseId(val) {
  const n = Number.parseInt(val, 10);
  return Number.isInteger(n) && n > 0 && n <= MAX_PG_INT ? n : null;
}

function clamp(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// POST /api/reading-sessions/sync
export const syncReadingSession = async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      user_library_id,
      session_key,
      format = 'epub',
      start_position = null,
      end_position = null,
      current_chapter = null,
      current_page = 0,
      total_pages = 0,
      pages_read = 0,
      progress_percent = 0,
      duration_seconds = 0,
    } = req.body || {};

    const libraryId = parseId(user_library_id);
    if (!libraryId) {
      return res.status(400).json({ message: 'Valid user_library_id is required' });
    }

    const safeFormat = VALID_FORMATS.has(format) ? format : 'epub';
    const cleanSessionKey =
      typeof session_key === 'string' && session_key.trim()
        ? sanitizePlainText(session_key, 80)
        : null;
    const cleanStartPos = start_position ? String(start_position).slice(0, 500) : null;
    const cleanEndPos = end_position ? String(end_position).slice(0, 500) : null;
    const cleanChapter = current_chapter ? sanitizePlainText(String(current_chapter), 255) : null;
    const safeCurrentPage = Math.round(clamp(current_page, 0, MAX_PG_INT, 0));
    const safeTotalPages = Math.round(clamp(total_pages, 0, MAX_PG_INT, 0));
    const safePagesRead = Math.round(clamp(pages_read, 0, MAX_PG_INT, 0));
    const safePct = Number(clamp(progress_percent, 0, 100, 0).toFixed(2));
    const safeDuration = Math.round(clamp(duration_seconds, 0, 86400, 0));

    await client.query('BEGIN');

    const libRes = await client.query(
      `SELECT id, user_id, catalog_book_id, shelf_status, total_pages, completion_percent, started_at, completed_at
       FROM user_library
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [libraryId, req.user.id]
    );

    if (libRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Bookshelf entry not found' });
    }

    const lib = libRes.rows[0];
    let prevDuration = 0;

    if (cleanSessionKey) {
      const existingSess = await client.query(
        `SELECT id, duration_seconds FROM reading_sessions
         WHERE user_id = $1 AND session_key = $2`,
        [req.user.id, cleanSessionKey]
      );
      if (existingSess.rows.length > 0) {
        prevDuration = existingSess.rows[0].duration_seconds || 0;
      }
    }

    const durationDelta = Math.max(0, safeDuration - prevDuration);

    let sessionRow;
    if (cleanSessionKey) {
      const sessUpsert = await client.query(
        `INSERT INTO reading_sessions (
          user_id, user_library_id, catalog_book_id, session_key, format,
          start_position, end_position, current_page, total_pages, pages_read,
          progress_percent, duration_seconds, session_date, started_at, ended_at
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, CURRENT_DATE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        ON CONFLICT (user_id, session_key) DO UPDATE SET
          end_position = COALESCE(EXCLUDED.end_position, reading_sessions.end_position),
          current_page = GREATEST(0, EXCLUDED.current_page),
          total_pages = GREATEST(reading_sessions.total_pages, EXCLUDED.total_pages),
          pages_read = GREATEST(reading_sessions.pages_read, EXCLUDED.pages_read),
          progress_percent = EXCLUDED.progress_percent,
          duration_seconds = GREATEST(reading_sessions.duration_seconds, EXCLUDED.duration_seconds),
          ended_at = CURRENT_TIMESTAMP
        RETURNING *`,
        [
          req.user.id,
          libraryId,
          lib.catalog_book_id,
          cleanSessionKey,
          safeFormat,
          cleanStartPos,
          cleanEndPos,
          safeCurrentPage,
          safeTotalPages,
          safePagesRead,
          safePct,
          safeDuration,
        ]
      );
      sessionRow = sessUpsert.rows[0];
    } else {
      const sessInsert = await client.query(
        `INSERT INTO reading_sessions (
          user_id, user_library_id, catalog_book_id, format,
          start_position, end_position, current_page, total_pages, pages_read,
          progress_percent, duration_seconds, session_date, started_at, ended_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_DATE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING *`,
        [
          req.user.id,
          libraryId,
          lib.catalog_book_id,
          safeFormat,
          cleanStartPos,
          cleanEndPos,
          safeCurrentPage,
          safeTotalPages,
          safePagesRead,
          safePct,
          safeDuration,
        ]
      );
      sessionRow = sessInsert.rows[0];
    }

    const isDone = safePct >= 99;
    const nextStatus = isDone
      ? 'completed'
      : lib.shelf_status === 'want_to_read' || lib.shelf_status === 'paused'
      ? 'currently_reading'
      : lib.shelf_status;
    const nextCompletedAt = isDone ? (lib.completed_at || new Date()) : lib.completed_at;

    const updatedLibRes = await client.query(
      `UPDATE user_library
       SET preferred_format = $1,
           current_position = COALESCE($2, current_position),
           current_chapter = COALESCE($3, current_chapter),
           current_page = $4,
           total_pages = GREATEST(total_pages, $5),
           completion_percent = $6,
           total_time_seconds = total_time_seconds + $7,
           shelf_status = $8,
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           last_read_at = CURRENT_TIMESTAMP,
           completed_at = $9,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $10 AND user_id = $11
       RETURNING *`,
      [
        safeFormat,
        cleanEndPos,
        cleanChapter,
        safeCurrentPage,
        safeTotalPages,
        safePct,
        durationDelta,
        nextStatus,
        nextCompletedAt,
        libraryId,
        req.user.id,
      ]
    );

    await client.query('COMMIT');

    return res.status(200).json({
      session: sessionRow,
      library_item: {
        ...updatedLibRes.rows[0],
        completion_percent: Number(updatedLibRes.rows[0].completion_percent || 0),
      },
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Sync reading session error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  } finally {
    client.release();
  }
};

// GET /api/reading-sessions
export const getMyReadingSessions = async (req, res) => {
  try {
    const libraryId = req.query.library_id ? parseId(req.query.library_id) : null;
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 40));

    const params = [req.user.id];
    let filter = 'rs.user_id = $1';
    if (libraryId) {
      params.push(libraryId);
      filter += ` AND rs.user_library_id = $${params.length}`;
    }
    params.push(limit);

    const result = await pool.query(
      `SELECT
        rs.*,
        cb.title,
        cb.cover_url,
        cb.authors
       FROM reading_sessions rs
       JOIN catalog_books cb ON cb.id = rs.catalog_book_id
       WHERE ${filter}
       ORDER BY rs.ended_at DESC, rs.id DESC
       LIMIT $${params.length}`,
      params
    );

    return res.status(200).json({
      count: result.rows.length,
      sessions: result.rows,
    });
  } catch (error) {
    console.error('Get reading sessions error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};
