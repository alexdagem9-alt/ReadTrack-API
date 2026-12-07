import jwt from 'jsonwebtoken';
import pool from '../config/db.js';

export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        message: 'Access denied. No token provided.'
      });
    }

    const token = authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        message: 'Access denied. Token is missing.'
      });
    }

    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET is not configured');
      return res.status(500).json({
        message: 'Internal server error'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { algorithms: ['HS256'] }
    );

    // Always verify fresh role, active status, and token_version from PostgreSQL
    const userRes = await pool.query(
      'SELECT id, username, email, role, is_active, token_version, preferences, created_at FROM users WHERE id = $1',
      [decoded.id]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({
        message: 'User account no longer exists.'
      });
    }

    const currentUser = userRes.rows[0];
    if (!currentUser.is_active) {
      return res.status(403).json({
        message: 'Account is deactivated. Contact an administrator.'
      });
    }

    if (
      decoded.token_version !== undefined &&
      decoded.token_version !== currentUser.token_version
    ) {
      return res.status(401).json({
        message: 'Session has been invalidated. Please sign in again.'
      });
    }

    req.user = currentUser;
    next();
  } catch (error) {
    if (
      error.name === 'TokenExpiredError' ||
      error.name === 'JsonWebTokenError'
    ) {
      return res.status(401).json({
        message: 'Invalid or expired token'
      });
    }

    console.error('Authentication error:', error);
    return res.status(500).json({
      message: 'Internal server error'
    });
  }
};

export const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      message: 'Authentication required.'
    });
  }

  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      message: 'Forbidden. Insufficient permissions for this action.'
    });
  }

  next();
};
