import { Router } from 'express';
import * as controller from '../controllers/locator.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { copyIdParam, locatorSearchRules } from '../middleware/feature.validators.js';

const router = Router();

router.use(protect);

router.get('/shelves', controller.shelves);
router.get('/search', validate(locatorSearchRules), controller.search);
router.get('/copies/:copyId', validate(copyIdParam), controller.copyDetail);

export default router;
