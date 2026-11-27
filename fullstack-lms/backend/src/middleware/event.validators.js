import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];

export const eventListRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('q').optional().trim().isLength({ max: 190 }),
  query('status').optional().isIn(['draft', 'published', 'cancelled', 'completed']),
  query('type').optional().isIn(['library_event', 'academic_workshop'])
];

export const eventRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 180 }),
  optionalText('description', 4000),
  body('type').optional({ nullable: true }).isIn(['library_event', 'academic_workshop']),
  optionalText('location', 180),
  body('starts_at').isISO8601({ strict: true }).withMessage('starts_at must be an ISO date'),
  body('ends_at').isISO8601({ strict: true }).withMessage('ends_at must be an ISO date'),
  body('registration_deadline').optional({ nullable: true }).isISO8601({ strict: true }),
  body('capacity').optional({ nullable: true }).isInt({ min: 0, max: 100000 }).toInt(),
  body('waitlist_enabled').optional({ nullable: true }).isBoolean().toBoolean(),
  body('status').optional({ nullable: true }).isIn(['draft', 'published'])
];

export const announcementRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 180 }),
  body('body').trim().notEmpty().withMessage('body is required').isLength({ max: 4000 }),
  body('published_at').optional({ nullable: true }).isISO8601({ strict: true })
];

export const attendanceRules = [
  optionalId('user_id'),
  optionalId('member_id'),
  body('user_id').custom((value, { req }) => {
    if (!value && !req.body?.member_id) throw new Error('Provide user_id or member_id');
    return true;
  }).withMessage('Provide user_id or member_id'),
  body('status').optional({ nullable: true }).isIn(['attended', 'no_show', 'cancelled']),
  optionalText('notes', 300)
];
