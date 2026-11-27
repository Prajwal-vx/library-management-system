import { Router } from 'express';
import * as controller from '../controllers/challenge.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { challengeCreateRules, challengeUpdateRules } from '../middleware/feature.validators.js';
import { idParam } from '../middleware/validators.js';

const router = Router();

router.get('/mine', protect, requireMember, controller.mine);
router.get('/', protect, controller.list);
router.post('/', protect, requireStaff, validate(challengeCreateRules), controller.create);
router.get('/:id', protect, validate(idParam), controller.get);
router.patch('/:id', protect, requireStaff, validate([...idParam, ...challengeUpdateRules]), controller.update);
router.post('/:id/enroll', protect, requireMember, validate(idParam), controller.enroll);
router.post('/:id/certificate', protect, requireMember, validate(idParam), controller.certificate);

export default router;
