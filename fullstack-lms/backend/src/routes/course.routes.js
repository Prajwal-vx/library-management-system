import { Router } from 'express';
import * as controller from '../controllers/course.controller.js';
import { protect } from '../middleware/auth.js';
import { requireAcademic } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../middleware/validators.js';
import {
  bookIdParam,
  courseQueryRules,
  courseRules,
  programRules,
  progressRules,
  readingListRules
} from '../middleware/course.validators.js';

const router = Router();

router.get('/programs', protect, controller.listPrograms);
router.post('/programs', protect, requireAcademic, validate(programRules), controller.createProgram);

// Specific member routes are declared before /:id.
router.get('/me/books', protect, controller.myBooks);
router.patch('/progress/:bookId', protect, validate([...bookIdParam, ...progressRules]), controller.updateProgress);

router.get('/', protect, validate(courseQueryRules), controller.list);
router.post('/', protect, requireAcademic, validate(courseRules), controller.create);
router.get('/:id', protect, validate(idParam), controller.detail);
router.post('/:id/enroll', protect, validate(idParam), controller.enroll);
router.post('/:id/reading-list', protect, requireAcademic, validate([...idParam, ...readingListRules]), controller.createReadingList);
router.get('/:id/progress', protect, validate(idParam), controller.courseProgress);

export default router;
