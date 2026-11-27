import { body, param, query } from 'express-validator';

const requiredText = (field, max = 200) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

export const bookIdParam = [
  param('bookId').isInt({ min: 1 }).withMessage('bookId must be a positive integer').toInt()
];

export const programRules = [
  requiredText('code', 40),
  requiredText('name', 180),
  body('degree_type')
    .optional({ nullable: true })
    .isIn(['certificate', 'diploma', 'bachelor', 'master', 'doctorate', 'other'])
    .withMessage('Invalid degree type'),
  optionalText('department', 180),
  body('status').optional({ nullable: true }).isIn(['active', 'archived']).withMessage('Invalid status')
];

export const courseRules = [
  optionalId('program_id'),
  requiredText('code', 40),
  requiredText('title', 200),
  optionalText('description', 2000),
  requiredText('semester', 40),
  body('credits').optional({ nullable: true }).isInt({ min: 0, max: 30 }).withMessage('credits must be 0–30').toInt(),
  body('status').optional({ nullable: true }).isIn(['active', 'archived']).withMessage('Invalid status')
];

export const courseQueryRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1–100').toInt(),
  query('q').optional().trim().isLength({ max: 190 }).withMessage('search text is too long'),
  query('program_id').optional().isInt({ min: 1 }).withMessage('program_id must be positive').toInt(),
  query('semester').optional().trim().isLength({ max: 40 }),
  query('status').optional().isIn(['active', 'archived']).withMessage('Invalid status')
];

export const readingListRules = [
  optionalId('list_id'),
  optionalText('title', 180),
  optionalText('description', 1000),
  body('book_ids').optional().isArray({ min: 1, max: 50 }).withMessage('book_ids must contain 1–50 books'),
  body('book_ids.*').isInt({ min: 1 }).withMessage('Each book_id must be a positive integer').toInt(),
  body('semester').optional({ nullable: true }).trim().isLength({ max: 40 }),
  body('chapter').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('list_kind').optional({ nullable: true }).isIn(['required', 'recommended']).withMessage('Invalid list kind'),
  body('list_id').custom((value, { req }) => {
    const hasExisting = value !== undefined && value !== null && value !== '';
    const hasNew =
      typeof req.body.title === 'string' &&
      req.body.title.trim().length > 0 &&
      Array.isArray(req.body.book_ids) &&
      req.body.book_ids.length > 0;
    if (hasExisting === hasNew) {
      throw new Error('Provide either list_id for an existing list, or title and book_ids for a new one');
    }
    return true;
  })
];

export const progressRules = [
  body('list_id').isInt({ min: 1 }).withMessage('list_id is required').toInt(),
  body('status').isIn(['not_started', 'in_progress', 'completed']).withMessage('Invalid progress status'),
  optionalText('progress_note', 500)
];
