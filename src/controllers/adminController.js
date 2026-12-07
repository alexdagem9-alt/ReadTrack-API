import bcrypt from 'bcrypt';
import pool from '../config/db.js';
import { runProviderHealthChecks } from '../services/catalogService.js';
import { READING_ACCESS } from '../utils/rightsClassifier.js';
import { sanitizePlainText } from '../utils/urlSecurity.js';

const VALID_ROLES = ['user', 'admin', 'super_admin'];
const VALID_READING_ACCESS = new Set(Object.values(READING_ACCESS));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PG_INT = 2147483647;

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

async function recordAudit(actorId, action, targetType, targetId, details = {}) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (actor_id, action, target_type, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [actorId, action, targetType, String(targetId ?? ''), JSON.stringify(details)]
    );
  } catch (err) {
    console.error('Audit log insert error:', err.message);
  }
}

// GET /api/admin/overview (admin, super_admin)
export const getAdminOverview = async (req, res) => {
  try {
    const [usersAgg, booksAgg, progressAgg, servicesAgg, catalogAgg, platformAgg] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active,
          COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive,
          COUNT(*) FILTER (WHERE role = 'super_admin')::int AS super_admins,
          COUNT(*) FILTER (WHERE role = 'admin')::int AS admins,
          COUNT(*) FILTER (WHERE role = 'user')::int AS regular_users
        FROM users
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_books,
          COALESCE(SUM(total_pages), 0)::int AS total_book_pages
        FROM books
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_sessions,
          COALESCE(SUM(pages_read), 0)::int AS total_pages_read,
          COALESCE(SUM(pages_read) FILTER (WHERE reading_date = CURRENT_DATE), 0)::int AS pages_today,
          COALESCE(SUM(pages_read) FILTER (WHERE reading_date >= CURRENT_DATE - INTERVAL '6 days'), 0)::int AS pages_last_7_days
        FROM reading_progress
      `),
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE service_key <> 'maintenance_mode')::int AS total_services,
          COUNT(*) FILTER (WHERE service_key <> 'maintenance_mode' AND is_enabled = TRUE)::int AS enabled_services,
          BOOL_OR(service_key = 'maintenance_mode' AND is_enabled = TRUE) AS maintenance_mode
        FROM services_config
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_catalog,
          COUNT(*) FILTER (WHERE rights_verified = TRUE AND reading_access IN ('verified_public_domain', 'openly_licensed', 'authorized_full_text'))::int AS readable_catalog,
          COUNT(*) FILTER (WHERE is_featured = TRUE)::int AS featured_catalog,
          COUNT(*) FILTER (WHERE is_hidden = TRUE)::int AS hidden_catalog,
          COUNT(*) FILTER (WHERE source = 'gutenberg')::int AS gutenberg_count,
          COUNT(*) FILTER (WHERE source = 'open_library')::int AS open_library_count
        FROM catalog_books
      `),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM user_library) AS shelf_entries,
          (SELECT COUNT(*)::int FROM reading_sessions) AS digital_sessions,
          (SELECT COALESCE(SUM(duration_seconds), 0)::int FROM reading_sessions) AS total_reading_seconds,
          (SELECT COUNT(*)::int FROM bookmarks) AS bookmarks_count
      `),
    ]);

    return res.status(200).json({
      users: usersAgg.rows[0],
      books: booksAgg.rows[0],
      progress: progressAgg.rows[0],
      services: servicesAgg.rows[0],
      catalog: catalogAgg.rows[0],
      digital_platform: platformAgg.rows[0],
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/users (admin, super_admin)
export const getAllUsers = async (req, res) => {
  try {
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const role = typeof req.query.role === 'string' ? req.query.role : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const conditions = [];
    const params = [];

    if (rawSearch) {
      params.push(`%${escapeLike(rawSearch)}%`);
      conditions.push(`(u.username ILIKE $${params.length} ESCAPE '\\' OR u.email ILIKE $${params.length} ESCAPE '\\')`);
    }
    if (VALID_ROLES.includes(role)) {
      params.push(role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (status === 'active') {
      conditions.push('u.is_active = TRUE');
    } else if (status === 'inactive') {
      conditions.push('u.is_active = FALSE');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
        u.id,
        u.username,
        u.email,
        u.role,
        u.is_active,
        u.created_at,
        u.updated_at,
        COUNT(DISTINCT b.id)::int AS books_count,
        COUNT(rp.id)::int AS sessions_count,
        COALESCE(SUM(rp.pages_read), 0)::int AS total_pages_read
      FROM users u
      LEFT JOIN books b ON b.user_id = u.id
      LEFT JOIN reading_progress rp ON rp.book_id = b.id
      ${whereClause}
      GROUP BY u.id
      ORDER BY u.id ASC`,
      params
    );

    return res.status(200).json({
      count: result.rows.length,
      users: result.rows,
    });
  } catch (error) {
    console.error('Admin get users error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// POST /api/admin/users (super_admin only)
export const createUserBySuperAdmin = async (req, res) => {
  try {
    const { username, email, password, role = 'user', is_active = true } = req.body || {};

    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Username, email, and password are required.' });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanUsername || !cleanEmail || !password) {
      return res.status(400).json({ message: 'Username, email, and password are required.' });
    }
    if (cleanUsername.length > 50) {
      return res.status(400).json({ message: 'Username must be 50 characters or fewer.' });
    }
    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 255) {
      return res.status(400).json({ message: 'Valid email address is required.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: 'Password must be between 8 and 128 characters.' });
    }
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ message: 'Invalid role specified.' });
    }

    const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: 'Email already exists' });
    }

    const hash = await bcrypt.hash(password, 10);
    const created = await pool.query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, email, role, is_active, created_at`,
      [cleanUsername, cleanEmail, hash, role, Boolean(is_active)]
    );

    const user = created.rows[0];
    await recordAudit(req.user.id, 'USER_CREATED', 'user', user.id, {
      email: user.email,
      role: user.role,
    });

    return res.status(201).json({
      message: 'User created successfully',
      user,
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Email already exists' });
    }
    console.error('Super admin create user error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// PATCH /api/admin/users/:id/role (super_admin only)
export const updateUserRole = async (req, res) => {
  try {
    const targetId = Number.parseInt(req.params.id, 10);
    const { role } = req.body || {};

    if (!Number.isInteger(targetId) || targetId <= 0 || targetId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ message: 'Role must be user, admin, or super_admin.' });
    }
    if (targetId === req.user.id) {
      return res.status(400).json({ message: 'You cannot change your own role.' });
    }

    const existing = await pool.query('SELECT id, username, email, role FROM users WHERE id = $1', [targetId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const previousRole = existing.rows[0].role;
    if (previousRole === 'super_admin' && role !== 'super_admin') {
      const countRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'super_admin' AND is_active = TRUE"
      );
      if (countRes.rows[0].cnt <= 1) {
        return res.status(400).json({ message: 'Cannot demote the last active Super Admin.' });
      }
    }

    const updated = await pool.query(
      `UPDATE users
       SET role = $1, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, username, email, role, is_active, updated_at`,
      [role, targetId]
    );

    await recordAudit(req.user.id, 'USER_ROLE_UPDATED', 'user', targetId, {
      from: previousRole,
      to: role,
      email: existing.rows[0].email,
    });

    return res.status(200).json({
      message: 'User role updated successfully',
      user: updated.rows[0],
    });
  } catch (error) {
    console.error('Update user role error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// PATCH /api/admin/users/:id/status (admin for regular users; super_admin for any non-self user)
export const updateUserStatus = async (req, res) => {
  try {
    const targetId = Number.parseInt(req.params.id, 10);
    const { is_active } = req.body || {};

    if (!Number.isInteger(targetId) || targetId <= 0 || targetId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ message: 'is_active must be a boolean.' });
    }
    if (targetId === req.user.id) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }

    const existing = await pool.query('SELECT id, email, role, is_active FROM users WHERE id = $1', [targetId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const target = existing.rows[0];
    if (req.user.role !== 'super_admin' && (target.role === 'admin' || target.role === 'super_admin')) {
      return res.status(403).json({
        message: 'Only a Super Admin can change the status of Admin or Super Admin accounts.',
      });
    }

    if (target.role === 'super_admin' && is_active === false) {
      const countRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'super_admin' AND is_active = TRUE"
      );
      if (countRes.rows[0].cnt <= 1) {
        return res.status(400).json({ message: 'Cannot deactivate the last active Super Admin.' });
      }
    }

    const updated = await pool.query(
      `UPDATE users
       SET is_active = $1, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, username, email, role, is_active, updated_at`,
      [is_active, targetId]
    );

    await recordAudit(req.user.id, 'USER_STATUS_UPDATED', 'user', targetId, {
      email: target.email,
      is_active,
    });

    return res.status(200).json({
      message: 'User status updated successfully',
      user: updated.rows[0],
    });
  } catch (error) {
    console.error('Update user status error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE /api/admin/users/:id (super_admin only)
export const deleteUserBySuperAdmin = async (req, res) => {
  try {
    const targetId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(targetId) || targetId <= 0 || targetId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    if (targetId === req.user.id) {
      return res.status(400).json({ message: 'You cannot delete your own account.' });
    }

    const existing = await pool.query('SELECT id, username, email, role FROM users WHERE id = $1', [targetId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const target = existing.rows[0];
    if (target.role === 'super_admin') {
      const countRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'super_admin'"
      );
      if (countRes.rows[0].cnt <= 1) {
        return res.status(400).json({ message: 'Cannot delete the last Super Admin.' });
      }
    }

    await pool.query('DELETE FROM users WHERE id = $1', [targetId]);

    await recordAudit(req.user.id, 'USER_DELETED', 'user', targetId, {
      username: target.username,
      email: target.email,
      role: target.role,
    });

    return res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Delete user error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/books (admin, super_admin)
export const getAllBooksAdmin = async (req, res) => {
  try {
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const params = [];
    let whereClause = '';

    if (rawSearch) {
      params.push(`%${escapeLike(rawSearch)}%`);
      whereClause = `WHERE b.title ILIKE $1 ESCAPE '\\' OR b.author ILIKE $1 ESCAPE '\\' OR u.username ILIKE $1 ESCAPE '\\' OR u.email ILIKE $1 ESCAPE '\\'`;
    }

    const result = await pool.query(
      `SELECT
        b.id,
        b.user_id,
        b.title,
        b.author,
        b.total_pages,
        b.created_at,
        u.username AS owner_username,
        u.email AS owner_email,
        COALESCE(SUM(rp.pages_read), 0)::int AS pages_read,
        COUNT(rp.id)::int AS sessions_count
      FROM books b
      JOIN users u ON u.id = b.user_id
      LEFT JOIN reading_progress rp ON rp.book_id = b.id
      ${whereClause}
      GROUP BY b.id, u.username, u.email
      ORDER BY b.created_at DESC, b.id DESC`,
      params
    );

    return res.status(200).json({
      count: result.rows.length,
      books: result.rows,
    });
  } catch (error) {
    console.error('Admin get books error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE /api/admin/books/:id (admin, super_admin)
export const deleteBookAdmin = async (req, res) => {
  try {
    const bookId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(bookId) || bookId <= 0 || bookId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid book ID.' });
    }

    const deleted = await pool.query(
      'DELETE FROM books WHERE id = $1 RETURNING id, title, user_id',
      [bookId]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    await recordAudit(req.user.id, 'BOOK_DELETED_BY_ADMIN', 'book', bookId, {
      title: deleted.rows[0].title,
      owner_id: deleted.rows[0].user_id,
    });

    return res.status(200).json({ message: 'Book deleted successfully' });
  } catch (error) {
    console.error('Admin delete book error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/progress (admin, super_admin)
export const getAllProgressAdmin = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        rp.id,
        rp.book_id,
        rp.pages_read,
        rp.reading_date,
        rp.created_at,
        b.title AS book_title,
        b.total_pages,
        u.id AS user_id,
        u.username AS owner_username,
        u.email AS owner_email
      FROM reading_progress rp
      JOIN books b ON b.id = rp.book_id
      JOIN users u ON u.id = b.user_id
      ORDER BY rp.reading_date DESC, rp.created_at DESC
      LIMIT 200`
    );

    return res.status(200).json({
      count: result.rows.length,
      progress: result.rows,
    });
  } catch (error) {
    console.error('Admin get progress error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE /api/admin/progress/:id (admin, super_admin)
export const deleteProgressAdmin = async (req, res) => {
  try {
    const progressId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(progressId) || progressId <= 0 || progressId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid reading progress ID.' });
    }

    const deleted = await pool.query(
      'DELETE FROM reading_progress WHERE id = $1 RETURNING id, book_id, pages_read',
      [progressId]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ message: 'Reading progress entry not found.' });
    }

    await recordAudit(req.user.id, 'PROGRESS_DELETED_BY_ADMIN', 'reading_progress', progressId, {
      book_id: deleted.rows[0].book_id,
      pages_read: deleted.rows[0].pages_read,
    });

    return res.status(200).json({ message: 'Reading progress deleted successfully' });
  } catch (error) {
    console.error('Admin delete progress error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/services (admin, super_admin)
export const getServicesConfig = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        s.service_key,
        s.display_name,
        s.description,
        s.is_enabled,
        s.updated_at,
        u.username AS updated_by_username
      FROM services_config s
      LEFT JOIN users u ON u.id = s.updated_by
      ORDER BY s.service_key ASC`
    );

    return res.status(200).json({ services: result.rows });
  } catch (error) {
    console.error('Get services config error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// PATCH /api/admin/services/:key (super_admin only)
export const toggleServiceConfig = async (req, res) => {
  try {
    const { key } = req.params;
    const { is_enabled } = req.body || {};

    if (typeof is_enabled !== 'boolean') {
      return res.status(400).json({ message: 'is_enabled must be a boolean.' });
    }

    const updated = await pool.query(
      `UPDATE services_config
       SET is_enabled = $1, updated_by = $2, updated_at = CURRENT_TIMESTAMP
       WHERE service_key = $3
       RETURNING *`,
      [is_enabled, req.user.id, key]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    await recordAudit(req.user.id, 'SERVICE_TOGGLED', 'service', key, {
      is_enabled,
    });

    return res.status(200).json({
      message: 'Service configuration updated',
      service: updated.rows[0],
    });
  } catch (error) {
    console.error('Toggle service error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/audit-logs (admin, super_admin)
export const getAuditLogs = async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 50));
    const result = await pool.query(
      `SELECT
        a.id,
        a.action,
        a.target_type,
        a.target_id,
        a.details,
        a.created_at,
        u.username AS actor_username,
        u.email AS actor_email,
        u.role AS actor_role
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $1`,
      [limit]
    );

    return res.status(200).json({
      count: result.rows.length,
      logs: result.rows,
    });
  } catch (error) {
    console.error('Get audit logs error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/system (super_admin only)
export const getSystemStats = async (req, res) => {
  try {
    const dbMetaQuery = pool
      .query(`
        SELECT
          version() AS pg_version,
          current_database() AS database_name,
          pg_size_pretty(pg_database_size(current_database())) AS database_size,
          NOW() AS server_time
      `)
      .catch(() =>
        pool.query(`
          SELECT
            version() AS pg_version,
            current_database() AS database_name,
            'restricted' AS database_size,
            NOW() AS server_time
        `)
      );

    const [dbInfo, tableCounts, services] = await Promise.all([
      dbMetaQuery,
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM users) AS users_rows,
          (SELECT COUNT(*)::int FROM books) AS books_rows,
          (SELECT COUNT(*)::int FROM reading_progress) AS reading_progress_rows,
          (SELECT COUNT(*)::int FROM services_config) AS services_rows,
          (SELECT COUNT(*)::int FROM audit_logs) AS audit_logs_rows,
          (SELECT COUNT(*)::int FROM catalog_books) AS catalog_books_rows,
          (SELECT COUNT(*)::int FROM user_library) AS user_library_rows,
          (SELECT COUNT(*)::int FROM reading_sessions) AS reading_sessions_rows,
          (SELECT COUNT(*)::int FROM bookmarks) AS bookmarks_rows,
          (SELECT COUNT(*)::int FROM book_provider_cache) AS book_provider_cache_rows
      `),
      pool.query('SELECT service_key, display_name, is_enabled, updated_at FROM services_config ORDER BY service_key'),
    ]);

    const mem = process.memoryUsage();
    return res.status(200).json({
      database: dbInfo.rows[0],
      tables: tableCounts.rows[0],
      services: services.rows,
      runtime: {
        node_version: process.version,
        platform: process.platform,
        uptime_seconds: Math.floor(process.uptime()),
        rss_mb: Math.round(mem.rss / 1024 / 1024),
        heap_used_mb: Math.round(mem.heapUsed / 1024 / 1024),
        pool_total: pool.totalCount,
        pool_idle: pool.idleCount,
        pool_waiting: pool.waitingCount,
      },
    });
  } catch (error) {
    console.error('Get system stats error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/catalog (admin, super_admin)
export const getCatalogAdmin = async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
    const access = typeof req.query.access === 'string' ? req.query.access.trim() : '';
    const visibility = typeof req.query.visibility === 'string' ? req.query.visibility.trim() : '';

    const conditions = [];
    const params = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(cb.title ILIKE $${params.length} OR cb.authors::text ILIKE $${params.length} OR cb.source_id ILIKE $${params.length})`);
    }
    if (source && source !== 'all') {
      params.push(source);
      conditions.push(`cb.source = $${params.length}`);
    }
    if (access && VALID_READING_ACCESS.has(access)) {
      params.push(access);
      conditions.push(`cb.reading_access = $${params.length}`);
    }
    if (visibility === 'featured') conditions.push('cb.is_featured = TRUE');
    if (visibility === 'hidden') conditions.push('cb.is_hidden = TRUE');
    if (visibility === 'visible') conditions.push('cb.is_hidden = FALSE');

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT
        cb.*,
        u.username AS moderated_by_username,
        (SELECT COUNT(*)::int FROM user_library ul WHERE ul.catalog_book_id = cb.id) AS saves_count
       FROM catalog_books cb
       LEFT JOIN users u ON u.id = cb.moderated_by
       ${whereClause}
       ORDER BY cb.is_featured DESC, cb.updated_at DESC, cb.id DESC
       LIMIT 100`,
      params
    );

    return res.status(200).json({
      count: result.rows.length,
      books: result.rows,
    });
  } catch (error) {
    console.error('Admin get catalog error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// PATCH /api/admin/catalog/:id/moderate (admin: feature/hide; super_admin: feature/hide + rights override)
export const moderateCatalogBook = async (req, res) => {
  try {
    const bookId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(bookId) || bookId <= 0 || bookId > MAX_PG_INT) {
      return res.status(400).json({ message: 'Invalid catalog book ID.' });
    }

    const {
      is_featured,
      is_hidden,
      rights_verified,
      reading_access,
      copyright_status,
      license_type,
      attribution,
      download_allowed,
    } = req.body || {};

    const touchingRights =
      rights_verified !== undefined ||
      reading_access !== undefined ||
      copyright_status !== undefined ||
      license_type !== undefined ||
      attribution !== undefined ||
      download_allowed !== undefined;

    if (touchingRights && req.user.role !== 'super_admin') {
      return res.status(403).json({
        message: 'Only a Super Admin can modify verified copyright or reading access classifications.',
      });
    }

    if (reading_access !== undefined && !VALID_READING_ACCESS.has(reading_access)) {
      return res.status(400).json({ message: 'Invalid reading_access value.' });
    }

    const existingRes = await pool.query('SELECT * FROM catalog_books WHERE id = $1', [bookId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ message: 'Catalog book not found.' });
    }

    const cur = existingRes.rows[0];
    const nextFeatured = typeof is_featured === 'boolean' ? is_featured : cur.is_featured;
    const nextHidden = typeof is_hidden === 'boolean' ? is_hidden : cur.is_hidden;
    const nextRightsVerified = typeof rights_verified === 'boolean' ? rights_verified : cur.rights_verified;
    const nextReadingAccess = reading_access !== undefined ? reading_access : cur.reading_access;
    const nextCopyright = copyright_status !== undefined ? sanitizePlainText(String(copyright_status), 60) : cur.copyright_status;
    const nextLicense = license_type !== undefined ? sanitizePlainText(String(license_type), 120) : cur.license_type;
    const nextAttribution = attribution !== undefined ? sanitizePlainText(String(attribution), 500) : cur.attribution;
    const nextDownloadAllowed = typeof download_allowed === 'boolean' ? download_allowed : cur.download_allowed;

    const updated = await pool.query(
      `UPDATE catalog_books
       SET is_featured = $1,
           is_hidden = $2,
           rights_verified = $3,
           reading_access = $4,
           copyright_status = $5,
           license_type = $6,
           attribution = $7,
           download_allowed = $8,
           moderated_by = $9,
           moderated_at = CURRENT_TIMESTAMP,
           rights_checked_at = CASE WHEN $10 THEN CURRENT_TIMESTAMP ELSE rights_checked_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $11
       RETURNING *`,
      [
        nextFeatured,
        nextHidden,
        nextRightsVerified,
        nextReadingAccess,
        nextCopyright,
        nextLicense,
        nextAttribution,
        nextDownloadAllowed,
        req.user.id,
        touchingRights,
        bookId,
      ]
    );

    await recordAudit(req.user.id, 'CATALOG_BOOK_MODERATED', 'catalog_book', bookId, {
      title: cur.title,
      is_featured: nextFeatured,
      is_hidden: nextHidden,
      reading_access: nextReadingAccess,
      rights_verified: nextRightsVerified,
    });

    return res.status(200).json({
      message: 'Catalog entry updated',
      book: updated.rows[0],
    });
  } catch (error) {
    console.error('Moderate catalog book error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/admin/providers/health (admin, super_admin)
export const getProviderHealthAdmin = async (req, res) => {
  try {
    const [health, cacheStats] = await Promise.all([
      runProviderHealthChecks(),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_entries,
          COUNT(*) FILTER (WHERE expires_at > NOW())::int AS active_entries,
          COALESCE(SUM(hit_count), 0)::int AS total_hits
        FROM book_provider_cache
      `),
    ]);

    return res.status(200).json({
      ...health,
      cache: cacheStats.rows[0],
    });
  } catch (error) {
    console.error('Get provider health error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

