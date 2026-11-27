import { Router } from 'express';
import * as controller from '../controllers/trust.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { memberIdParam, trustAdjustRules } from '../middleware/feature.validators.js';
import { listQuery } from '../middleware/validators.js';

const router = Router();

router.get('/me', protect, controller.me);
router.get('/members', protect, requireStaff, validate(listQuery), controller.listMembers);
router.get('/members/:memberId', protect, requireStaff, validate(memberIdParam), controller.getMember);
router.post(
  '/members/:memberId/adjust',
  protect,
  requireStaff,
  validate([...memberIdParam, ...trustAdjustRules]),
  controller.adjust
);
router.post('/recalculate', protect, requireStaff, controller.recalculate);

export default router;
