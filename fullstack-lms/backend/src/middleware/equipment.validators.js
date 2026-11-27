import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];

export const equipmentListRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('q').optional().trim().isLength({ max: 190 }),
  query('status').optional().isIn(['available', 'issued', 'maintenance', 'retired', 'lost']),
  query('category_id').optional().isInt({ min: 1 }).toInt(),
  query('active').optional().isIn(['true', 'false', '1', '0'])
];

export const loanListRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('q').optional().trim().isLength({ max: 190 }),
  query('status').optional().isIn(['active', 'returned', 'overdue', 'lost', 'cancelled']),
  query('asset_id').optional().isInt({ min: 1 }).toInt()
];

export const categoryRules = [
  body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 120 }),
  optionalText('description', 500),
  optionalText('icon', 60),
  body('is_active').optional({ nullable: true }).isBoolean().toBoolean()
];

export const assetRules = [
  body('asset_tag').trim().notEmpty().withMessage('asset_tag is required').isLength({ max: 80 }),
  body('category_id').isInt({ min: 1 }).withMessage('category_id is required').toInt(),
  body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 160 }),
  optionalText('model', 120),
  optionalText('serial_number', 120),
  body('condition_grade').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']),
  body('status').optional({ nullable: true }).isIn(['available', 'maintenance', 'retired']),
  optionalText('location', 160),
  optionalText('notes', 500),
  body('acquired_at').optional({ nullable: true }).isISO8601({ strict: true })
];

export const issueRules = [
  optionalId('user_id'),
  optionalId('member_id'),
  body('user_id').custom((value, { req }) => {
    if (!value && !req.body?.member_id) throw new Error('Provide user_id or member_id');
    return true;
  }).withMessage('Provide user_id or member_id'),
  body('due_at').optional({ nullable: true }).isISO8601({ strict: true }),
  body('issue_condition').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']),
  optionalText('notes', 500)
];

export const returnRules = [
  body('return_condition').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']),
  body('status').optional({ nullable: true }).isIn(['returned', 'lost']),
  body('returned_at').optional({ nullable: true }).isISO8601({ strict: true }),
  optionalText('notes', 500)
];
