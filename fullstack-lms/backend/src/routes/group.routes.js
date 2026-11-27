import { Router } from 'express';
import * as controller from '../controllers/group.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../middleware/validators.js';
import {
  groupCreateRules,
  groupMemberRules,
  groupRequestRules,
  userIdParam
} from '../middleware/feature.validators.js';

const router = Router();

router.get('/', protect, controller.list);
router.post('/', protect, validate(groupCreateRules), controller.create);
router.get('/:id', protect, validate(idParam), controller.get);
router.post('/:id/members', protect, validate([...idParam, ...groupMemberRules]), controller.addMember);
router.delete('/:id/members/:userId', protect, validate([...idParam, ...userIdParam]), controller.removeMember);
router.post('/:id/requests', protect, validate([...idParam, ...groupRequestRules]), controller.createRequest);
router.delete('/:id', protect, validate(idParam), controller.dissolve);

export default router;
