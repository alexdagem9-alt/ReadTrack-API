import express from 'express';
import {
    registerUser,
    loginUser,
    getMe,
    updateProfile,
    updatePreferences,
    changePassword,
    logoutAllSessions,
    exportMyData,
    deleteMyAccount,
} from '../controllers/userController.js';

import { authenticateToken } from '../middleware/auth.js';
import { authLimiter, sensitiveAccountLimiter } from '../middleware/rateLimiter.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.post('/register', authLimiter, requireService('registration'), registerUser);
router.post('/login', authLimiter, loginUser);
router.get('/me', authenticateToken, getMe);
router.patch('/me', authenticateToken, sensitiveAccountLimiter, updateProfile);
router.patch('/me/preferences', authenticateToken, updatePreferences);
router.put('/me/password', authenticateToken, sensitiveAccountLimiter, changePassword);
router.post('/me/logout-all', authenticateToken, sensitiveAccountLimiter, logoutAllSessions);
router.get('/me/export', authenticateToken, sensitiveAccountLimiter, exportMyData);
router.delete('/me', authenticateToken, sensitiveAccountLimiter, deleteMyAccount);

export default router;
