import { Router } from 'express';
import * as controller from '../controllers/digital-resource.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  grantRules,
  idParam,
  licenseRules,
  listRules,
  resourceRules,
  viewerRules
} from '../middleware/digital.validators.js';

const router = Router();

router.use(protect);

router.get('/', validate(listRules), controller.list);
router.post('/', requireStaff, validate(resourceRules), controller.create);

router.post('/sessions/:id/close', validate(idParam), controller.closeSession);

router.get('/:id', validate(idParam), controller.get);
router.get('/:id/viewer', validate([...idParam, ...viewerRules]), controller.openViewer);
router.post('/:id/license', requireStaff, validate([...idParam, ...licenseRules]), controller.saveLicense);
router.post('/:id/access', requireStaff, validate([...idParam, ...grantRules]), controller.grantAccess);

export default router;
