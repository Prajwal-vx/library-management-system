import { body, param, query } from 'express-validator';

export const idParam = [
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()
];

export const auditRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 180 }),
  body('shelf_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 1000 })
];

export const scanRules = [
  body('scans').isArray({ min: 1, max: 500 }).withMessage('scans must be 1–500 entries'),
  body('scans.*.barcode').trim().notEmpty().withMessage('barcode is required').isLength({ max: 80 }),
  body('scans.*.shelf_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('scans.*.category_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('scans.*.rfid_tag').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('scans.*.raw_payload').optional({ nullable: true }).trim().isLength({ max: 500 }),
  body('scans.*.scanned_at').optional({ nullable: true }).isISO8601()
];

export const findingVerifyRules = [
  body('decision').isIn(['confirm', 'dismiss', 'resolve']).withMessage('Invalid verification decision'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 500 })
];

export const auditListRules = [
  query('status').optional().isIn(['draft', 'in_progress', 'analyzed', 'verified', 'closed']),
  query('shelf_id').optional().isInt({ min: 1 }).toInt(),
  query('q').optional().trim().isLength({ max: 190 }),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];

export const findingListRules = [
  query('status').optional().isIn(['open', 'confirmed', 'dismissed', 'resolved']),
  query('finding_type').optional().isIn(['missing', 'misplaced', 'duplicate', 'wrong_category', 'unrecognized']),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
