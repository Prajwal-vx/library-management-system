import { Router } from 'express';
import * as controller from '../controllers/helpdesk.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMemberOrFaculty, requireRole, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  assignRules,
  commentRules,
  idParam,
  listRules,
  statusRules,
  ticketRules
} from '../middleware/helpdesk.validators.js';

const router = Router();
const anyMember = requireRole('admin', 'librarian', 'faculty', 'member');

router.get('/categories', protect, anyMember, controller.listCategories);
router.get('/tickets', protect, anyMember, validate(listRules), controller.index);
router.post('/tickets', protect, requireMemberOrFaculty, validate(ticketRules), controller.create);
router.get('/tickets/:id', protect, anyMember, validate(idParam), controller.show);
router.post('/tickets/:id/comments', protect, anyMember, validate([...idParam, ...commentRules]), controller.addComment);
router.post('/tickets/:id/assign', protect, requireStaff, validate([...idParam, ...assignRules]), controller.assign);
router.patch('/tickets/:id/status', protect, anyMember, validate([...idParam, ...statusRules]), controller.updateStatus);

export default router;
