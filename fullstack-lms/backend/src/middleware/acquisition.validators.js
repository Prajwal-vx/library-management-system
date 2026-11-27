import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

const money = (field) =>
  body(field)
    .isDecimal({ decimal_digits: '0,2' })
    .withMessage(`${field} must be a money amount`)
    .optional({ nullable: true });

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];

export const acquisitionListRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional().isIn(['pending', 'shortlisted', 'approved', 'rejected', 'ordered', 'received', 'cancelled']),
  query('q').optional().trim().isLength({ max: 190 }),
  query('isbn').optional().trim().isLength({ max: 32 }),
  query('fiscal_year').optional().trim().isLength({ max: 20 }),
  query('active').optional().isIn(['true', 'false', '1', '0'])
];

export const suggestionRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 255 }),
  optionalText('author', 190),
  body('isbn')
    .optional({ nullable: true })
    .trim()
    .matches(/^[0-9Xx-]{10,17}$/)
    .withMessage('Enter a valid ISBN-10 or ISBN-13'),
  optionalText('publisher', 190),
  optionalText('reason', 1000),
  money('estimated_price'),
  body('quantity').optional({ nullable: true }).isInt({ min: 1, max: 100 }).toInt(),
  optionalId('request_id'),
  optionalId('budget_id')
];

export const reviewRules = [
  body('status').isIn(['shortlisted', 'rejected']).withMessage('status must be shortlisted or rejected'),
  optionalText('notes', 500)
];

export const approveRules = [optionalId('budget_id'), optionalText('notes', 500)];

export const supplierRules = [
  body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 160 }),
  optionalText('contact_name', 120),
  body('email').optional({ nullable: true }).isEmail().normalizeEmail(),
  optionalText('phone', 30),
  optionalText('address', 500),
  optionalText('payment_terms', 120),
  optionalText('notes', 1000),
  body('is_active').optional({ nullable: true }).isBoolean().toBoolean()
];

export const budgetRules = [
  body('fiscal_year').trim().matches(/^\d{4}(-\d{2})?$/).withMessage('fiscal_year must look like 2026 or 2026-01'),
  body('scope_name').optional({ nullable: true }).trim().isLength({ min: 2, max: 120 }),
  body('allocated_amount').isDecimal({ decimal_digits: '0,2' }).withMessage('allocated_amount must be money'),
  optionalText('notes', 500)
];

export const purchaseOrderRules = [
  body('supplier_id').isInt({ min: 1 }).withMessage('supplier_id is required').toInt(),
  optionalId('acquisition_request_id'),
  optionalId('budget_id'),
  optionalText('po_number', 40),
  body('status').optional({ nullable: true }).isIn(['draft', 'sent']),
  body('ordered_at').optional({ nullable: true }).isISO8601({ strict: true }),
  body('expected_at').optional({ nullable: true }).isISO8601({ strict: true }),
  optionalText('notes', 500),
  body('items').optional().isArray({ max: 100 }).withMessage('items must be an array of at most 100 entries'),
  body('items.*.acquisition_request_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('items.*.title').optional({ nullable: true }).trim().isLength({ max: 255 }),
  body('items.*.author').optional({ nullable: true }).trim().isLength({ max: 190 }),
  body('items.*.isbn').optional({ nullable: true }).trim().matches(/^[0-9Xx-]{10,17}$/),
  body('items.*.quantity').optional({ nullable: true }).isInt({ min: 1, max: 10000 }).toInt(),
  body('items.*.unit_price').optional({ nullable: true }).isDecimal({ decimal_digits: '0,2' })
];

export const receivingRules = [
  body('purchase_order_id').isInt({ min: 1 }).withMessage('purchase_order_id is required').toInt(),
  optionalId('purchase_order_item_id'),
  body('quantity').isInt({ min: 1, max: 10000 }).withMessage('quantity must be at least 1').toInt(),
  body('condition_grade').optional({ nullable: true }).isIn(['new', 'good', 'worn', 'damaged']),
  body('barcodes').optional().isArray({ max: 10000 }).withMessage('barcodes must be an array'),
  body('barcodes.*').isString().trim().notEmpty().isLength({ max: 80 }),
  body('received_at').optional({ nullable: true }).isISO8601({ strict: true }),
  optionalText('notes', 500),
  body('create_catalog').optional({ nullable: true }).isBoolean().toBoolean()
];

export const acquisitionReportRules = [
  query('status').optional().isIn(['pending', 'shortlisted', 'approved', 'rejected', 'ordered', 'received', 'cancelled']),
  query('from').optional().isISO8601({ strict: true }),
  query('to').optional().isISO8601({ strict: true })
];
