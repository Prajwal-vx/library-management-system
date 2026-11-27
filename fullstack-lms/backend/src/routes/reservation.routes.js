import { Router } from 'express';
import * as controller from '../controllers/reservation.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery, reservationRules } from '../middleware/validators.js';

const router = Router();

router.get('/mine', protect, controller.mine);
router.post('/expire', protect, requireStaff, controller.expire);
router.get('/', protect, validate(listQuery), controller.list);
router.post('/', protect, validate(reservationRules), controller.create);
router.post('/:id/cancel', protect, validate(idParam), controller.cancel);
router.post('/:id/fulfill', protect, requireStaff, validate(idParam), controller.fulfill);
router.get('/:id', protect, validate(idParam), controller.get);

export default router;
