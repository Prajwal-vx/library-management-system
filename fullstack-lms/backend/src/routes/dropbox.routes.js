import { Router } from 'express';
import * as controller from '../controllers/dropbox.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../middleware/validators.js';
import { dropOffRules, verifyDropRules } from '../middleware/feature.validators.js';

const router = Router();

// Static path first so it is not swallowed by /:id routes.
router.get('/dropbox', protect, requireStaff, controller.list);
router.post('/:id/drop-off', protect, validate([...idParam, ...dropOffRules]), controller.dropOff);
router.post('/:id/verify-drop', protect, requireStaff, validate([...idParam, ...verifyDropRules]), controller.verifyDrop);
router.post('/:id/cancel-drop', protect, validate(idParam), controller.cancelDrop);

export default router;
