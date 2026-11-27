import { Router } from 'express';
import * as controller from '../controllers/appeal.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  decisionRules,
  fineAppealRules,
  fineDecisionRules,
  idParam,
  listQueryRules,
  renewalRules
} from '../middleware/appeal.validators.js';

const router = Router();

router.get('/policy', protect, controller.policy);
router.get('/renewals', protect, validate(listQueryRules), controller.renewals);
router.post('/renewals', protect, requireMember, validate(renewalRules), controller.createRenewal);
router.get('/fines', protect, validate(listQueryRules), controller.fineAppeals);
router.post('/fines', protect, requireMember, validate(fineAppealRules), controller.createFineAppeal);
router.post('/renewals/:id/decide', protect, requireStaff, validate([...idParam, ...decisionRules]), controller.decideRenewal);
router.post('/fines/:id/decide', protect, requireStaff, validate([...idParam, ...fineDecisionRules]), controller.decideFineAppeal);

export default router;
