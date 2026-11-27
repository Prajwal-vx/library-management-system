import { Router } from 'express';
import { param } from 'express-validator';
import * as controller from '../controllers/waiver.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  statusQueryRules,
  waiverCreditRules,
  waiverDecisionRules,
  waiverRequestRules
} from '../middleware/feature2.validators.js';

const router = Router();

const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be positive').toInt()];
const loanIdParam = [param('loanId').isInt({ min: 1 }).withMessage('loanId must be positive').toInt()];

router.get('/', protect, validate(statusQueryRules), controller.index);
router.get('/credits', protect, validate(statusQueryRules), controller.credits);
router.post('/credits', protect, requireStaff, validate(waiverCreditRules), controller.grantCredit);
router.post('/requests', protect, requireMember, validate(waiverRequestRules), controller.createRequest);
router.post('/earn/early/:loanId', protect, requireStaff, validate(loanIdParam), controller.awardEarly);
router.post(
  '/:id/decide',
  protect,
  requireStaff,
  validate([...idParam, ...waiverDecisionRules]),
  controller.decide
);

export default router;
