import { body, query } from 'express-validator';

const requiredText = (field, max = 180) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const optionalText = (field, max = 300) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

export const institutionRules = [
  requiredText('code', 40),
  requiredText('name', 180),
  body('type').optional({ nullable: true }).isIn(['school', 'college', 'university', 'public', 'other']).withMessage('Invalid institution type'),
  optionalText('country', 80),
  body('status').optional({ nullable: true }).isIn(['active', 'suspended']).withMessage('Invalid status')
];

export const branchRules = [
  body('institution_id').isInt({ min: 1 }).withMessage('institution_id is required').toInt(),
  requiredText('code', 40),
  requiredText('name', 180),
  optionalText('address', 300)
];

export const membershipRules = [
  body('institution_id').isInt({ min: 1 }).withMessage('institution_id is required').toInt(),
  requiredText('consortium_name', 180),
  body('membership_role').optional({ nullable: true }).isIn(['member', 'owner']).withMessage('Invalid membership role'),
  optionalId('contact_user_id'),
  body('joined_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('joined_at must be a date'),
  body('expires_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('expires_at must be a date'),
  body('status').optional({ nullable: true }).isIn(['active', 'suspended', 'expired']).withMessage('Invalid status')
];

export const policyRules = [
  body('institution_id').isInt({ min: 1 }).withMessage('institution_id is required').toInt(),
  optionalText('consortium_name', 180),
  optionalId('allowed_institution_id'),
  body('max_loan_days').isInt({ min: 1, max: 365 }).withMessage('max_loan_days must be 1–365').toInt(),
  body('max_items').isInt({ min: 1, max: 50 }).withMessage('max_items must be 1–50').toInt(),
  body('allows_transfers').optional({ nullable: true }).isBoolean().withMessage('allows_transfers must be a boolean').toBoolean(),
  body('requires_verification').optional({ nullable: true }).isBoolean().withMessage('requires_verification must be a boolean').toBoolean(),
  body('status').optional({ nullable: true }).isIn(['active', 'disabled']).withMessage('Invalid status'),
  body('institution_id').custom((value, { req }) => {
    if (!req.body.consortium_name && !req.body.allowed_institution_id) {
      throw new Error('Provide consortium_name or allowed_institution_id');
    }
    return true;
  })
];

export const institutionQueryRules = [
  query('institution_id').optional().isInt({ min: 1 }).withMessage('institution_id must be positive').toInt()
];

export const requestQueryRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status')
    .optional()
    .isIn(['pending', 'approved', 'rejected', 'in_transit', 'received', 'returned', 'cancelled'])
    .withMessage('Invalid request status'),
  query('requesting_institution_id').optional().isInt({ min: 1 }).toInt(),
  query('owning_institution_id').optional().isInt({ min: 1 }).toInt()
];

export const requestRules = [
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  body('owning_branch_id').isInt({ min: 1 }).withMessage('owning_branch_id is required').toInt(),
  optionalId('requesting_branch_id'),
  body('loan_period_days').isInt({ min: 1, max: 365 }).withMessage('loan_period_days must be 1–365').toInt()
];

export const decisionRules = [
  body('decision').isIn(['approved', 'rejected']).withMessage('decision must be approved or rejected'),
  optionalText('notes', 500)
];

export const transferRules = [
  optionalText('tracking_code', 120)
];
