import { Router } from 'express';
import * as controller from '../controllers/fine.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { finePaymentRules, idParam, listQuery } from '../middleware/validators.js';

const router = Router();

router.get('/mine', protect, controller.mine);
router.post('/accrue', protect, requireStaff, controller.accrue);
router.get('/', protect, validate(listQuery), controller.list);
router.get('/:id', protect, validate(idParam), controller.get);
router.post('/:id/pay', protect, requireStaff, validate([...idParam, ...finePaymentRules]), controller.pay);
router.post('/:id/waive', protect, requireStaff, validate(idParam), controller.waive);

export default router;
