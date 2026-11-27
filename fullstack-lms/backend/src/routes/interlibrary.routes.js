import { Router } from 'express';
import * as controller from '../controllers/interlibrary.controller.js';
import { protect } from '../middleware/auth.js';
import { requireAcademic, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../middleware/validators.js';
import {
  branchRules,
  decisionRules,
  institutionQueryRules,
  institutionRules,
  membershipRules,
  policyRules,
  requestQueryRules,
  requestRules,
  transferRules
} from '../middleware/interlibrary.validators.js';

const router = Router();

router.get('/institutions', protect, controller.listInstitutions);
router.post('/institutions', protect, requireStaff, validate(institutionRules), controller.createInstitution);

router.get('/branches', protect, validate(institutionQueryRules), controller.listBranches);
router.post('/branches', protect, requireStaff, validate(branchRules), controller.createBranch);

router.get('/memberships', protect, controller.listMemberships);
router.post('/memberships', protect, requireStaff, validate(membershipRules), controller.createMembership);

router.get('/policies', protect, validate(institutionQueryRules), controller.listPolicies);
router.post('/policies', protect, requireStaff, validate(policyRules), controller.createPolicy);

router.get('/requests', protect, validate(requestQueryRules), controller.listRequests);
router.post('/requests', protect, validate(requestRules), controller.createRequest);
router.post('/requests/:id/decide', protect, requireAcademic, validate([...idParam, ...decisionRules]), controller.decide);
router.post('/requests/:id/transfer', protect, requireAcademic, validate([...idParam, ...transferRules]), controller.transfer);
router.post('/requests/:id/return', protect, requireAcademic, validate(idParam), controller.returnResource);

export default router;
