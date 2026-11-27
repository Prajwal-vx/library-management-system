import { Router } from 'express';
import * as controller from '../controllers/sync.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { syncRules } from '../middleware/feature.validators.js';

const router = Router();

router.get('/status', protect, controller.status);
router.post('/events', protect, validate(syncRules), controller.events);

export default router;
