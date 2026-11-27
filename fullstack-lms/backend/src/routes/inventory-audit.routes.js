import { Router } from 'express';
import * as controller from '../controllers/inventory-audit.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  auditListRules,
  auditRules,
  findingListRules,
  findingVerifyRules,
  idParam,
  scanRules
} from '../middleware/inventory.validators.js';

const router = Router();

router.use(protect, requireStaff);

router.get('/', validate(auditListRules), controller.list);
router.post('/', validate(auditRules), controller.create);

router.post('/findings/:id/verify', validate([...idParam, ...findingVerifyRules]), controller.verify);

router.get('/:id', validate(idParam), controller.get);
router.post('/:id/scans', validate([...idParam, ...scanRules]), controller.addScans);
router.post('/:id/analyze', validate(idParam), controller.analyze);
router.get('/:id/findings', validate([...idParam, ...findingListRules]), controller.findings);
router.get('/:id/report.csv', validate(idParam), controller.reportCsv);

export default router;
