import { Router } from 'express';
import * as controller from '../controllers/study.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { bookingRules, checkInRules } from '../middleware/feature2.validators.js';

const router = Router();

router.get('/rooms', protect, controller.rooms);
router.get('/availability', protect, controller.availability);
router.get('/mine', protect, requireMember, controller.mine);
router.get('/', protect, requireStaff, validate(listQuery), controller.list);
router.post('/bookings', protect, requireMember, validate(bookingRules), controller.book);
router.post('/expire', protect, requireStaff, controller.expire);
router.post('/:id/check-in', protect, requireMember, validate([...idParam, ...checkInRules]), controller.checkIn);
router.post('/:id/cancel', protect, requireMember, validate(idParam), controller.cancel);
router.post('/:id/release', protect, requireStaff, validate(idParam), controller.release);

export default router;
