import { Router } from 'express';
import * as controller from '../controllers/community.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { communityRules, communityStatusRules } from '../middleware/feature2.validators.js';

const router = Router();

router.get('/', protect, validate([...listQuery]), controller.list);
router.get('/mine', protect, requireMember, controller.mine);
router.post('/', protect, requireMember, validate(communityRules), controller.create);
router.patch('/:id/status', protect, requireStaff, validate([...idParam, ...communityStatusRules]), controller.decide);

export default router;
