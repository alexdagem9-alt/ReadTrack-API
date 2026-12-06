import express from 'express';
import { getAnalyticsOverview } from '../controllers/analyticsController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateToken);
router.get('/overview', getAnalyticsOverview);

export default router;
