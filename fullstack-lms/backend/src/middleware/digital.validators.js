import { body, param, query } from 'express-validator';

export const idParam = [
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()
];

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const safeUrl = (field) =>
  body(field)
    .optional({ nullable: true })
    .custom((value) => {
      if (value === null || value === undefined || value === '') return true;
      return typeof value === 'string' && /^(https?:\/\/|\/)/i.test(value);
    })
    .withMessage(`${field} must be an http(s) URL or a root-relative path`);

export const resourceRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 255 }),
  body('resource_type').optional({ nullable: true }).isIn(['ebook', 'journal', 'research_paper', 'document']),
  optionalText('author', 190),
  optionalText('description', 5000),
  optionalText('language', 40),
  optionalText('identifier', 190),
  body('category_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  optionalText('publisher', 190),
  body('published_year').optional({ nullable: true }).isInt({ min: 1500, max: 2100 }).toInt(),
  safeUrl('cover_image_url'),
  optionalText('external_reference', 255),
  body('metadata').optional({ nullable: true }).isObject().withMessage('metadata must be an object'),
  body('status').optional({ nullable: true }).isIn(['active', 'archived'])
];

export const licenseRules = [
  body('license_type').optional({ nullable: true }).isIn(['subscription', 'perpetual', 'institutional']),
  body('starts_at').optional({ nullable: true }).isISO8601().withMessage('starts_at must be an ISO date'),
  body('expires_at').optional({ nullable: true }).isISO8601().withMessage('expires_at must be an ISO date'),
  body('allowed_tiers')
    .optional({ nullable: true })
    .custom((value) => Array.isArray(value) || typeof value === 'string')
    .withMessage('allowed_tiers must be an array or comma-separated string'),
  body('max_concurrent').optional({ nullable: true }).isInt({ min: 1, max: 100 }).toInt(),
  body('requires_viewer').optional({ nullable: true }).isBoolean().toBoolean(),
  body('is_active').optional({ nullable: true }).isBoolean().toBoolean(),
  safeUrl('terms_url'),
  optionalText('notes', 500)
];

export const grantRules = [
  body('member_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('user_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('target_role').optional({ nullable: true }).isIn(['none', 'all', 'admin', 'librarian', 'faculty', 'member']),
  body('expires_at').optional({ nullable: true }).isISO8601(),
  optionalText('notes', 500),
  body().custom((value) => {
    if (!value?.member_id && !value?.user_id && !value?.target_role) {
      throw new Error('Provide member_id, user_id, or target_role');
    }
    return true;
  })
];

export const viewerRules = [
  query('token').optional().trim().isLength({ max: 200 })
];

export const listRules = [
  query('q').optional().trim().isLength({ max: 190 }),
  query('resource_type').optional().isIn(['ebook', 'journal', 'research_paper', 'document']),
  query('status').optional().isIn(['active', 'archived']),
  query('category_id').optional().isInt({ min: 1 }).toInt(),
  query('expiring').optional().isIn(['true', '1']),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
