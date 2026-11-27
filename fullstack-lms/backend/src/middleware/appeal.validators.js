import { body, param, query } from 'express-validator';

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be positive').toInt()];

export const listQueryRules = [
  query('status').optional().isIn(['pending', 'approved', 'rejected']).withMessage('Invalid status'),
  query('q').optional().trim().isLength({ max: 190 }),
  query('from').optional().isISO8601({ strict: true }),
  query('to').optional().isISO8601({ strict: true }),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];

export const renewalRules = [
  body('loan_id').isInt({ min: 1 }).withMessage('loan_id is required').toInt(),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 500 })
];

export const fineAppealRules = [
  body('fine_id').isInt({ min: 1 }).withMessage('fine_id is required').toInt(),
  body('reason').trim().isLength({ min: 10, max: 500 }).withMessage('Explain the dispute in 10–500 characters')
];

export const decisionRules = [
  body('decision').isIn(['approve', 'reject']).withMessage('decision must be approve or reject'),
  body('decision_notes').trim().isLength({ min: 10, max: 500 }).withMessage('Provide a decision explanation of at least 10 characters')
];

export const fineDecisionRules = [
  ...decisionRules,
  body('relief').optional({ nullable: true }).isIn(['uphold', 'reduce', 'dismiss']).withMessage('Invalid relief'),
  body('adjusted_amount').optional({ nullable: true }).isFloat({ min: 0 }).toFloat()
];
