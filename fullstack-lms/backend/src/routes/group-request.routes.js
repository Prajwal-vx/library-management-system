import { Router } from 'express';
import * as controller from '../controllers/group-request.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { groupDecisionRules } from '../middleware/feature.validators.js';

const router = Router();

router.get('/', protect, requireStaff, validate(listQuery), controller.list);
router.post('/:id/approve', protect, requireStaff, validate([...idParam, ...groupDecisionRules]), controller.approve);
router.post('/:id/decline', protect, requireStaff, validate([...idParam, ...groupDecisionRules]), controller.decline);
router.post('/:id/cancel', protect, validate(idParam), controller.cancel);

export default router;
