import { Router } from 'express';
import * as controller from '../controllers/accessibility.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  formatQueryRules,
  formatRules,
  preferencesRules
} from '../middleware/accessibility.validators.js';

const router = Router();

router.get('/preferences', protect, controller.getPreferences);
router.put('/preferences', protect, validate(preferencesRules), controller.savePreferences);
router.get('/formats', protect, validate(formatQueryRules), controller.listFormats);
router.post('/formats', protect, requireStaff, validate(formatRules), controller.createFormat);

export default router;
