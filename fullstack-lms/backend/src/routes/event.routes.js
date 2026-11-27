import { Router } from 'express';
import * as controller from '../controllers/event.controller.js';
import { protect } from '../middleware/auth.js';
import { requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  announcementRules,
  attendanceRules,
  eventListRules,
  eventRules,
  idParam
} from '../middleware/event.validators.js';

const router = Router();

router.get('/', protect, validate(eventListRules), controller.list);
router.post('/', protect, requireStaff, validate(eventRules), controller.create);

router.get('/:id', protect, validate(idParam), controller.get);
router.post('/:id/register', protect, validate(idParam), controller.register);
router.post(
  '/:id/attendance',
  protect,
  requireStaff,
  validate([...idParam, ...attendanceRules]),
  controller.attendance
);
router.get('/:id/announcements', protect, validate(idParam), controller.listAnnouncements);
router.post(
  '/:id/announcements',
  protect,
  requireStaff,
  validate([...idParam, ...announcementRules]),
  controller.createAnnouncement
);
router.get('/:id/report', protect, requireStaff, validate(idParam), controller.report);
router.get('/:id/report.csv', protect, requireStaff, validate(idParam), controller.reportCsv);

export default router;
