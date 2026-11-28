import express from 'express';

import {
    createReadingProgress,
    getReadingProgress,
    getBookProgress
} from '../controllers/readingProgressController.js';

import { authenticateToken } from '../middleware/auth.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.use(authenticateToken, requireService('reading_progress'));

router.post('/', createReadingProgress);
router.get('/', getReadingProgress);
router.get('/book/:id', getBookProgress);

export default router;
