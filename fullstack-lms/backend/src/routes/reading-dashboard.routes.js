import { Router } from 'express';
import * as controller from '../controllers/reading-dashboard.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { yearQueryRules } from '../middleware/feature2.validators.js';

const router = Router();

router.get('/', protect, requireMember, validate(yearQueryRules), controller.get);
router.get('/report.pdf', protect, requireMember, validate(yearQueryRules), controller.pdf);

export default router;
