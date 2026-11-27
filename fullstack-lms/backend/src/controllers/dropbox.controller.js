import { query, withTransaction } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { conflict, notFound } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';
import * as fineModel from '../models/fine.model.js';
import * as loanModel from '../models/loan.model.js';
import * as loanService from '../services/loan.service.js';

const DROPBOX_SELECT = `l.id, l.member_id, l.book_id, l.copy_id, l.status, l.issued_at, l.due_at,
  l.dropbox_status, l.dropbox_at, l.dropbox_notes,
  m.membership_no, u.name AS member_name, u.email AS member_email,
  b.title AS book_title, b.author AS book_author, b.isbn AS book_isbn, bc.barcode`;

const DROPBOX_JOINS = `FROM loans l
  JOIN members m ON m.id = l.member_id
  JOIN users u ON u.id = m.user_id
  JOIN books b ON b.id = l.book_id
  JOIN book_copies bc ON bc.id = l.copy_id`;

export const list = asyncHandler(async (req, res) => {
  const loans = await query(
    `SELECT ${DROPBOX_SELECT} ${DROPBOX_JOINS}
      WHERE l.status = 'active' AND l.dropbox_status = 'dropped'
      ORDER BY l.dropbox_at ASC, l.id ASC`
  );
  sendSuccess(res, loans);
});

export const dropOff = asyncHandler(async (req, res) => {
  const loanId = req.params.id;
  const loan = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const current = await loanModel.findById(loanId, connection);
    if (!current) throw notFound('Loan not found');
    loanService.assertCanAccessLoan(req.user, current);
    if (current.status !== 'active') throw conflict('Only active loans can be dropped off');
    if (current.dropbox_status === 'dropped') throw conflict('This loan is already in the dropbox');

    await connection.execute(
      `UPDATE loans
          SET dropbox_status = 'dropped', dropbox_at = NOW(), dropbox_notes = ?
        WHERE id = ?`,
      [req.body.notes || null, loanId]
    );
    await fineModel.removeUnpaidLateFine(connection, loanId);
    await logAudit({
      connection,
      userId: req.user.id,
      action: 'LOAN_DROPBOX',
      entityType: 'loan',
      entityId: loanId,
      details: { notes: req.body.notes || null },
      ip: req.ip
    });
    return loanModel.findById(loanId, connection);
  });
  sendSuccess(res, loan);
});

export const verifyDrop = asyncHandler(async (req, res) => {
  const loanId = req.params.id;
  const current = await loanModel.findById(loanId);
  if (!current) throw notFound('Loan not found');
  if (current.dropbox_status !== 'dropped') throw conflict('This loan has not been dropped off');

  const result = await loanService.returnLoan({
    loanId,
    condition: req.body.return_condition || 'good',
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip,
    returnedAt: current.dropbox_at
  });

  const loan = await withTransaction(async (connection) => {
    await connection.execute(`UPDATE loans SET dropbox_status = 'verified' WHERE id = ?`, [loanId]);
    await logAudit({
      connection,
      userId: req.user.id,
      action: 'LOAN_DROPBOX_VERIFIED',
      entityType: 'loan',
      entityId: loanId,
      details: { condition: req.body.return_condition || 'good' },
      ip: req.ip
    });
    return loanModel.findById(loanId, connection);
  });
  sendSuccess(res, { ...result, loan });
});

export const cancelDrop = asyncHandler(async (req, res) => {
  const loanId = req.params.id;
  const loan = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const current = await loanModel.findById(loanId, connection);
    if (!current) throw notFound('Loan not found');
    loanService.assertCanAccessLoan(req.user, current);
    if (current.dropbox_status !== 'dropped') throw conflict('This loan is not in the dropbox');

    await connection.execute(
      `UPDATE loans SET dropbox_status = 'cancelled', dropbox_at = NULL WHERE id = ?`,
      [loanId]
    );
    await logAudit({
      connection,
      userId: req.user.id,
      action: 'LOAN_DROPBOX_CANCELLED',
      entityType: 'loan',
      entityId: loanId,
      ip: req.ip
    });
    return loanModel.findById(loanId, connection);
  });
  sendSuccess(res, loan);
});
