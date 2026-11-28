import pool from '../config/db.js';

export const requireService = (serviceKey) => async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT service_key, is_enabled
       FROM services_config
       WHERE service_key = ANY($1)`,
      [[serviceKey, 'maintenance_mode']]
    );

    const map = new Map(result.rows.map((r) => [r.service_key, r.is_enabled]));
    const isAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'super_admin');

    // Maintenance mode blocks non-admin users on service routes
    if (map.get('maintenance_mode') === true && !isAdmin) {
      return res.status(503).json({
        message: 'Platform is currently in maintenance mode. Please try again later.',
        code: 'MAINTENANCE_MODE'
      });
    }

    // Specific service toggle check
    if (map.has(serviceKey) && map.get(serviceKey) === false) {
      return res.status(503).json({
        message: `The ${serviceKey} service is currently disabled by an administrator.`,
        code: 'SERVICE_DISABLED',
        service: serviceKey
      });
    }

    next();
  } catch (error) {
    console.error('Service guard error:', error);
    return res.status(500).json({
      message: 'Internal server error'
    });
  }
};

