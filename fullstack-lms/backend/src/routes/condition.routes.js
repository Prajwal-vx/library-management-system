import { Router } from 'express';
import * as controller from '../controllers/condition.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { copyIdParam } from '../middleware/feature.validators.js';
import {
  conditionFlagRules,
  conditionLogRules,
  conditionQueryRules
} from '../middleware/feature2.validators.js';

const router = Router();

router.get('/', protect, requireStaff, validate(conditionQueryRules), controller.list);
router.get('/:copyId', protect, requireStaff, validate(copyIdParam), controller.detail);
router.post('/log', protect, requireStaff, validate(conditionLogRules), controller.log);
router.post(
  '/:copyId/flags',
  protect,
  requireStaff,
  validate([...copyIdParam, ...conditionFlagRules]),
  controller.flags
);
router.post('/:copyId/repair', protect, requireStaff, validate(copyIdParam), controller.repair);

export default router;
