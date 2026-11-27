import { Router } from 'express';
import * as controller from '../controllers/audit.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { auditQueryRules } from '../middleware/feature.validators.js';
import { idParam } from '../middleware/validators.js';

const router = Router();

router.use(protect);
router.use(requireStaff);

router.get('/export.csv', validate(auditQueryRules), controller.exportCsv);
router.get('/', validate(auditQueryRules), controller.list);
router.get('/:id', validate(idParam), controller.get);

export default router;
