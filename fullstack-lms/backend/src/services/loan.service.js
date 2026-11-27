import { withTransaction } from '../db/pool.js';
import { addDays, daysLate, toDate, toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { getSettings } from './settings.service.js';
import { settleLateFineOnReturn, defaultDueDateString } from './fine.service.js';
import { promoteNextReservation } from './reservation.service.js';
import * as trustService from './trust.service.js';
import * as conditionService from './condition.service.js';
import * as waiverService from './waiver.service.js';
import * as wishlistService from './wishlist.service.js';
import * as bookModel from '../models/book.model.js';
import * as fineModel from '../models/fine.model.js';
import * as loanModel from '../models/loan.model.js';
import * as memberModel from '../models/member.model.js';
import * as reservationModel from '../models/reservation.model.js';

async function issueLoanWithin(connection, { memberId, bookId, copyId = null, dueAt = null, notes = null, issuedBy, ip = null, allowReservedCopy = false, issueCondition = 'good' }) {
  const [lockedBook] = await connection.execute('SELECT id FROM books WHERE id = ? FOR UPDATE', [bookId]);
  if (!lockedBook.length) throw notFound('Book not found');

  const book = await bookModel.findBookById(bookId, connection);
  if (!book || !book.is_active) throw conflict('This book is retired and cannot be issued');
  if (Number(book.available_copies) <= 0) throw conflict('No copies of this book are available');

  const member = await memberModel.findById(memberId, connection);
  if (!member || member.status !== 'active' || member.user_status !== 'active') {
    throw badRequest('Member is not active');
  }

  const settings = await getSettings(connection);
  const trustLimit = trustService.limitForTier(member.trust_tier || 'new', settings);
  const maxLoans = Number(member.max_loans_override || trustLimit || settings.max_loans_per_member || 5);
  const activeCount = await loanModel.countActiveForMember(memberId, connection);
  if (activeCount >= maxLoans) {
    throw conflict(`Member has reached the limit of ${maxLoans} active loans`);
  }

  let copy;
  if (copyId) {
    copy = await bookModel.findCopyById(copyId, connection);
    if (!copy || Number(copy.book_id) !== Number(bookId)) {
      throw badRequest('That copy does not belong to this book');
    }
    const allowed = allowReservedCopy ? ['available', 'reserved'] : ['available'];
    if (!allowed.includes(copy.status)) {
      throw conflict(`Copy is ${copy.status} and cannot be issued`);
    }
  } else {
    copy = await bookModel.findAvailableCopy(bookId, connection, true);
    if (!copy) throw conflict('No copies of this book are available');
  }

  await bookModel.updateCopy(connection, copy.id, { status: 'issued' });
  const due = dueAt ? toDbDateTime(dueAt) : defaultDueDateString(settings, new Date());
  const loanId = await loanModel.insertLoan(connection, {
    member_id: memberId,
    book_id: bookId,
    copy_id: copy.id,
    due_at: due,
    issued_by_user_id: issuedBy,
    notes
  });
  await connection.execute('UPDATE loans SET issue_condition = ? WHERE id = ?', [issueCondition, loanId]);
  await conditionService.recordCondition(connection, {
    copyId: copy.id,
    loanId,
    memberId,
    stage: 'issue',
    grade: issueCondition,
    notes: null,
    userId: issuedBy
  });

  await logAudit({
    connection,
    userId: issuedBy,
    action: 'LOAN_ISSUED',
    entityType: 'loan',
    entityId: loanId,
    details: { bookId, memberId, copyId: copy.id, dueAt: due },
    ip
  });
  return loanModel.findById(loanId, connection);
}

export function issueLoan(args) {
  return withTransaction((connection) => issueLoanWithin(connection, args));
}

export async function returnLoan({ loanId, condition = 'good', returnConditionGrade = null, notes = null, userId, ip = null, returnedAt: returnedAtOverride = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const loan = await loanModel.findById(loanId, connection);
    if (!loan) throw notFound('Loan not found');
    if (loan.status !== 'active') throw conflict('This loan has already been closed');

    const returnedAt = returnedAtOverride ? toDate(returnedAtOverride) : new Date();
    const settings = await getSettings(connection);
    const lateFine = await settleLateFineOnReturn(connection, loan, returnedAt, settings);

    if (condition === 'lost') {
      await fineModel.createFine(connection, {
        member_id: loan.member_id,
        loan_id: loan.id,
        reason: 'loss',
        amount: Number(settings.loss_fine_amount || 0),
        notes: notes || 'Copy reported lost on return'
      });
      await loanModel.markLost(connection, loanId, notes);
      await bookModel.updateCopy(connection, loan.copy_id, { status: 'lost' });
    } else {
      if (condition === 'damaged') {
        await fineModel.createFine(connection, {
          member_id: loan.member_id,
          loan_id: loan.id,
          reason: 'damage',
          amount: Number(settings.damage_fine_amount || 0),
          notes: notes || 'Copy returned damaged'
        });
      }
      await loanModel.markReturned(connection, loanId, { returnedAt: toDbDateTime(returnedAt), condition, notes });
      await bookModel.updateCopy(connection, loan.copy_id, { status: 'available' });
    }

    const grade = returnConditionGrade
      || (condition === 'lost' ? 'damaged' : ['new', 'worn'].includes(condition) ? 'good' : condition);
    await connection.execute('UPDATE loans SET return_condition_grade = ? WHERE id = ?', [grade, loanId]);
    await conditionService.recordCondition(connection, {
      copyId: loan.copy_id,
      loanId,
      memberId: loan.member_id,
      stage: 'return',
      grade,
      notes,
      userId
    });

    const promoted = condition === 'lost'
      ? null
      : await promoteNextReservation(connection, loan.book_id, returnedAt);

    if (condition !== 'lost') {
      await wishlistService.createAvailabilityAlerts(connection, loan.book_id, loan.id);
    }

    const outcome = condition === 'lost'
      ? 'lost'
      : daysLate(loan.due_at, returnedAt) > 0 ? 'late' : 'on_time';
    const trust = await trustService.applyLoanOutcome(connection, {
      memberId: loan.member_id,
      outcome,
      loanId,
      notes: `Loan return outcome: ${outcome}`
    });

    let earlyCredit = null;
    if (outcome === 'on_time' && returnedAt < toDate(loan.due_at)) {
      earlyCredit = await waiverService.awardEarlyReturnCredit(connection, {
        ...loan,
        returned_at: toDbDateTime(returnedAt)
      });
    }

    await logAudit({
      connection,
      userId,
      action: 'LOAN_RETURNED',
      entityType: 'loan',
      entityId: loanId,
      details: {
        condition,
        lateFine,
        promotedReservationId: promoted?.id || null,
        trustDelta: trust?.delta ?? 0,
        trustTier: trust?.tier || null,
        conditionGrade: grade,
        earlyCreditAmount: earlyCredit?.amount || 0
      },
      ip
    });
    return { loan: await loanModel.findById(loanId, connection), lateFine, promotedReservation: promoted, trust, earlyCredit };
  });
}

export async function renewLoan({ loanId, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const loan = await loanModel.findById(loanId, connection);
    if (!loan) throw notFound('Loan not found');
    if (loan.status !== 'active') throw conflict('Only active loans can be renewed');

    const settings = await getSettings(connection);
    const maxRenewals = Number(settings.max_renewals || 0);
    if (Number(loan.renewals_count) >= maxRenewals) {
      throw conflict(`This loan has reached the maximum of ${maxRenewals} renewals`);
    }
    const waiting = await reservationModel.pendingForBook(loan.book_id, connection);
    if (waiting) throw conflict('A member has reserved this book; renewal is not available');

    const nextDue = addDays(loan.due_at, Number(settings.renewal_days || 7));
    await loanModel.renewLoan(connection, loanId, toDbDateTime(nextDue), notes);
    await logAudit({
      connection, userId, action: 'LOAN_RENEWED', entityType: 'loan', entityId: loanId,
      details: { dueAt: toDbDateTime(nextDue) }, ip
    });
    return loanModel.findById(loanId, connection);
  });
}

export async function fulfillReservation({ reservationId, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reservations WHERE id = ? FOR UPDATE', [reservationId]);
    const reservation = await reservationModel.findById(reservationId, connection);
    if (!reservation) throw notFound('Reservation not found');
    if (!['pending', 'ready'].includes(reservation.status)) {
      throw conflict('This reservation cannot be fulfilled');
    }

    let copyId = reservation.reserved_copy_id;
    if (!copyId) {
      const copy = await bookModel.findAvailableCopy(reservation.book_id, connection, true);
      if (!copy) throw conflict('No copy is available for this reservation');
      copyId = copy.id;
    }

    const loan = await issueLoanWithin(connection, {
      memberId: reservation.member_id,
      bookId: reservation.book_id,
      copyId,
      dueAt: null,
      notes: `Reserved copy fulfilled from reservation #${reservation.id}`,
      issuedBy: userId,
      ip,
      allowReservedCopy: true
    });

    await reservationModel.setStatus(connection, reservationId, 'fulfilled', {
      fulfilledLoanId: loan.id,
      reservedCopyId: null,
      notifiedAt: toDbDateTime(new Date())
    });
    await reservationModel.compactQueue(reservation.book_id, connection);
    return { loan, reservation: await reservationModel.findById(reservationId, connection) };
  });
}

export function assertCanAccessLoan(user, loan) {
  if (['admin', 'librarian'].includes(user.role)) return;
  if (!user.member_id || Number(user.member_id) !== Number(loan.member_id)) {
    throw notFound('Loan not found');
  }
}
