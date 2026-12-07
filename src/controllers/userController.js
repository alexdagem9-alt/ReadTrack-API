import pool from '../config/db.js';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { sanitizePlainText } from '../utils/urlSecurity.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8lR4E2cP6fN7gH8iJ9kL0mN1oP2qR.';
const VALID_READER_THEMES = new Set(['light', 'sepia', 'dark']);
const VALID_READER_WIDTHS = new Set(['narrow', 'medium', 'wide']);
const VALID_FORMATS = new Set(['epub', 'pdf']);
const VALID_APP_THEMES = new Set(['light', 'dark', 'system']);
const VALID_LANGUAGES = new Set(['en', 'am', 'es', 'fr', 'ar', 'de']);

function signUserToken(user) {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      token_version: user.token_version ?? 1,
    },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );
}

// REGISTER USER (Always creates standard 'user' role)
export const registerUser = async (req, res) => {
  try {
    const { username, email, password } = req.body || {};

    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        message: 'Username, email and password are required',
      });
    }

    const cleanUsername = sanitizePlainText(username, 50);
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanUsername || cleanUsername.length < 2 || !cleanEmail || !password) {
      return res.status(400).json({
        message: 'Username (at least 2 characters), email and password are required',
      });
    }

    if (cleanUsername.length > 50) {
      return res.status(400).json({
        message: 'Username must be 50 characters or fewer',
      });
    }

    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 255) {
      return res.status(400).json({
        message: 'Valid email address is required',
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        message: 'Password must be between 8 and 128 characters',
      });
    }

    const existingUser = await pool.query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
      [cleanEmail]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        message: 'Email already exists',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'user', TRUE)
       RETURNING id, username, email, role, is_active, created_at`,
      [cleanUsername, cleanEmail, hashedPassword]
    );

    return res.status(201).json({
      message: 'User registered successfully',
      user: result.rows[0],
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Email already exists',
      });
    }

    console.error('Registration error:', error);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// LOGIN USER
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        message: 'Email and password are required',
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password || password.length > 128) {
      return res.status(400).json({
        message: 'Email and password are required',
      });
    }

    const result = await pool.query(
      'SELECT id, username, email, password_hash, role, is_active, token_version, preferences FROM users WHERE LOWER(email) = LOWER($1)',
      [cleanEmail]
    );

    if (result.rows.length === 0) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH).catch(() => false);
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    const user = result.rows[0];

    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (!isMatch) {
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        message: 'Account is deactivated. Contact an administrator.',
      });
    }

    const token = signUserToken(user);

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        is_active: user.is_active,
        preferences: user.preferences || {},
      },
    });
  } catch (error) {
    console.error('Login error:', error);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// GET CURRENT USER (PROTECTED)
export const getMe = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await pool.query(
      `SELECT id, username, email, role, is_active, preferences, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found',
      });
    }

    return res.status(200).json({
      user: result.rows[0],
    });
  } catch (error) {
    console.error('Get current user error:', error);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// UPDATE PROFILE (PROTECTED)
export const updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { username, email, current_password } = req.body || {};

    const userRes = await pool.query(
      'SELECT id, username, email, password_hash, role, is_active, token_version, preferences FROM users WHERE id = $1',
      [userId]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const existingUser = userRes.rows[0];

    let nextUsername = existingUser.username;
    if (username !== undefined) {
      if (typeof username !== 'string') {
        return res.status(400).json({ message: 'Username must be a string' });
      }
      const clean = sanitizePlainText(username, 50);
      if (clean.length < 2 || clean.length > 50) {
        return res.status(400).json({ message: 'Username must be between 2 and 50 characters' });
      }
      nextUsername = clean;
    }

    let nextEmail = existingUser.email;
    let emailChanged = false;
    if (email !== undefined) {
      if (typeof email !== 'string') {
        return res.status(400).json({ message: 'Email must be a string' });
      }
      const cleanEmail = email.trim().toLowerCase();
      if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 255) {
        return res.status(400).json({ message: 'Valid email address is required' });
      }
      if (cleanEmail !== existingUser.email.toLowerCase()) {
        if (typeof current_password !== 'string' || !current_password) {
          return res.status(400).json({
            message: 'Current password is required to change your email address',
          });
        }
        const passwordMatch = await bcrypt.compare(current_password, existingUser.password_hash);
        if (!passwordMatch) {
          return res.status(400).json({ message: 'Current password is incorrect' });
        }
        const dup = await pool.query(
          'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2',
          [cleanEmail, userId]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ message: 'Email already exists' });
        }
        nextEmail = cleanEmail;
        emailChanged = true;
      }
    }

    const updated = await pool.query(
      `UPDATE users
       SET username = $1, email = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING id, username, email, role, is_active, preferences, created_at, updated_at`,
      [nextUsername, nextEmail, userId]
    );

    const updatedUser = updated.rows[0];
    const token = emailChanged
      ? signUserToken({ ...updatedUser, token_version: existingUser.token_version })
      : undefined;

    return res.status(200).json({
      message: 'Profile updated successfully',
      user: updatedUser,
      ...(token ? { token } : {}),
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Email already exists' });
    }
    console.error('Update profile error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// UPDATE READER & NOTIFICATION PREFERENCES (PROTECTED)
export const updatePreferences = async (req, res) => {
  try {
    const userId = req.user.id;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = {};

    if (body.daily_pages_goal !== undefined) {
      const goal = Number.parseInt(body.daily_pages_goal, 10);
      if (!Number.isInteger(goal) || goal < 1 || goal > 1000) {
        return res.status(400).json({ message: 'Daily pages goal must be between 1 and 1000' });
      }
      patch.daily_pages_goal = goal;
    }

    if (body.reader_theme !== undefined) {
      if (!VALID_READER_THEMES.has(body.reader_theme)) {
        return res.status(400).json({ message: 'Invalid reader theme' });
      }
      patch.reader_theme = body.reader_theme;
    }

    if (body.reader_font_size !== undefined) {
      const fs = Number.parseInt(body.reader_font_size, 10);
      if (!Number.isInteger(fs) || fs < 12 || fs > 32) {
        return res.status(400).json({ message: 'Reader font size must be between 12 and 32' });
      }
      patch.reader_font_size = fs;
    }

    if (body.reader_width !== undefined) {
      if (!VALID_READER_WIDTHS.has(body.reader_width)) {
        return res.status(400).json({ message: 'Invalid reader width' });
      }
      patch.reader_width = body.reader_width;
    }

    if (body.preferred_format !== undefined) {
      if (!VALID_FORMATS.has(body.preferred_format)) {
        return res.status(400).json({ message: 'Invalid preferred format' });
      }
      patch.preferred_format = body.preferred_format;
    }

    if (body.theme !== undefined) {
      if (!VALID_APP_THEMES.has(body.theme)) {
        return res.status(400).json({ message: 'Invalid appearance theme' });
      }
      patch.theme = body.theme;
    }

    if (body.language !== undefined) {
      if (!VALID_LANGUAGES.has(body.language)) {
        return res.status(400).json({ message: 'Invalid language selection' });
      }
      patch.language = body.language;
    }

    if (body.notifications !== undefined) {
      if (typeof body.notifications !== 'object' || body.notifications === null || Array.isArray(body.notifications)) {
        return res.status(400).json({ message: 'Invalid notifications object' });
      }
      const n = body.notifications;
      const cleanNotifs = {};
      if (typeof n.daily_reminder === 'boolean') cleanNotifs.daily_reminder = n.daily_reminder;
      if (typeof n.goal_milestones === 'boolean') cleanNotifs.goal_milestones = n.goal_milestones;
      if (typeof n.weekly_summary === 'boolean') cleanNotifs.weekly_summary = n.weekly_summary;
      patch.notifications = cleanNotifs;
    }

    const updated = await pool.query(
      `UPDATE users
       SET preferences = COALESCE(preferences, '{}'::jsonb) || $1::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING preferences`,
      [JSON.stringify(patch), userId]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({
      message: 'Preferences saved',
      preferences: updated.rows[0].preferences || {},
    });
  } catch (error) {
    console.error('Update preferences error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// CHANGE PASSWORD (PROTECTED, RATE-LIMITED, REVOKES OLD TOKENS)
export const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { current_password, new_password } = req.body || {};

    if (typeof current_password !== 'string' || typeof new_password !== 'string') {
      return res.status(400).json({ message: 'Current password and new password are required' });
    }
    if (new_password.length < 8 || new_password.length > 128) {
      return res.status(400).json({ message: 'New password must be between 8 and 128 characters' });
    }
    if (current_password === new_password) {
      return res.status(400).json({ message: 'New password must be different from your current password' });
    }

    const userRes = await pool.query(
      'SELECT id, username, email, password_hash, role, is_active, token_version FROM users WHERE id = $1',
      [userId]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const user = userRes.rows[0];

    const isMatch = await bcrypt.compare(current_password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    const nextHash = await bcrypt.hash(new_password, 10);
    const updated = await pool.query(
      `UPDATE users
       SET password_hash = $1,
           token_version = token_version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, username, email, role, is_active, token_version`,
      [nextHash, userId]
    );

    const freshToken = signUserToken(updated.rows[0]);

    return res.status(200).json({
      message: 'Password updated successfully. Other active sessions have been signed out.',
      token: freshToken,
    });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// SIGN OUT ALL DEVICES (PROTECTED, REVOKES ALL TOKENS)
export const logoutAllSessions = async (req, res) => {
  try {
    await pool.query(
      `UPDATE users
       SET token_version = token_version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [req.user.id]
    );

    return res.status(200).json({
      message: 'All active sessions have been signed out.',
    });
  } catch (error) {
    console.error('Logout all sessions error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// EXPORT USER READING DATA (PROTECTED, STRICTLY SCOPED TO OWN DATA)
export const exportMyData = async (req, res) => {
  try {
    const userId = req.user.id;

    const [userRes, booksRes, progressRes, libraryRes, sessionsRes, bookmarksRes] = await Promise.all([
      pool.query(
        'SELECT id, username, email, role, preferences, created_at, updated_at FROM users WHERE id = $1',
        [userId]
      ),
      pool.query(
        'SELECT id, title, author, total_pages, created_at FROM books WHERE user_id = $1 ORDER BY created_at DESC',
        [userId]
      ),
      pool.query(
        `SELECT rp.id, rp.book_id, b.title AS book_title, rp.pages_read, rp.reading_date, rp.created_at
         FROM reading_progress rp
         JOIN books b ON b.id = rp.book_id
         WHERE b.user_id = $1
         ORDER BY rp.reading_date DESC, rp.id DESC`,
        [userId]
      ),
      pool.query(
        `SELECT ul.id, ul.catalog_book_id, cb.title, cb.authors, ul.shelf_status, ul.preferred_format,
                ul.current_page, ul.total_pages, ul.completion_percent, ul.total_time_seconds,
                ul.started_at, ul.last_read_at, ul.completed_at, ul.added_at
         FROM user_library ul
         JOIN catalog_books cb ON cb.id = ul.catalog_book_id
         WHERE ul.user_id = $1
         ORDER BY ul.added_at DESC`,
        [userId]
      ),
      pool.query(
        `SELECT id, user_library_id, catalog_book_id, format, current_page, total_pages,
                pages_read, progress_percent, duration_seconds, session_date, started_at, ended_at
         FROM reading_sessions
         WHERE user_id = $1
         ORDER BY ended_at DESC`,
        [userId]
      ),
      pool.query(
        `SELECT id, user_library_id, format, page_number, chapter_title, label, excerpt, created_at
         FROM bookmarks
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      ),
    ]);

    if (userRes.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const payload = {
      exported_at: new Date().toISOString(),
      account: userRes.rows[0],
      books: booksRes.rows,
      reading_progress: progressRes.rows,
      digital_library: libraryRes.rows,
      reading_sessions: sessionsRes.rows,
      bookmarks: bookmarksRes.rows,
    };

    res.setHeader('Content-Disposition', 'attachment; filename="readtrack-export.json"');
    return res.status(200).json(payload);
  } catch (error) {
    console.error('Export user data error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE OWN ACCOUNT (PROTECTED)
export const deleteMyAccount = async (req, res) => {
  try {
    const userId = req.user.id;

    const userRes = await pool.query(
      'SELECT id, role FROM users WHERE id = $1',
      [userId]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const target = userRes.rows[0];

    if (target.role === 'super_admin') {
      const countRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'super_admin' AND is_active = TRUE"
      );
      if (countRes.rows[0].cnt <= 1) {
        return res.status(400).json({
          message: 'Cannot delete the last active Super Admin account.',
        });
      }
    }

    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    return res.status(200).json({
      message: 'Your account and reading data have been permanently deleted.',
    });
  } catch (error) {
    console.error('Delete own account error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};
