import { body, param, query } from 'express-validator';

const nameRule = (field = 'name', required = true) => {
  const chain = body(field).trim().isLength({ min: 2, max: 120 }).withMessage(`${field} must be 2–120 characters`);
  return required ? chain : chain.optional({ nullable: true });
};

const emailRule = (field = 'email', required = true) => {
  const chain = body(field).isEmail().withMessage('Enter a valid email address').normalizeEmail();
  return required ? chain : chain.optional({ nullable: true });
};

const strongPasswordRule = (field = 'password', required = true) => {
  const chain = body(field)
    .isString()
    .withMessage('Password must be a string')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be 8–128 characters')
    .matches(/[a-z]/)
    .withMessage('Password must include a lowercase letter')
    .matches(/[A-Z]/)
    .withMessage('Password must include an uppercase letter')
    .matches(/\d/)
    .withMessage('Password must include a number');
  return required ? chain : chain.optional({ nullable: true });
};

const optionalString = (field, max = 255) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

export const idParam = [param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()];
export const copyIdParam = [param('copyId').isInt({ min: 1 }).withMessage('copyId must be a positive integer').toInt()];

export const listQuery = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1–100').toInt(),
  query('q').optional().trim().isLength({ max: 190 }).withMessage('search text is too long')
];

export const registerRules = [
  nameRule(),
  emailRule(),
  strongPasswordRule(),
  optionalString('student_id', 50),
  optionalString('phone', 30)
];

export const loginRules = [
  body('identifier').trim().notEmpty().withMessage('Enter your student ID or email').isLength({ max: 190 }),
  body('password').isString().withMessage('Enter your password').isLength({ min: 1, max: 128 })
];

export const forgotPasswordRules = [emailRule()];

export const resetPasswordRules = [
  body('token').isString().trim().notEmpty().withMessage('Reset token is required'),
  strongPasswordRule('new_password')
];

export const userCreateRules = [
  nameRule(),
  emailRule(),
  strongPasswordRule(),
  body('role').isIn(['admin', 'librarian', 'faculty', 'member']).withMessage('Invalid role'),
  optionalString('student_id', 50),
  optionalString('phone', 30)
];

export const userUpdateRules = [
  nameRule('name', false),
  emailRule('email', false),
  body('role').optional({ nullable: true }).isIn(['admin', 'librarian', 'faculty', 'member']).withMessage('Invalid role'),
  body('status').optional({ nullable: true }).isIn(['active', 'deactivated']).withMessage('Invalid status'),
  optionalString('student_id', 50),
  optionalString('phone', 30)
];

export const lookupRules = [
  body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 160 }),
  optionalString('code', 30)
];

const coverImageRule = body('cover_image_url')
  .optional({ nullable: true })
  .custom((value) => {
    if (typeof value !== 'string') return false;
    if (value === '') return true;
    return /^(https?:\/\/|\/)/i.test(value);
  })
  .withMessage('cover_image_url must be an http(s) URL or a root-relative path');

export const bookCreateRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 255 }),
  body('author').trim().notEmpty().withMessage('author is required').isLength({ max: 190 }),
  body('isbn')
    .trim()
    .matches(/^[0-9Xx-]{10,17}$/)
    .withMessage('Enter a valid ISBN-10 or ISBN-13'),
  optionalId('category_id'),
  optionalId('publisher_id'),
  optionalId('shelf_id'),
  optionalString('shelf_location', 100),
  optionalString('shelf_row', 20),
  optionalString('shelf_level', 20),
  optionalString('tags', 500),
  optionalString('description', 5000),
  optionalString('reading_level', 40),
  optionalString('language', 40),
  body('pages').optional({ nullable: true }).isInt({ min: 1, max: 20000 }).withMessage('pages must be positive').toInt(),
  body('price').optional({ nullable: true }).isDecimal({ decimal_digits: '0,2' }).withMessage('price must be money'),
  coverImageRule,
  body('total_copies').isInt({ min: 1, max: 10000 }).withMessage('total_copies must be 1–10000').toInt(),
  body('copies').optional().isArray({ max: 10000 }).withMessage('copies must be an array'),
  body('copies.*').isString().trim().notEmpty().isLength({ max: 80 }).withMessage('Invalid barcode')
];

export const bookUpdateRules = [
  body('title').optional({ nullable: true }).trim().notEmpty().isLength({ max: 255 }),
  body('author').optional({ nullable: true }).trim().notEmpty().isLength({ max: 190 }),
  body('isbn')
    .optional({ nullable: true })
    .trim()
    .matches(/^[0-9Xx-]{10,17}$/)
    .withMessage('Enter a valid ISBN-10 or ISBN-13'),
  optionalId('category_id'),
  optionalId('publisher_id'),
  optionalId('shelf_id'),
  optionalString('shelf_location', 100),
  optionalString('shelf_row', 20),
  optionalString('shelf_level', 20),
  optionalString('tags', 500),
  optionalString('description', 5000),
  optionalString('reading_level', 40),
  optionalString('language', 40),
  body('pages').optional({ nullable: true }).isInt({ min: 1, max: 20000 }).toInt(),
  body('price').optional({ nullable: true }).isDecimal({ decimal_digits: '0,2' }).withMessage('price must be money'),
  coverImageRule,
  body('total_copies').optional({ nullable: true }).isInt({ min: 1, max: 10000 }).toInt(),
  body('is_active').optional({ nullable: true }).isBoolean().withMessage('is_active must be a boolean').toBoolean()
];

export const copyCreateRules = [
  body('barcodes').isArray({ min: 1, max: 1000 }).withMessage('barcodes must be a non-empty array'),
  body('barcodes.*').isString().trim().notEmpty().isLength({ max: 80 }).withMessage('Invalid barcode')
];

export const copyUpdateRules = [
  optionalString('barcode', 80),
  body('status')
    .optional({ nullable: true })
    .isIn(['available', 'issued', 'reserved', 'lost', 'damaged'])
    .withMessage('Invalid copy status')
];

export const memberCreateRules = [
  nameRule(),
  emailRule(),
  strongPasswordRule(),
  optionalString('student_id', 50),
  optionalString('phone', 30),
  optionalId('max_loans_override')
];

export const memberUpdateRules = [
  nameRule('name', false),
  emailRule('email', false),
  optionalString('student_id', 50),
  optionalString('phone', 30),
  body('status').optional({ nullable: true }).isIn(['active', 'deactivated']).withMessage('Invalid status'),
  optionalId('max_loans_override')
];

export const loanIssueRules = [
  body('member_id').isInt({ min: 1 }).withMessage('member_id is required').toInt(),
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  optionalId('copy_id'),
  body('due_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('due_at must be an ISO date').toDate(),
  body('issue_condition')
    .optional({ nullable: true })
    .isIn(['new', 'good', 'worn', 'damaged'])
    .withMessage('Invalid issue condition'),
  optionalString('notes', 500)
];

export const loanReturnRules = [
  body('return_condition')
    .optional({ nullable: true })
    .isIn(['good', 'damaged', 'lost'])
    .withMessage('Invalid return condition'),
  body('return_condition_grade')
    .optional({ nullable: true })
    .isIn(['new', 'good', 'worn', 'damaged'])
    .withMessage('Invalid return condition grade'),
  optionalString('notes', 500)
];

export const renewalRules = [optionalString('notes', 500)];

export const reservationRules = [
  body('book_id').isInt({ min: 1 }).withMessage('book_id is required').toInt(),
  body('member_id').optional({ nullable: true }).isInt({ min: 1 }).withMessage('member_id must be positive').toInt()
];

export const finePaymentRules = [
  optionalString('payment_reference', 120),
  optionalString('notes', 500)
];

export const reportQueryRules = [
  query('from').optional().isISO8601({ strict: true }).withMessage('from must be an ISO date').toDate(),
  query('to').optional().isISO8601({ strict: true }).withMessage('to must be an ISO date').toDate(),
  query('status').optional().isIn(['unpaid', 'paid', 'waived']).withMessage('Invalid fine status'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1–100').toInt()
];

export const bookListRules = [
  ...listQuery,
  query('author').optional().trim().isLength({ max: 190 }),
  query('isbn').optional().trim().isLength({ max: 32 }),
  query('category').optional().trim().isLength({ max: 120 }),
  query('available').optional().isIn(['true', 'false', '1', '0']).withMessage('available must be a boolean')
];
