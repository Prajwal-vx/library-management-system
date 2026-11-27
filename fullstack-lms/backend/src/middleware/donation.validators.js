import { body, param, query } from 'express-validator';

const requiredText = (field, max = 255) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];

export const offerRules = [
  requiredText('title', 200),
  requiredText('author', 190),
  body('isbn').optional({ nullable: true }).trim().isLength({ max: 32 }),
  body('condition_grade')
    .optional({ nullable: true })
    .isIn(['new', 'good', 'worn', 'damaged'])
    .withMessage('Invalid condition grade'),
  body('offer_type').optional({ nullable: true }).isIn(['donation', 'exchange']).withMessage('Invalid offer type'),
  body('community_book_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  optionalText('description', 1000)
];

export const inspectionRules = [
  body('condition_grade').isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  body('recommendation')
    .isIn(['accepted', 'rejected', 'needs_repair'])
    .withMessage('recommendation must be accepted, rejected or needs_repair'),
  optionalText('notes', 500)
];

export const decisionRules = [
  body('decision').optional({ nullable: true }).isIn(['accepted', 'rejected', 'needs_repair']).withMessage('Invalid decision'),
  optionalText('notes', 500),
  body('allowed_grades')
    .optional({ nullable: true })
    .isArray({ max: 4 })
    .withMessage('allowed_grades must be an array'),
  body('allowed_grades.*').isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  body('require_inspection').optional({ nullable: true }).isBoolean().withMessage('require_inspection must be a boolean').toBoolean(),
  body('auto_reject_damaged').optional({ nullable: true }).isBoolean().withMessage('auto_reject_damaged must be a boolean').toBoolean()
];

export const addInventoryRules = [
  body('barcode').optional({ nullable: true }).trim().isLength({ min: 3, max: 80 }).withMessage('barcode must be 3–80 characters'),
  body('book_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('shelf_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('condition_grade').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']).withMessage('Invalid condition grade'),
  body('tags').optional({ nullable: true }).trim().isLength({ max: 500 }),
  optionalText('notes', 500)
];

export const exchangeRules = [
  body('offer_id').isInt({ min: 1 }).withMessage('offer_id is required').toInt(),
  optionalText('notes', 500)
];

export const donationListRules = [
  query('status').optional().isIn(['submitted', 'inspected', 'accepted', 'rejected', 'needs_repair', 'converted', 'exchanged']),
  query('offer_type').optional().isIn(['donation', 'exchange']),
  query('source').optional().isIn(['donation', 'exchange']),
  query('q').optional().trim().isLength({ max: 190 }),
  query('recommendation').optional().isIn(['accepted', 'rejected', 'needs_repair']),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
