import { body, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const requiredText = (field, max = 255) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const isoDate = (field, required = false) => {
  const chain = body(field).isISO8601({ strict: true }).withMessage(`${field} must be a valid ISO date`);
  return required ? chain : chain.optional({ nullable: true });
};

const queryDate = (field) =>
  query(field).optional().isISO8601({ strict: true }).withMessage(`${field} must be a valid ISO date`);

export const qrResolveRules = [
  body('payload').trim().notEmpty().withMessage('payload is required').isLength({ max: 500 }),
  body('action').optional({ nullable: true }).isIn(['issue', 'return', 'verify']).withMessage('Invalid QR action')
];

export const qrTransactionRules = [
  body('member_payload').trim().notEmpty().withMessage('member_payload is required').isLength({ max: 500 }),
  body('book_payload').trim().notEmpty().withMessage('book_payload is required').isLength({ max: 500 }),
  body('condition').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 500 }),
  body('due_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('due_at must be a valid ISO datetime')
];

export const conditionLogRules = [
  body('copy_id').isInt({ min: 1 }).withMessage('copy_id is required').toInt(),
  body('loan_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('stage').isIn(['issue', 'return', 'inspection']).withMessage('Invalid condition stage'),
  body('condition_grade').isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  optionalText('notes', 500)
];

export const conditionFlagRules = [
  body('needs_repair').optional({ nullable: true }).isBoolean().toBoolean(),
  body('needs_replacement').optional({ nullable: true }).isBoolean().toBoolean(),
  body('condition_grade').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']),
  optionalText('notes', 500)
];

export const conditionQueryRules = [
  query('status').optional().isIn(['needs_repair', 'needs_replacement', 'all']).withMessage('Invalid status'),
  query('q').optional().trim().isLength({ max: 190 }),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];

export const waiverCreditRules = [
  body('member_id').isInt({ min: 1 }).withMessage('member_id is required').toInt(),
  body('source').isIn(['manual']).withMessage('Only manual credits can be created directly'),
  body('amount').isDecimal({ decimal_digits: '0,2' }).withMessage('amount must be money'),
  optionalText('reason', 300)
];

export const waiverRequestRules = [
  body('amount').isDecimal({ decimal_digits: '0,2' }).withMessage('amount must be money'),
  requiredText('reason', 500),
  body('fine_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('credit_id').optional({ nullable: true }).isInt({ min: 1 }).toInt()
];

export const waiverDecisionRules = [
  body('decision').isIn(['approve', 'reject']).withMessage('decision must be approve or reject'),
  optionalText('decision_notes', 500)
];

export const reviewRules = [
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  body('loan_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('rating').isInt({ min: 1, max: 5 }).withMessage('rating must be 1–5').toInt(),
  optionalText('title', 160),
  body('body').trim().notEmpty().withMessage('body is required').isLength({ max: 2000 }).withMessage('body is too long')
];

export const reviewStatusRules = [
  body('status').isIn(['published', 'hidden']).withMessage('Invalid review status'),
  optionalText('decision_notes', 500)
];

export const communityRules = [
  requiredText('title', 200),
  requiredText('author', 190),
  body('isbn').optional({ nullable: true }).trim().isLength({ max: 32 }),
  body('condition_grade').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  body('listing_type').isIn(['donation', 'swap']).withMessage('listing_type must be donation or swap'),
  optionalText('description', 1000)
];

export const communityStatusRules = [
  body('status').isIn(['approved', 'declined', 'added_to_catalog']).withMessage('Invalid status'),
  optionalText('decision_notes', 500),
  body('shelf_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('tags').optional({ nullable: true }).trim().isLength({ max: 500 })
];

export const readingListRules = [
  requiredText('title', 180),
  optionalText('description', 1000),
  body('list_type').optional({ nullable: true }).isIn(['reading_list', 'course_pack']).withMessage('Invalid list type'),
  body('status').optional({ nullable: true }).isIn(['active', 'archived']).withMessage('Invalid status')
];

export const readingListItemRules = [
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  body('sort_order').optional({ nullable: true }).isInt({ min: 0 }).toInt(),
  body('is_required').optional({ nullable: true }).isBoolean().toBoolean()
];

export const reserveAllRules = [
  body('member_id').optional({ nullable: true }).isInt({ min: 1 }).toInt()
];

export const bookingRules = [
  body('seat_id').isInt({ min: 1 }).withMessage('seat_id is required').toInt(),
  body('start_at').isISO8601({ strict: true }).withMessage('start_at must be a valid ISO datetime'),
  body('end_at').isISO8601({ strict: true }).withMessage('end_at must be a valid ISO datetime')
];

export const checkInRules = [optionalText('notes', 300)];

export const preferenceRules = [
  body('theme').isIn(['light', 'dark']).withMessage('theme must be light or dark'),
  body('language').isIn(['en', 'es']).withMessage('language must be en or es')
];

export const yearQueryRules = [
  query('year').optional().isInt({ min: 2000, max: 2100 }).toInt()
];

export const heatmapQueryRules = [
  query('from').optional().isISO8601({ strict: true }),
  query('to').optional().isISO8601({ strict: true }),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt()
];

export const statusQueryRules = [
  query('status').optional().trim().isLength({ max: 40 }),
  query('q').optional().trim().isLength({ max: 190 }),
  queryDate('from'),
  queryDate('to'),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
