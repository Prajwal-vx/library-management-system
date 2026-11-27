import { body, param, query } from 'express-validator';

const CATEGORIES = [
  'account_access', 'borrowing', 'catalog_search', 'fines', 'reservations',
  'digital_resources', 'accessibility', 'other'
];
const STATUSES = ['open', 'assigned', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be positive').toInt()];

export const listRules = [
  query('status').optional().isIn(STATUSES).withMessage('Invalid ticket status'),
  query('category').optional().isIn(CATEGORIES).withMessage('Invalid ticket category'),
  query('priority').optional().isIn(PRIORITIES).withMessage('Invalid ticket priority'),
  query('q').optional().trim().isLength({ max: 190 }),
  query('from').optional().isISO8601({ strict: true }),
  query('to').optional().isISO8601({ strict: true }),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];

export const ticketRules = [
  body('subject').trim().notEmpty().withMessage('subject is required').isLength({ max: 180 }),
  body('body').trim().notEmpty().withMessage('body is required').isLength({ max: 3000 }),
  body('category').isIn(CATEGORIES).withMessage('Invalid ticket category'),
  body('priority').optional({ nullable: true }).isIn(PRIORITIES).withMessage('Invalid ticket priority')
];

export const commentRules = [
  body('body').trim().notEmpty().withMessage('body is required').isLength({ max: 3000 })
];

export const assignRules = [
  body('assignee_user_id').isInt({ min: 1 }).withMessage('assignee_user_id is required').toInt(),
  body('note').optional({ nullable: true }).trim().isLength({ max: 300 })
];

export const statusRules = [
  body('status').isIn(STATUSES).withMessage('Invalid ticket status'),
  body('note').optional({ nullable: true }).trim().isLength({ max: 500 })
];
