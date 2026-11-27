import { Router } from 'express';
import * as controller from '../controllers/discovery.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { moodRecommendRules } from '../middleware/feature.validators.js';

const router = Router();

router.use(protect);

router.get('/moods', controller.moods);
router.get('/recommendations', validate(moodRecommendRules), controller.recommendations);

export default router;
