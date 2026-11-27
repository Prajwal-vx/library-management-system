import { Router } from 'express';
import * as controller from '../controllers/kiosk.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  kioskIssueRules,
  kioskListRules,
  kioskReturnRules,
  sessionParam,
  sessionRules
} from '../middleware/kiosk.validators.js';

const router = Router();

router.use(protect);

router.get('/terminals', controller.terminals);
router.post('/sessions', validate(sessionRules), controller.startSession);
router.post('/sessions/:id/close', validate(sessionParam), controller.closeSession);
router.post('/issue', validate(kioskIssueRules), controller.issue);
router.post('/return', validate(kioskReturnRules), controller.returnBook);
router.get('/transactions', validate(kioskListRules), controller.transactions);
router.get('/errors', requireStaff, validate(kioskListRules), controller.errors);

export default router;
