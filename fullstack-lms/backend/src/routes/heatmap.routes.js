import { Router } from 'express';
import * as controller from '../controllers/heatmap.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { heatmapQueryRules } from '../middleware/feature2.validators.js';

const router = Router();

router.get('/', protect, requireStaff, validate(heatmapQueryRules), controller.get);
router.post('/snapshot', protect, requireStaff, controller.createSnapshot);

export default router;
