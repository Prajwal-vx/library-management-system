import { body, query } from 'express-validator';

const FORMATS = ['html', 'epub', 'pdf_tagged', 'large_print', 'braille', 'audio', 'docx'];
const SUPPORT_STATUSES = ['available', 'in_progress', 'not_supported'];
const READING_MODES = ['standard', 'dyslexia_friendly', 'sepia'];
const CONTRAST_MODES = ['normal', 'high'];

export const preferencesRules = [
  body('font_scale').optional({ nullable: true }).isNumeric().withMessage('font_scale must be numeric'),
  body('contrast').optional({ nullable: true }).isIn(CONTRAST_MODES).withMessage('Invalid contrast mode'),
  body('reading_mode').optional({ nullable: true }).isIn(READING_MODES).withMessage('Invalid reading mode'),
  body('tts_enabled').optional({ nullable: true }).isBoolean().withMessage('tts_enabled must be a boolean'),
  body('tts_rate').optional({ nullable: true }).isFloat({ min: 0, max: 5 }).withMessage('tts_rate must be numeric'),
  body('keyboard_shortcuts').optional({ nullable: true }).isBoolean().withMessage('keyboard_shortcuts must be a boolean')
];

export const formatQueryRules = [
  query('book_id').optional().isInt({ min: 1 }).toInt(),
  query('include_unavailable').optional().isBoolean().toBoolean()
];

export const formatRules = [
  body('title').trim().notEmpty().withMessage('title is required').isLength({ max: 200 }),
  body('format').isIn(FORMATS).withMessage('Invalid accessible format'),
  body('book_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('support_status').optional({ nullable: true }).isIn(SUPPORT_STATUSES).withMessage('Invalid support_status'),
  body('language').optional({ nullable: true }).trim().isLength({ max: 40 }),
  body('source_url').optional({ nullable: true }).trim().isLength({ max: 500 }),
  body('legal_basis').optional({ nullable: true }).trim().isLength({ max: 190 }),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 500 }),
  body('metadata').optional({ nullable: true }).custom((value) => {
    if (value === null || typeof value === 'object' || typeof value === 'string') return true;
    return false;
  }).withMessage('metadata must be an object or JSON string')
];
