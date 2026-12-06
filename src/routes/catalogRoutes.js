import express from 'express';
import {
  getCatalogBook,
  getCategories,
  getFeatured,
  searchCatalogBooks,
  streamCatalogBookContent,
} from '../controllers/catalogController.js';
import { authenticateToken } from '../middleware/auth.js';
import { catalogLimiter } from '../middleware/rateLimiter.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/search', catalogLimiter, requireService('catalog_search'), searchCatalogBooks);
router.get('/categories', requireService('catalog_search'), getCategories);
router.get('/featured', requireService('catalog_search'), getFeatured);
router.get('/books/:id', requireService('catalog_search'), getCatalogBook);
router.get('/books/:id/content', requireService('digital_reader'), streamCatalogBookContent);

export default router;
