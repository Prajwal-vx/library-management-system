import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const requiredText = (field, max = 255) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const optionalInt = (field, min = 1) =>
  body(field).isInt({ min }).withMessage(`${field} must be at least ${min}`).toInt().optional({ nullable: true });

const isoDate = (field, required = false) => {
  const chain = body(field).isISO8601({ strict: true }).withMessage(`${field} must be a valid ISO date`);
  return required ? chain : chain.optional({ nullable: true });
};

const queryDate = (field) =>
  query(field).optional().isISO8601({ strict: true }).withMessage(`${field} must be a valid ISO date`);

export const locatorSearchRules = [
  query('q').optional().trim().isLength({ max: 190 }).withMessage('search text is too long'),
  query('isbn').optional().trim().isLength({ max: 32 }),
  query('shelf_id').optional().isInt({ min: 1 }).toInt()
];

export const moodRecommendRules = [
  query('mood').notEmpty().withMessage('mood is required').isLength({ max: 60 }),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt()
];

export const groupCreateRules = [requiredText('name', 120), optionalText('description', 500)];

export const groupMemberRules = [
  body('identifier').trim().notEmpty().withMessage('identifier is required').isLength({ max: 190 })
];

export const groupRequestRules = [
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  isoDate('due_at', false)
];

export const groupDecisionRules = [optionalText('notes', 500)];

export const lostReportRules = [
  optionalInt('loan_id'),
  body('copy_id').isInt({ min: 1 }).withMessage('copy_id is required').toInt(),
  body('reason').isIn(['lost', 'damaged']).withMessage('reason must be lost or damaged'),
  requiredText('details', 1000)
];

export const lostResolveRules = [
  body('resolution').isIn(['replace', 'pay_price', 'waive']).withMessage('Invalid resolution'),
  optionalText('notes', 500),
  body('amount').optional({ nullable: true }).isDecimal({ decimal_digits: '0,2' }).withMessage('amount must be money')
];

export const dropOffRules = [optionalText('notes', 300)];

export const verifyDropRules = [
  body('return_condition').optional({ nullable: true }).isIn(['good', 'damaged', 'lost']).withMessage('Invalid return condition'),
  optionalText('notes', 500)
];

export const cardRegenerateRules = [optionalInt('member_id')];

export const syncRules = [
  body('events').isArray({ min: 1, max: 100 }).withMessage('events must be a non-empty array'),
  body('events.*.client_id').isString().trim().notEmpty().isLength({ max: 120 }).withMessage('Invalid event client_id'),
  body('events.*.method').isIn(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']).withMessage('Invalid event method'),
  body('events.*.path').isString().trim().notEmpty().isLength({ max: 300 }).withMessage('Invalid event path'),
  body('events.*.occurred_at').optional({ nullable: true }).isISO8601({ strict: true })
];

export const bookRequestRules = [
  requiredText('title', 200),
  optionalText('author', 190),
  optionalText('isbn', 32),
  optionalText('reason', 1000)
];

export const bookRequestStatusRules = [
  body('status').isIn(['pending', 'shortlisted', 'approved', 'declined', 'purchased']).withMessage('Invalid status'),
  optionalText('notes', 500)
];

export const challengeCreateRules = [
  requiredText('title', 160),
  optionalText('description', 1000),
  body('goal_books').isInt({ min: 1, max: 365 }).withMessage('goal_books must be 1–365').toInt(),
  body('duration_days').isInt({ min: 1, max: 365 }).withMessage('duration_days must be 1–365').toInt(),
  isoDate('start_date', true),
  optionalText('reward', 200)
];

export const challengeUpdateRules = [
  optionalText('title', 160),
  optionalText('description', 1000),
  body('goal_books').optional({ nullable: true }).isInt({ min: 1, max: 365 }).toInt(),
  body('duration_days').optional({ nullable: true }).isInt({ min: 1, max: 365 }).toInt(),
  isoDate('start_date'),
  body('status').optional({ nullable: true }).isIn(['active', 'closed']).withMessage('Invalid status'),
  optionalText('reward', 200)
];

export const noticeRules = [
  requiredText('title', 180),
  body('body').trim().notEmpty().withMessage('body is required').isLength({ max: 5000 }).withMessage('body is too long'),
  body('type').optional({ nullable: true }).isIn(['announcement', 'new_arrival', 'book_club', 'author_talk', 'other']).withMessage('Invalid notice type'),
  body('pinned').optional({ nullable: true }).isBoolean().toBoolean(),
  isoDate('published_at'),
  isoDate('expires_at')
];

export const noticeUpdateRules = [
  optionalText('title', 180),
  body('body').optional({ nullable: true }).trim().notEmpty().isLength({ max: 5000 }),
  body('type').optional({ nullable: true }).isIn(['announcement', 'new_arrival', 'book_club', 'author_talk', 'other']),
  body('pinned').optional({ nullable: true }).isBoolean().toBoolean(),
  isoDate('published_at'),
  isoDate('expires_at'),
  body('status').optional({ nullable: true }).isIn(['published', 'archived']).withMessage('Invalid status')
];

export const rsvpRules = [
  body('status').isIn(['going', 'maybe', 'declined']).withMessage('Invalid RSVP status')
];

export const trustAdjustRules = [
  body('points_delta').isInt({ min: -100, max: 100 }).withMessage('points_delta must be between -100 and 100').toInt(),
  requiredText('reason', 200)
];

export const auditQueryRules = [
  query('q').optional().trim().isLength({ max: 190 }),
  query('action').optional().trim().isLength({ max: 120 }),
  query('entity_type').optional().trim().isLength({ max: 80 }),
  queryDate('from'),
  queryDate('to'),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];

export const memberIdParam = [param('memberId').isInt({ min: 1 }).withMessage('memberId must be positive').toInt()];
export const copyIdParam = [param('copyId').isInt({ min: 1 }).withMessage('copyId must be positive').toInt()];
export const userIdParam = [param('userId').isInt({ min: 1 }).withMessage('userId must be positive').toInt()];
