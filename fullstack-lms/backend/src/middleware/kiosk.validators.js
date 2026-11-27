import { body, param, query } from 'express-validator';

const optionalText = (field, max = 500) =>
  body(field).trim().isLength({ max }).withMessage(`${field} is too long`).optional({ nullable: true });

const optionalId = (field) =>
  body(field).isInt({ min: 1 }).withMessage(`${field} must be a positive integer`).toInt().optional({ nullable: true });

const sessionIdRule = body('session_id')
  .isInt({ min: 1 })
  .withMessage('session_id is required')
  .toInt();

const memberTargetRule = body('member_payload')
  .trim()
  .isLength({ max: 500 })
  .withMessage('member_payload is too long')
  .optional({ nullable: true });

const bookTargetRule = body('book_payload')
  .trim()
  .isLength({ max: 500 })
  .withMessage('book_payload is too long')
  .optional({ nullable: true })
  .custom((value, { req }) => {
    if (!value && !req.body.copy_id) {
      throw new Error('Provide book_payload or copy_id');
    }
    return true;
  });

export const sessionParam = [
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer').toInt()
];

export const sessionRules = [
  optionalId('terminal_id'),
  optionalText('terminal_code', 80),
  optionalText('notes', 500),
  body('terminal_code').custom((value, { req }) => {
    if (!value && !req.body.terminal_id) {
      throw new Error('Provide terminal_id or terminal_code');
    }
    return true;
  })
];

export const kioskIssueRules = [
  sessionIdRule,
  memberTargetRule,
  bookTargetRule,
  optionalId('member_id'),
  optionalId('copy_id'),
  optionalText('rfid_tag', 120),
  optionalText('notes', 500),
  body('due_at').optional({ nullable: true }).isISO8601().withMessage('due_at must be an ISO date').toDate()
];

export const kioskReturnRules = [
  sessionIdRule,
  memberTargetRule,
  bookTargetRule,
  optionalId('member_id'),
  optionalId('copy_id'),
  optionalText('rfid_tag', 120),
  optionalText('notes', 500),
  body('condition').optional({ nullable: true }).isIn(['good', 'damaged', 'lost']).withMessage('Invalid return condition')
];

export const kioskListRules = [
  query('status').optional().isIn(['success', 'failure']).withMessage('Invalid status'),
  query('transaction_type').optional().isIn(['issue', 'return']).withMessage('Invalid transaction type'),
  query('terminal_id').optional().isInt({ min: 1 }).toInt(),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
];
