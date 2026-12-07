import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import pool from './config/db.js';
import { runMigrations } from './database/migrate.js';
import userRoutes from './routes/userRoutes.js';
import bookRoutes from './routes/bookRoutes.js';
import readingProgressRoutes from './routes/readingProgressRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import catalogRoutes from './routes/catalogRoutes.js';
import libraryRoutes from './routes/libraryRoutes.js';
import readingSessionRoutes from './routes/readingSessionRoutes.js';
import bookmarkRoutes from './routes/bookmarkRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import { generalLimiter } from './middleware/rateLimiter.js';
import { authenticateToken, requireRole } from './middleware/auth.js';

// Load environment variables
dotenv.config();

if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('FATAL: JWT_SECRET environment variable is required in production.');
    process.exit(1);
  }
  console.warn('WARNING: JWT_SECRET is not set. Authentication routes will fail.');
}

const app = express();
app.disable('x-powered-by');
const PORT = Number.parseInt(process.env.PORT, 10) || 5000;

// TRUST RENDER PROXY
app.set('trust proxy', 1);

// SECURITY HEADERS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function normalizeOrigin(value) {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
}

// ALLOWED FRONTEND ORIGINS (supports comma-separated FRONTEND_URL values)
const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...envOrigins,
]);

// MIDDLEWARES
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(generalLimiter);

// HOME ROUTE
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to ReadTrack API!',
    status: 'Running',
  });
});

// HEALTH CHECK
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
  });
});

// DATABASE TEST (Admin / Super Admin only)
app.get('/db_test', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');

    res.status(200).json({
      message: 'Database connected successfully',
      time: result.rows[0].now,
    });
  } catch (error) {
    console.error('Database test error:', error.message);

    res.status(500).json({
      message: 'Internal server error',
    });
  }
});

// PUBLIC SERVICE FLAGS (for UI status indicators)
app.get('/api/services/status', async (req, res) => {
  try {
    const result = await pool.query('SELECT service_key, is_enabled FROM services_config');
    const flags = {};
    for (const row of result.rows) {
      flags[row.service_key] = row.is_enabled;
    }
    res.status(200).json({ services: flags });
  } catch (error) {
    console.error('Public service status error:', error.message);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// API ROUTES
app.use('/api/users', userRoutes);
app.use('/api/books', bookRoutes);
app.use('/api/reading-progress', readingProgressRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/library', libraryRoutes);
app.use('/api/reading-sessions', readingSessionRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/analytics', analyticsRoutes);

// 404 JSON HANDLER
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// GLOBAL JSON ERROR HANDLER (catches malformed JSON & unexpected errors)
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ message: 'Invalid JSON payload' });
  }
  console.error('Unhandled server error:', err);
  return res.status(500).json({ message: 'Internal server error' });
});

// Ensure database schema exists & verify PostgreSQL connection on startup
async function initDatabase() {
  const target = process.env.DATABASE_URL
    ? 'DATABASE_URL (Supabase / remote PostgreSQL)'
    : `${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || 'readtrack_db'}`;

  try {
    await runMigrations();
    console.log(`Connected to PostgreSQL (${target}) successfully`);
  } catch (err) {
    console.error(`Database initialization error (${target}):`, err.message);
  }
}

await initDatabase();

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// GRACEFUL SHUTDOWN FOR RENDER DEPLOYS
function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error('Error closing PostgreSQL pool:', err.message);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
