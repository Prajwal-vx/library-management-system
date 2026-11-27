import { Router } from 'express';
import * as controller from '../controllers/dashboard.controller.js';
import { protect } from '../middleware/auth.js';

const router = Router();

router.get('/', protect, controller.get);

export default router;
