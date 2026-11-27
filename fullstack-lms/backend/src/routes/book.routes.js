import { Router } from 'express';
import * as controller from '../controllers/book.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  bookCreateRules, bookListRules, bookUpdateRules, copyCreateRules,
  copyIdParam, copyUpdateRules, idParam
} from '../middleware/validators.js';

const router = Router();

router.get('/', protect, validate(bookListRules), controller.list);
router.post('/', protect, requireStaff, validate(bookCreateRules), controller.create);
router.post('/:id/copies', protect, requireStaff, validate([...idParam, ...copyCreateRules]), controller.addCopies);
router.patch('/:id/copies/:copyId', protect, requireStaff, validate([...idParam, ...copyIdParam, ...copyUpdateRules]), controller.updateCopy);
router.delete('/:id/copies/:copyId', protect, requireStaff, validate([...idParam, ...copyIdParam]), controller.deleteCopy);
router.get('/:id', protect, validate(idParam), controller.get);
router.patch('/:id', protect, requireStaff, validate([...idParam, ...bookUpdateRules]), controller.update);
router.delete('/:id', protect, requireStaff, validate(idParam), controller.remove);

export default router;
