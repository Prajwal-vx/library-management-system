import { Router } from 'express';
import * as controller from '../controllers/request.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { bookRequestRules, bookRequestStatusRules } from '../middleware/feature.validators.js';
import { idParam } from '../middleware/validators.js';

const router = Router();

router.get('/to-buy', protect, requireStaff, controller.toBuy);
router.get('/', protect, controller.list);
router.post('/', protect, requireMember, validate(bookRequestRules), controller.create);
router.post('/:id/vote', protect, requireMember, validate(idParam), controller.vote);
router.patch('/:id/status', protect, requireStaff, validate([...idParam, ...bookRequestStatusRules]), controller.decide);
router.delete('/:id', protect, validate(idParam), controller.remove);

export default router;
