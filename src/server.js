import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import pool from './config/db.js';
import userRoutes from './routes/userRoutes.js';
import bookRoutes from './routes/bookRoutes.js';
import readingProgressRoutes from './routes/readingProgressRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { generalLimiter } from './middleware/rateLimiter.js';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// TRUST RENDER PROXY
app.set('trust proxy', 1);

// ALLOWED FRONTEND ORIGINS
const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  process.env.FRONTEND_URL,
].filter(Boolean);

// MIDDLEWARES
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(null, false);
  },
}));

app.use(express.json({ limit: '1mb' }));
app.use(generalLimiter);
// HOME ROUTE
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to ReadTrack API!',
    status: 'Running'
  });
});

// HEALTH CHECK
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

// DATABASE TEST
app.get('/db_test', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');

    res.status(200).json({
      message: 'Database connected successfully',
      time: result.rows[0].now
    });

  } catch (error) {
    console.error('Database test error:', error);

    res.status(500).json({
      message: 'Internal server error'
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
    console.error('Public service status error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// USER ROUTES
app.use('/api/users', userRoutes);

// BOOK ROUTES
app.use('/api/books', bookRoutes);

// READING PROGRESS ROUTES
app.use('/api/reading-progress', readingProgressRoutes);

// ADMIN & SUPER ADMIN PORTAL ROUTES
app.use('/api/admin', adminRoutes);

// DATABASE CONNECTION CHECK
pool.connect((err, client, release) => {
  if (err) {
    console.error('Database connection error:', err.message);
    return;
  }

  console.log(
    `Connected to PostgreSQL database (${process.env.DB_NAME || 'readtrack'}) successfully`
  );

  release();
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

export default app;
