import { Router } from 'express';
import * as controller from '../controllers/member.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery, memberCreateRules, memberUpdateRules } from '../middleware/validators.js';

const router = Router();

router.use(protect);
router.use(requireStaff);

router.get('/', validate(listQuery), controller.list);
router.post('/', validate(memberCreateRules), controller.create);
router.patch('/:id/deactivate', validate(idParam), controller.deactivate);
router.get('/:id/history', validate(idParam), controller.history);
router.get('/:id', validate(idParam), controller.get);
router.patch('/:id', validate([...idParam, ...memberUpdateRules]), controller.update);

export default router;
