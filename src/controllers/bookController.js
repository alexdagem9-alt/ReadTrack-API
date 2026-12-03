import pool from '../config/db.js';

const MAX_PG_INT = 2147483647;

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 && value <= MAX_PG_INT ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= MAX_PG_INT ? parsed : null;
  }
  return null;
}

// CREATE BOOK
export const createBook = async (req, res) => {
  try {
    const { title, author, total_pages } = req.body || {};
    const userId = req.user.id;
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const parsedPages = parsePositiveInt(total_pages);

    if (!cleanTitle || !parsedPages) {
      return res.status(400).json({
        message: 'Valid title and total_pages are required',
      });
    }

    if (cleanTitle.length > 255) {
      return res.status(400).json({
        message: 'Book title must be 255 characters or fewer',
      });
    }

    let cleanAuthor = null;
    if (author !== undefined && author !== null && author !== '') {
      if (typeof author !== 'string') {
        return res.status(400).json({ message: 'Author must be a string' });
      }
      cleanAuthor = author.trim() || null;
      if (cleanAuthor && cleanAuthor.length > 150) {
        return res.status(400).json({ message: 'Author must be 150 characters or fewer' });
      }
    }

    const result = await pool.query(
      `INSERT INTO books (user_id, title, author, total_pages)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId, cleanTitle, cleanAuthor, parsedPages]
    );

    return res.status(201).json({
      message: 'Book created successfully',
      book: result.rows[0],
    });
  } catch (error) {
    console.error('Create book error:', error);
    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// GET ALL BOOKS
export const getBooks = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await pool.query(
      `SELECT *
       FROM books
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [userId]
    );

    return res.status(200).json({
      count: result.rows.length,
      books: result.rows,
    });
  } catch (error) {
    console.error('Get books error:', error);
    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// UPDATE BOOK
export const updateBook = async (req, res) => {
  try {
    const bookId = parsePositiveInt(req.params.id);
    if (!bookId) {
      return res.status(400).json({
        message: 'Invalid book ID',
      });
    }

    const { title, author, total_pages } = req.body || {};
    const userId = req.user.id;
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const parsedPages = parsePositiveInt(total_pages);

    if (!cleanTitle || !parsedPages) {
      return res.status(400).json({
        message: 'Valid title and total_pages are required',
      });
    }

    if (cleanTitle.length > 255) {
      return res.status(400).json({
        message: 'Book title must be 255 characters or fewer',
      });
    }

    let cleanAuthor = null;
    if (author !== undefined && author !== null && author !== '') {
      if (typeof author !== 'string') {
        return res.status(400).json({ message: 'Author must be a string' });
      }
      cleanAuthor = author.trim() || null;
      if (cleanAuthor && cleanAuthor.length > 150) {
        return res.status(400).json({ message: 'Author must be 150 characters or fewer' });
      }
    }

    const result = await pool.query(
      `UPDATE books
       SET title = $1,
           author = $2,
           total_pages = $3
       WHERE id = $4 AND user_id = $5
       RETURNING *`,
      [cleanTitle, cleanAuthor, parsedPages, bookId, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Book not found',
      });
    }

    return res.status(200).json({
      message: 'Book updated successfully',
      book: result.rows[0],
    });
  } catch (error) {
    console.error('Update book error:', error);
    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// DELETE BOOK
export const deleteBook = async (req, res) => {
  try {
    const bookId = parsePositiveInt(req.params.id);
    if (!bookId) {
      return res.status(400).json({
        message: 'Invalid book ID',
      });
    }

    const userId = req.user.id;

    const result = await pool.query(
      `DELETE FROM books
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [bookId, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Book not found',
      });
    }

    return res.status(200).json({
      message: 'Book deleted successfully',
    });
  } catch (error) {
    console.error('Delete book error:', error);
    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};
