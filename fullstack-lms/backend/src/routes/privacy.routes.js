import { Router } from 'express';
import * as controller from '../controllers/privacy.controller.js';
import { protect } from '../middleware/auth.js';
import { requireAdmin, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  deletionDecisionRules,
  deletionRequestRules,
  idParam,
  policyRules,
  privacyListRules,
  sensitiveAccessRules,
  visibilityRules
} from '../middleware/privacy.validators.js';

const router = Router();

router.get('/visibility', protect, controller.visibility);
router.put('/visibility', protect, validate(visibilityRules), controller.updateVisibility);

router.get('/policies', protect, controller.policies);
router.post('/policies', protect, requireAdmin, validate(policyRules), controller.createPolicy);

router.post('/deletion-requests', protect, validate(deletionRequestRules), controller.createDeletionRequest);
router.get('/deletion-requests', protect, validate(privacyListRules), controller.deletionRequests);
router.post('/deletion-requests/:id/decide', protect, requireAdmin, validate([...idParam, ...deletionDecisionRules]), controller.decideDeletionRequest);

// Every staff read of another member's sensitive records is logged here.
router.post('/sensitive-access', protect, requireStaff, validate(sensitiveAccessRules), controller.sensitiveAccess);
router.get('/sensitive-access', protect, requireAdmin, validate(privacyListRules), controller.sensitiveAccessLog);

export default router;
