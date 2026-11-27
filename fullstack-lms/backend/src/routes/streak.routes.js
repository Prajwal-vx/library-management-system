import { Router } from 'express';
import * as controller from '../controllers/streak.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';

const router = Router();

router.get('/', protect, controller.index);
router.get('/me', protect, requireMember, controller.me);
router.get('/badges', protect, controller.badges);
router.get('/leaderboard', protect, controller.leaderboard);
router.post('/recalculate', protect, requireStaff, controller.recalculate);

export default router;
