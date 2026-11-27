import { Router } from 'express';
import * as controller from '../controllers/research.controller.js';
import { protect } from '../middleware/auth.js';
import { requireAcademic } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  bookmarkRules,
  citationQueryRules,
  exportRules,
  noteRules,
  projectRules,
  sourceIdParam,
  sourceQueryRules,
  sourceRules,
  verifyRules
} from '../middleware/research.validators.js';

const router = Router();

router.get('/projects', protect, controller.listProjects);
router.post('/projects', protect, validate(projectRules), controller.createProject);

router.get('/sources', protect, validate(sourceQueryRules), controller.listSources);
router.post('/sources', protect, validate(sourceRules), controller.createSource);
router.patch('/sources/:sourceId/verify', protect, requireAcademic, validate([...sourceIdParam, ...verifyRules]), controller.verifySource);

router.get('/notes', protect, controller.listNotes);
router.post('/notes', protect, validate(noteRules), controller.createNote);

router.get('/bookmarks', protect, controller.listBookmarks);
router.post('/bookmarks', protect, validate(bookmarkRules), controller.createBookmark);

router.post('/citations/export', protect, validate(exportRules), controller.exportCitations);
router.get('/citations/:sourceId', protect, validate([...sourceIdParam, ...citationQueryRules]), controller.citation);

export default router;
