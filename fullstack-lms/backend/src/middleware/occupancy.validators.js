import { body, param, query } from 'express-validator';

const optionalText = (field, max = 300) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

export const roomIdParam = [
  param('roomId').isInt({ min: 1 }).withMessage('roomId must be a positive integer').toInt()
];

export const checkInRules = [
  body('booking_id').isInt({ min: 1 }).withMessage('booking_id is required').toInt(),
  optionalText('notes', 300)
];

export const sensorRules = [
  body('room_id').isInt({ min: 1 }).withMessage('room_id is required').toInt(),
  body('sensor_ref').trim().notEmpty().withMessage('sensor_ref is required').isLength({ max: 80 }),
  body('occupant_count')
    .isInt({ min: 0, max: 10000 })
    .withMessage('occupant_count must be between 0 and 10000')
    .toInt(),
  body('is_estimate').optional({ nullable: true }).isBoolean().withMessage('is_estimate must be a boolean').toBoolean(),
  body('recorded_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('recorded_at must be an ISO datetime'),
  optionalText('notes', 300)
];

export const snapshotRules = [
  body('room_id').isInt({ min: 1 }).withMessage('room_id is required').toInt()
];

export const occupancyQueryRules = [
  query('room_id').optional().isInt({ min: 1 }).withMessage('room_id must be a positive integer').toInt(),
  query('source').optional().isIn(['checkin', 'sensor']).withMessage('Invalid occupancy source'),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
