import express from 'express';
import {
    registerUser,
    loginUser,
    getMe
} from '../controllers/userController.js';

import { authenticateToken } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.post('/register', authLimiter, requireService('registration'), registerUser);
router.post('/login', authLimiter, loginUser);
router.get('/me', authenticateToken, getMe);

export default router;
