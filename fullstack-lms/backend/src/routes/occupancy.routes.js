import { Router } from 'express';
import * as controller from '../controllers/occupancy.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMember, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  checkInRules,
  occupancyQueryRules,
  roomIdParam,
  sensorRules,
  snapshotRules
} from '../middleware/occupancy.validators.js';

const router = Router();

// Aggregate reads are privacy-safe: counts, source and estimate only.
router.get('/', protect, controller.overview);
router.get('/report.csv', protect, requireStaff, validate(occupancyQueryRules), controller.reportCsv);
router.get('/:roomId', protect, validate(roomIdParam), controller.room);

// Voluntary check-in reuses the existing study booking workflow.
router.post('/check-in', protect, requireMember, validate(checkInRules), controller.checkIn);

// Sensor readings are anonymous and staff-only.
router.post('/sensors', protect, requireStaff, validate(sensorRules), controller.recordSensor);
router.post('/snapshots', protect, requireStaff, validate(snapshotRules), controller.createSnapshot);

export default router;
