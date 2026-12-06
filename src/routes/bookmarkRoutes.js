import express from 'express';
import {
  createBookmark,
  deleteBookmark,
  getMyBookmarks,
} from '../controllers/bookmarkController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.use(authenticateToken, requireService('digital_reader'));

router.get('/', getMyBookmarks);
router.post('/', createBookmark);
router.delete('/:id', deleteBookmark);

export default router;
