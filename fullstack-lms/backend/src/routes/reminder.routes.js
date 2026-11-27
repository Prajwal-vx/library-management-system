import { Router } from 'express';
import * as controller from '../controllers/reminder.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';

const router = Router();

router.get('/', protect, validate(listQuery), controller.list);
router.get('/due', protect, requireStaff, validate(listQuery), controller.due);
router.post('/generate', protect, requireStaff, controller.generate);
router.post('/:id/send', protect, requireStaff, validate(idParam), controller.send);
router.post('/:id/skip', protect, validate(idParam), controller.skip);
router.post('/:id/renew', protect, requireMember, validate(idParam), controller.renew);

export default router;
