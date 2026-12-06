import pool from '../config/db.js';
import { sanitizePlainText } from '../utils/urlSecurity.js';

const MAX_PG_INT = 2147483647;
const VALID_FORMATS = new Set(['epub', 'pdf']);

function parseId(val) {
  const n = Number.parseInt(val, 10);
  return Number.isInteger(n) && n > 0 && n <= MAX_PG_INT ? n : null;
}

// GET /api/bookmarks?library_id=123
export const getMyBookmarks = async (req, res) => {
  try {
    const libraryId = req.query.library_id ? parseId(req.query.library_id) : null;
    const params = [req.user.id];
    let where = 'user_id = $1';
    if (libraryId) {
      params.push(libraryId);
      where += ` AND user_library_id = $${params.length}`;
    }

    const result = await pool.query(
      `SELECT * FROM bookmarks WHERE ${where} ORDER BY created_at DESC, id DESC`,
      params
    );

    return res.status(200).json({
      count: result.rows.length,
      bookmarks: result.rows,
    });
  } catch (error) {
    console.error('Get bookmarks error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// POST /api/bookmarks
export const createBookmark = async (req, res) => {
  try {
    const {
      user_library_id,
      format = 'epub',
      position,
      page_number = null,
      chapter_title = null,
      label = null,
      excerpt = null,
    } = req.body || {};

    const libraryId = parseId(user_library_id);
    if (!libraryId || typeof position !== 'string' || !position.trim()) {
      return res.status(400).json({ message: 'Valid user_library_id and position are required' });
    }

    const libCheck = await pool.query(
      `SELECT id FROM user_library WHERE id = $1 AND user_id = $2`,
      [libraryId, req.user.id]
    );
    if (libCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Bookshelf entry not found' });
    }

    const safeFormat = VALID_FORMATS.has(format) ? format : 'epub';
    const safePage =
      Number.isInteger(Number(page_number)) && Number(page_number) >= 0 && Number(page_number) <= MAX_PG_INT
        ? Number(page_number)
        : null;

    const inserted = await pool.query(
      `INSERT INTO bookmarks (
        user_id, user_library_id, format, position, page_number, chapter_title, label, excerpt
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        req.user.id,
        libraryId,
        safeFormat,
        position.trim().slice(0, 500),
        safePage,
        chapter_title ? sanitizePlainText(String(chapter_title), 255) : null,
        label ? sanitizePlainText(String(label), 150) : null,
        excerpt ? sanitizePlainText(String(excerpt), 400) : null,
      ]
    );

    return res.status(201).json({
      message: 'Bookmark saved',
      bookmark: inserted.rows[0],
    });
  } catch (error) {
    console.error('Create bookmark error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE /api/bookmarks/:id
export const deleteBookmark = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid bookmark ID' });
    }

    const deleted = await pool.query(
      `DELETE FROM bookmarks WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ message: 'Bookmark not found' });
    }

    return res.status(200).json({ message: 'Bookmark removed' });
  } catch (error) {
    console.error('Delete bookmark error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};
