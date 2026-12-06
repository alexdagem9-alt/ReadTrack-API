import express from 'express';
import {
  getAdminOverview,
  getAllUsers,
  createUserBySuperAdmin,
  updateUserRole,
  updateUserStatus,
  deleteUserBySuperAdmin,
  getAllBooksAdmin,
  deleteBookAdmin,
  getAllProgressAdmin,
  deleteProgressAdmin,
  getServicesConfig,
  toggleServiceConfig,
  getAuditLogs,
  getSystemStats,
  getCatalogAdmin,
  moderateCatalogBook,
  getProviderHealthAdmin,
} from '../controllers/adminController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Every admin route requires a valid active JWT and at least 'admin' or 'super_admin' role
router.use(authenticateToken, requireRole('admin', 'super_admin'));

// Shared Admin + Super Admin capabilities
router.get('/overview', getAdminOverview);
router.get('/users', getAllUsers);
router.patch('/users/:id/status', updateUserStatus);
router.get('/books', getAllBooksAdmin);
router.delete('/books/:id', deleteBookAdmin);
router.get('/progress', getAllProgressAdmin);
router.delete('/progress/:id', deleteProgressAdmin);
router.get('/services', getServicesConfig);
router.get('/audit-logs', getAuditLogs);
router.get('/catalog', getCatalogAdmin);
router.patch('/catalog/:id/moderate', moderateCatalogBook);
router.get('/providers/health', getProviderHealthAdmin);

// Super Admin exclusive capabilities
router.post('/users', requireRole('super_admin'), createUserBySuperAdmin);
router.patch('/users/:id/role', requireRole('super_admin'), updateUserRole);
router.delete('/users/:id', requireRole('super_admin'), deleteUserBySuperAdmin);
router.patch('/services/:key', requireRole('super_admin'), toggleServiceConfig);
router.get('/system', requireRole('super_admin'), getSystemStats);

export default router;

