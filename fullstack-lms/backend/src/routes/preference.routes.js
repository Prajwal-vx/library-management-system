import { Router } from 'express';
import * as controller from '../controllers/preference.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { preferenceRules } from '../middleware/feature2.validators.js';

const router = Router();

router.get('/', protect, controller.get);
router.put('/', protect, validate(preferenceRules), controller.save);

export default router;
