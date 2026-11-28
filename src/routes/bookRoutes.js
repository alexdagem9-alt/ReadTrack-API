import express from 'express';

import {
    createBook,
    getBooks,
    updateBook,
    deleteBook
} from '../controllers/bookController.js';

import { authenticateToken } from '../middleware/auth.js';
import { requireService } from '../middleware/serviceGuard.js';

const router = express.Router();

// Protect all book routes and enforce service toggle
router.use(authenticateToken, requireService('books'));

// Create a book
router.post('/', createBook);

// Get all books
router.get('/', getBooks);

// Update a book
router.put('/:id', updateBook);

// Delete a book
router.delete('/:id', deleteBook);

export default router;
