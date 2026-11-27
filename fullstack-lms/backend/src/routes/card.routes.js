import { Router } from 'express';
import * as controller from '../controllers/card.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { cardRegenerateRules } from '../middleware/feature.validators.js';

const router = Router();

router.get('/me', protect, controller.me);
router.get('/verify/:uuid', protect, requireStaff, controller.verify);
router.post('/regenerate', protect, requireStaff, validate(cardRegenerateRules), controller.regenerate);

export default router;
