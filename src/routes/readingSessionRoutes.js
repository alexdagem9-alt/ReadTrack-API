import express from 'express';
import {
  getMyReadingSessions,
  syncReadingSession,
} from '../controllers/readingSessionController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.use(authenticateToken, requireService('reading_progress'));

router.get('/', getMyReadingSessions);
router.post('/sync', syncReadingSession);

export default router;
