import { Router } from 'express';
import { param } from 'express-validator';
import * as controller from '../controllers/review.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { reviewRules, reviewStatusRules } from '../middleware/feature2.validators.js';

const router = Router();
const bookIdParam = [param('bookId').isInt({ min: 1 }).withMessage('bookId must be a positive integer').toInt()];

router.get('/', protect, validate(listQuery), controller.list);
router.get('/mine', protect, requireMember, controller.mine);
router.get('/popular', protect, controller.popular);
router.get('/book/:bookId', protect, validate(bookIdParam), controller.byBook);
router.post('/', protect, requireMember, validate(reviewRules), controller.create);
router.patch('/:id', protect, validate([...idParam, ...reviewRules]), controller.update);
router.patch('/:id/status', protect, requireStaff, validate([...idParam, ...reviewStatusRules]), controller.setStatus);
router.delete('/:id', protect, validate(idParam), controller.remove);

export default router;
