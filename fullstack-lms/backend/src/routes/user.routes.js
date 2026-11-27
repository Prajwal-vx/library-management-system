import { Router } from 'express';
import * as controller from '../controllers/user.controller.js';
import { protect } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery, userCreateRules, userUpdateRules } from '../middleware/validators.js';

const router = Router();

router.use(protect);
router.use(requireAdmin);

router.get('/', validate(listQuery), controller.list);
router.post('/', validate(userCreateRules), controller.create);
router.get('/:id', validate(idParam), controller.get);
router.patch('/:id', validate([...idParam, ...userUpdateRules]), controller.update);

export default router;
