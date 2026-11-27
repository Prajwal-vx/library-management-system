import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const requiredText = (field, max = 200) =>
  body(field).trim().notEmpty().withMessage(`${field} is required`).isLength({ max }).withMessage(`${field} is too long`);

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

const isDoi = (value) => !value || /^(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+|https?:\/\/(dx\.)?doi\.org\/)/i.test(value);
const isHttpUrl = (value) => !value || /^https?:\/\/[^\s]+$/i.test(value);

export const sourceIdParam = [
  param('sourceId').isInt({ min: 1 }).withMessage('sourceId must be a positive integer').toInt()
];

export const projectRules = [
  requiredText('title', 200),
  optionalText('description', 2000),
  body('status').optional({ nullable: true }).isIn(['active', 'archived']).withMessage('Invalid status')
];

export const sourceRules = [
  body('project_id').isInt({ min: 1 }).withMessage('project_id is required').toInt(),
  optionalId('book_id'),
  body('source_type').optional({ nullable: true }).isIn(['book', 'article', 'web', 'other']).withMessage('Invalid source type'),
  optionalText('title', 255),
  optionalText('authors', 500),
  body('publication_year')
    .optional({ nullable: true })
    .isInt({ min: 1500, max: 2100 })
    .withMessage('publication_year must be a year between 1500 and 2100')
    .toInt(),
  optionalText('publisher', 190),
  optionalText('journal', 255),
  optionalText('volume', 40),
  optionalText('issue', 40),
  optionalText('pages', 80),
  body('doi').optional({ nullable: true }).trim().custom(isDoi).withMessage('doi must look like a DOI'),
  body('url').optional({ nullable: true }).trim().custom(isHttpUrl).withMessage('url must be an http(s) URL'),
  body('accessed_at').optional({ nullable: true }).isISO8601({ strict: true }).withMessage('accessed_at must be a date'),
  optionalText('metadata_source', 255),
  body('project_id').custom((value, { req }) => {
    if (req.body.book_id) return true;
    return typeof req.body.title === 'string' && req.body.title.trim().length > 0;
  }).withMessage('Provide book_id from the catalogue, or a verified title for a user source')
];

export const verifyRules = [
  body('verified_fields')
    .isArray({ min: 1, max: 11 })
    .withMessage('verified_fields must be a non-empty array'),
  body('verified_fields.*')
    .isIn(['title', 'authors', 'publication_year', 'publisher', 'journal', 'volume', 'issue', 'pages', 'doi', 'url', 'accessed_at'])
    .withMessage('Unsupported verified field'),
  optionalText('metadata_source', 255)
];

export const noteRules = [
  body('project_id').isInt({ min: 1 }).withMessage('project_id is required').toInt(),
  optionalId('source_id'),
  optionalText('title', 200),
  requiredText('body', 5000)
];

export const bookmarkRules = [
  optionalId('source_id'),
  optionalId('book_id'),
  optionalText('title', 200),
  body('url').optional({ nullable: true }).trim().custom(isHttpUrl).withMessage('url must be an http(s) URL'),
  body('source_id').custom((value, { req }) => {
    const targets = [value, req.body.book_id, req.body.url].filter((item) => item !== undefined && item !== null && item !== '');
    if (targets.length !== 1) {
      throw new Error('Provide exactly one of source_id, book_id, or url');
    }
    return true;
  })
];

export const citationQueryRules = [
  query('style').optional().isIn(['apa', 'mla', 'ieee']).withMessage('style must be apa, mla, or ieee')
];

export const exportRules = [
  body('source_ids').isArray({ min: 1, max: 20 }).withMessage('source_ids must contain 1–20 sources'),
  body('source_ids.*').isInt({ min: 1 }).withMessage('Each source_id must be a positive integer').toInt(),
  body('style').isIn(['apa', 'mla', 'ieee']).withMessage('style must be apa, mla, or ieee')
];

export const sourceQueryRules = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('project_id').optional().isInt({ min: 1 }).toInt(),
  query('verified').optional().isIn(['true', 'false']).withMessage('verified must be true or false'),
  query('status').optional().isIn(['active', 'archived']).withMessage('Invalid status'),
  query('q').optional().trim().isLength({ max: 190 }),
  query('all').optional().isIn(['true', 'false']).withMessage('all must be true or false')
];
