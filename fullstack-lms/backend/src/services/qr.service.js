import { pool } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import * as loanService from './loan.service.js';
import * as qrModel from '../models/qr.model.js';

const BOOK_PREFIX = 'SW:BOOK:';
const MEMBER_PREFIX = 'SW:MEMBER:';

export function buildBookPayload(barcode) {
  return `${BOOK_PREFIX}${barcode}`;
}

export function buildMemberPayload(membershipNo) {
  return `${MEMBER_PREFIX}${membershipNo}`;
}

function parsePayload(payload) {
  const text = String(payload ?? '').trim();
  if (!text) throw badRequest('QR payload is required');
  if (text.startsWith(BOOK_PREFIX)) {
    const barcode = text.slice(BOOK_PREFIX.length).trim();
    if (!barcode) throw badRequest('QR payload is missing a book barcode');
    return { kind: 'book', value: barcode };
  }
  if (text.startsWith(MEMBER_PREFIX)) {
    const membershipNo = text.slice(MEMBER_PREFIX.length).trim();
    if (!membershipNo) throw badRequest('QR payload is missing a membership number');
    return { kind: 'member', value: membershipNo };
  }
  return { kind: 'raw', value: text };
}

function bookIdentity(copy) {
  return {
    type: 'book',
    id: Number(copy.id),
    reference: copy.barcode,
    copy: {
      id: Number(copy.id),
      book_id: Number(copy.book_id),
      barcode: copy.barcode,
      status: copy.status
    },
    book: {
      id: Number(copy.book_id),
      title: copy.title,
      author: copy.author,
      isbn: copy.isbn
    }
  };
}

function memberIdentity(member) {
  return {
    type: 'member',
    id: Number(member.id),
    reference: member.membership_no,
    member: {
      id: Number(member.id),
      user_id: Number(member.user_id),
      membership_no: member.membership_no,
      name: member.name
    }
  };
}

/** Resolve a QR payload without writing an audit row. */
export async function resolvePayload(payload, connection = pool) {
  const parsed = parsePayload(payload);

  if (parsed.kind === 'book') {
    const copy = await qrModel.findCopyByBarcode(parsed.value, connection);
    if (!copy) throw badRequest(`No copy found for barcode "${parsed.value}"`);
    return bookIdentity(copy);
  }
  if (parsed.kind === 'member') {
    const member = await qrModel.findMemberByMembershipNo(parsed.value, connection);
    if (!member) throw badRequest(`No member found for membership number "${parsed.value}"`);
    return memberIdentity(member);
  }

  // Raw values are accepted as either a copy barcode or a membership number.
  const copy = await qrModel.findCopyByBarcode(parsed.value, connection);
  if (copy) return bookIdentity(copy);
  const member = await qrModel.findMemberByMembershipNo(parsed.value, connection);
  if (member) return memberIdentity(member);
  throw badRequest(`Unrecognised QR payload "${parsed.value}"`);
}

async function recordScan(payload, identity, { userId, action, result }) {
  await qrModel.logScan(pool, {
    userId,
    payload,
    resolvedType: identity?.type || null,
    resolvedId: identity?.id || null,
    action,
    result
  });
}

/** Resolve and log invalid payloads before surfacing the validation error. */
export async function resolveAndLog(payload, { userId, action = 'verify' } = {}) {
  try {
    const identity = await resolvePayload(payload);
    await recordScan(payload, identity, { userId, action, result: 'success' });
    return identity;
  } catch (error) {
    await recordScan(payload, null, { userId, action, result: 'invalid' });
    throw error;
  }
}

export async function getCode(type, id, user) {
  if (type === 'book') {
    const copy = await qrModel.findCopyById(id);
    if (!copy) throw notFound('Copy not found');
    return {
      type: 'book',
      id: Number(copy.id),
      payload: buildBookPayload(copy.barcode),
      label: `${copy.title} — ${copy.barcode}`
    };
  }

  if (type === 'member') {
    const isStaff = ['admin', 'librarian'].includes(user?.role);
    if (!isStaff && (!user?.member_id || Number(user.member_id) !== Number(id))) {
      throw forbidden('You can only view your own member QR code');
    }
    const member = await qrModel.findMemberById(id);
    if (!member) throw notFound('Member not found');
    return {
      type: 'member',
      id: Number(member.id),
      payload: buildMemberPayload(member.membership_no),
      label: `${member.name} — ${member.membership_no}`
    };
  }

  throw badRequest('type must be book or member');
}

export async function issueByQr({ memberPayload, bookPayload, notes = null, dueAt = null, userId, ip = null }) {
  const memberIdentity = await resolveAndLog(memberPayload, { userId, action: 'issue' });
  const bookIdentity = await resolveAndLog(bookPayload, { userId, action: 'issue' });
  if (memberIdentity.type !== 'member') throw badRequest('member_payload must identify a member');
  if (bookIdentity.type !== 'book') throw badRequest('book_payload must identify a book copy');

  try {
    const loan = await loanService.issueLoan({
      memberId: memberIdentity.id,
      bookId: bookIdentity.book.id,
      issuedBy: userId,
      ip,
      notes,
      dueAt: dueAt || null
    });
    await recordScan(memberPayload, memberIdentity, { userId, action: 'issue', result: 'success' });
    await recordScan(bookPayload, bookIdentity, { userId, action: 'issue', result: 'success' });
    return loan;
  } catch (error) {
    await recordScan(memberPayload, memberIdentity, { userId, action: 'issue', result: 'failed' });
    await recordScan(bookPayload, bookIdentity, { userId, action: 'issue', result: 'failed' });
    throw error;
  }
}

const CONDITION_MAP = { new: 'good', good: 'good', worn: 'good', damaged: 'damaged', lost: 'lost' };

export async function returnByQr({ memberPayload, bookPayload, condition = 'good', notes = null, userId, ip = null }) {
  const memberIdentity = await resolveAndLog(memberPayload, { userId, action: 'return' });
  const bookIdentity = await resolveAndLog(bookPayload, { userId, action: 'return' });
  if (memberIdentity.type !== 'member') throw badRequest('member_payload must identify a member');
  if (bookIdentity.type !== 'book') throw badRequest('book_payload must identify a book copy');

  const memberId = memberIdentity.id;
  const bookId = bookIdentity.book.id;
  let loan = await qrModel.findActiveLoan(memberId, bookId, bookIdentity.id);
  if (!loan) loan = await qrModel.findActiveLoan(memberId, bookId);
  if (!loan) throw notFound('No active loan found for this member and book');

  const mappedCondition = CONDITION_MAP[condition] || 'good';
  try {
    const result = await loanService.returnLoan({
      loanId: loan.id,
      condition: mappedCondition,
      notes,
      userId,
      ip
    });
    await recordScan(memberPayload, memberIdentity, { userId, action: 'return', result: 'success' });
    await recordScan(bookPayload, bookIdentity, { userId, action: 'return', result: 'success' });
    return result;
  } catch (error) {
    await recordScan(memberPayload, memberIdentity, { userId, action: 'return', result: 'failed' });
    await recordScan(bookPayload, bookIdentity, { userId, action: 'return', result: 'failed' });
    throw error;
  }
}
