import express from 'express';
import {
  addToLibrary,
  getLibraryItem,
  getLibraryItemByCatalogId,
  getMyLibrary,
  removeFromLibrary,
  updateLibraryItem,
} from '../controllers/libraryController.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.use(authenticateToken, requireService('books'));

router.get('/', getMyLibrary);
router.get('/by-catalog/:catalogBookId', getLibraryItemByCatalogId);
router.get('/:id', getLibraryItem);
router.post('/', addToLibrary);
router.patch('/:id', updateLibraryItem);
router.delete('/:id', removeFromLibrary);

export default router;
