import { Router } from 'express';
import * as controller from '../controllers/notification.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';

const router = Router();

router.get('/', protect, validate(listQuery), controller.list);
router.post('/read-all', protect, controller.readAll);
router.post('/:id/read', protect, validate(idParam), controller.markRead);

export default router;
