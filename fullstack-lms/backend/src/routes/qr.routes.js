import { Router } from 'express';
import { param } from 'express-validator';
import * as controller from '../controllers/qr.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { qrResolveRules, qrTransactionRules } from '../middleware/feature2.validators.js';

const router = Router();

const codeParamRules = [
  param('type').isIn(['book', 'member']).withMessage('type must be book or member'),
  param('id').isInt({ min: 1 }).withMessage('id must be positive').toInt()
];

router.get('/code/:type/:id', protect, validate(codeParamRules), controller.code);
router.post('/resolve', protect, requireStaff, validate(qrResolveRules), controller.resolve);
router.post('/issue', protect, requireStaff, validate(qrTransactionRules), controller.issue);
router.post('/return', protect, requireStaff, validate(qrTransactionRules), controller.returnLoan);

export default router;
