import { Router } from 'express';
import * as controller from '../controllers/passport.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { copyIdParam } from '../middleware/feature.validators.js';
import { idParam, listQuery } from '../middleware/validators.js';

const router = Router();

router.use(protect);

router.get('/books/:id', validate(idParam), controller.book);
router.get('/copies/:copyId', validate(copyIdParam), controller.copy);
router.get('/popular', validate(listQuery), controller.popular);

export default router;
