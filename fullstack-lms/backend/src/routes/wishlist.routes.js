import { Router } from 'express';
import { body, param } from 'express-validator';
import * as controller from '../controllers/wishlist.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';

const router = Router();

const bookIdParam = [param('bookId').isInt({ min: 1 }).withMessage('bookId must be positive').toInt()];

router.get('/', protect, requireMember, controller.list);
router.get('/alerts', protect, requireMember, controller.alerts);
router.post(
  '/',
  protect,
  requireMember,
  validate([body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt()]),
  controller.add
);
router.post('/check', protect, requireStaff, controller.check);
router.delete('/:bookId', protect, requireMember, validate(bookIdParam), controller.remove);

export default router;
