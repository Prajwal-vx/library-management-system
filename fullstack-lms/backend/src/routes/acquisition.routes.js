import { Router } from 'express';
import * as controller from '../controllers/acquisition.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMemberOrFaculty, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  acquisitionListRules,
  acquisitionReportRules,
  approveRules,
  budgetRules,
  idParam,
  purchaseOrderRules,
  receivingRules,
  reviewRules,
  suggestionRules,
  supplierRules
} from '../middleware/acquisition.validators.js';

const router = Router();

// Suggestions and review queue
router.get('/suggestions', protect, validate(acquisitionListRules), controller.listSuggestions);
router.post(
  '/suggestions',
  protect,
  requireMemberOrFaculty,
  validate(suggestionRules),
  controller.createSuggestion
);
router.get('/requests', protect, requireStaff, validate(acquisitionListRules), controller.listRequests);
router.post(
  '/requests/:id/review',
  protect,
  requireStaff,
  validate([...idParam, ...reviewRules]),
  controller.review
);
router.post(
  '/requests/:id/approve',
  protect,
  requireStaff,
  validate([...idParam, ...approveRules]),
  controller.approve
);

// Suppliers, budgets and purchasing
router.get('/suppliers', protect, validate(acquisitionListRules), controller.listSuppliers);
router.post('/suppliers', protect, requireStaff, validate(supplierRules), controller.createSupplier);
router.get('/budgets', protect, requireStaff, validate(acquisitionListRules), controller.listBudgets);
router.post('/budgets', protect, requireStaff, validate(budgetRules), controller.createBudget);
router.get('/purchase-orders', protect, requireStaff, validate(acquisitionListRules), controller.listPurchaseOrders);
router.post(
  '/purchase-orders',
  protect,
  requireStaff,
  validate(purchaseOrderRules),
  controller.createPurchaseOrder
);
router.get('/purchase-orders/:id/items', protect, requireStaff, validate(idParam), controller.purchaseOrderItems);
router.get('/receiving', protect, requireStaff, controller.listReceiving);
router.post('/receiving', protect, requireStaff, validate(receivingRules), controller.receive);

// Reporting
router.get('/report', protect, requireStaff, validate(acquisitionReportRules), controller.report);
router.get('/report.csv', protect, requireStaff, validate(acquisitionReportRules), controller.reportCsv);

export default router;
