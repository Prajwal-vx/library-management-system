import { Router } from 'express';
import * as controller from '../controllers/loan.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam, listQuery, loanIssueRules, loanReturnRules, renewalRules } from '../middleware/validators.js';

const router = Router();

router.get('/mine', protect, requireMember, controller.mine);
router.get('/', protect, requireStaff, validate(listQuery), controller.list);
router.post('/', protect, requireStaff, validate(loanIssueRules), controller.issue);
router.post('/:id/return', protect, requireStaff, validate([...idParam, ...loanReturnRules]), controller.returnLoan);
router.post('/:id/renew', protect, validate([...idParam, ...renewalRules]), controller.renew);
router.get('/:id', protect, validate(idParam), controller.get);

export default router;
