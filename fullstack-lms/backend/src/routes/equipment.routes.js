import { Router } from 'express';
import * as controller from '../controllers/equipment.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  assetRules,
  categoryRules,
  equipmentListRules,
  idParam,
  issueRules,
  loanListRules,
  returnRules
} from '../middleware/equipment.validators.js';

const router = Router();

router.get('/categories', protect, validate(equipmentListRules), controller.listCategories);
router.post('/categories', protect, requireStaff, validate(categoryRules), controller.createCategory);

router.get('/assets', protect, validate(equipmentListRules), controller.listAssets);
router.post('/assets', protect, requireStaff, validate(assetRules), controller.createAsset);
router.get('/assets/:id/history', protect, validate(idParam), controller.assetHistory);
router.post(
  '/assets/:id/issue',
  protect,
  requireStaff,
  validate([...idParam, ...issueRules]),
  controller.issue
);

router.get('/loans', protect, validate(loanListRules), controller.listLoans);
router.post(
  '/loans/:id/return',
  protect,
  requireStaff,
  validate([...idParam, ...returnRules]),
  controller.returnLoan
);
router.get('/overdue', protect, requireStaff, controller.overdue);

export default router;
