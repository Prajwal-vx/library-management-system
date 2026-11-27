import { Router } from 'express';
import * as controller from '../controllers/lost.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery } from '../middleware/validators.js';
import { lostReportRules, lostResolveRules } from '../middleware/feature.validators.js';

const router = Router();

router.get('/', protect, requireStaff, validate(listQuery), controller.list);
router.get('/mine', protect, requireMember, controller.mine);
router.post('/', protect, requireMember, validate(lostReportRules), controller.create);
router.get('/:id', protect, validate(idParam), controller.get);
router.patch('/:id/resolve', protect, requireStaff, validate([...idParam, ...lostResolveRules]), controller.resolve);
router.post('/:id/complete', protect, requireStaff, validate(idParam), controller.complete);

export default router;
