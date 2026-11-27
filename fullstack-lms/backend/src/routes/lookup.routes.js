import { Router } from 'express';
import { param } from 'express-validator';
import * as controller from '../controllers/lookup.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { lookupRules } from '../middleware/validators.js';

const router = Router();
const typeRule = param('type').isIn(['categories', 'publishers', 'shelves']).withMessage('Unknown lookup type');

router.get('/:type', protect, validate([typeRule]), controller.list);
router.post('/:type', protect, requireStaff, validate([typeRule, ...lookupRules]), controller.create);

export default router;
