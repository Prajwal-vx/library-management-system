import { Router } from 'express';
import * as controller from '../controllers/notice.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { noticeRules, noticeUpdateRules, rsvpRules } from '../middleware/feature.validators.js';
import { idParam } from '../middleware/validators.js';

const router = Router();

router.get('/events', protect, controller.events);
router.get('/', protect, controller.list);
router.post('/', protect, requireStaff, validate(noticeRules), controller.create);
router.patch('/:id', protect, requireStaff, validate([...idParam, ...noticeUpdateRules]), controller.update);
router.delete('/:id', protect, requireStaff, validate(idParam), controller.archive);
router.post('/:id/rsvp', protect, requireMember, validate([...idParam, ...rsvpRules]), controller.rsvp);

export default router;
