import { Router } from 'express';
import { param } from 'express-validator';
import * as controller from '../controllers/reading-list.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { readingListItemRules, readingListRules, reserveAllRules } from '../middleware/feature2.validators.js';

const router = Router();
const itemIdParam = [param('itemId').isInt({ min: 1 }).withMessage('itemId must be a positive integer').toInt()];

router.get('/', protect, validate(listQuery), controller.list);
router.get('/:id', protect, validate(idParam), controller.detail);
router.post('/', protect, requireStaff, validate(readingListRules), controller.create);
router.patch('/:id', protect, requireStaff, validate([...idParam, ...readingListRules]), controller.update);
router.post('/:id/items', protect, requireStaff, validate([...idParam, ...readingListItemRules]), controller.addItem);
router.delete('/:id/items/:itemId', protect, requireStaff, validate([...idParam, ...itemIdParam]), controller.removeItem);
router.post('/:id/reserve-all', protect, requireMember, validate([...idParam, ...reserveAllRules]), controller.reserveAll);

export default router;
