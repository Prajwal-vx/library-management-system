import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

export const visibilityRules = [
  body('visibility').isIn(['private', 'faculty', 'staff', 'everyone']).withMessage('Invalid visibility level'),
  optionalText('notes', 300)
];

export const policyRules = [
  body('record_type').trim().notEmpty().withMessage('record_type is required').isLength({ max: 80 }),
  body('retention_days').isInt({ min: 0, max: 36500 }).withMessage('retention_days must be 0–36500').toInt(),
  body('action').isIn(['keep', 'anonymize', 'delete']).withMessage('Invalid retention action'),
  body('is_active').optional({ nullable: true }).isBoolean().withMessage('is_active must be a boolean').toBoolean(),
  optionalText('description', 500)
];

export const deletionRequestRules = [
  body('scope')
    .isIn(['reading_history', 'loans', 'reviews', 'all_personal'])
    .withMessage('Invalid deletion scope'),
  optionalText('reason', 500)
];

export const deletionDecisionRules = [
  body('decision').isIn(['approve', 'reject', 'complete']).withMessage('decision must be approve, reject or complete'),
  optionalText('notes', 500),
  body('scheduled_for').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('scheduled_for must be an ISO datetime')
];

export const sensitiveAccessRules = [
  body('member_id').isInt({ min: 1 }).withMessage('member_id is required').toInt(),
  body('record_type')
    .isIn(['loans', 'fines', 'reviews', 'reading_history'])
    .withMessage('Invalid sensitive record type'),
  body('reason').trim().notEmpty().withMessage('A reason is required').isLength({ max: 300 }),
  body('access_type').optional({ nullable: true }).isIn(['read', 'export']).withMessage('Invalid access type'),
  body('endpoint').optional({ nullable: true }).trim().isLength({ max: 190 }),
  body('record_count').optional({ nullable: true }).isInt({ min: 0 }).toInt()
];

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];

export const privacyListRules = [
  query('status').optional().isIn(['pending', 'approved', 'rejected', 'completed']),
  query('scope').optional().isIn(['reading_history', 'loans', 'reviews', 'all_personal']),
  query('record_type').optional().isIn(['loans', 'fines', 'reviews', 'reading_history']),
  query('subject_member_id').optional().isInt({ min: 1 }).toInt(),
  query('actor_user_id').optional().isInt({ min: 1 }).toInt(),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
