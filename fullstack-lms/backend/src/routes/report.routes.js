import { Router } from 'express';
import * as controller from '../controllers/report.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { reportQueryRules } from '../middleware/validators.js';

const router = Router();

router.use(protect);
router.use(requireStaff);

router.get('/overdue', controller.overdue);
router.get('/most-borrowed', validate(reportQueryRules), controller.mostBorrowed);
router.get('/fines.csv', validate(reportQueryRules), controller.finesCsv);
router.get('/fines', validate(reportQueryRules), controller.fines);

export default router;
