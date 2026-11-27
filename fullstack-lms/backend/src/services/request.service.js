import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import * as requestModel from '../models/request.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

export async function createRequest({ memberId, title, author = null, isbn = null, reason = null, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const id = await requestModel.create(connection, { memberId, title, author, isbn, reason });
    await logAudit({
      connection,
      userId,
      action: 'BOOK_REQUEST_CREATED',
      entityType: 'book_request',
      entityId: id,
      details: { title, memberId },
      ip
    });
    return requestModel.findById(id, memberId, connection);
  });
}

export async function toggleVote({ requestId, memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const [locked] = await connection.execute(
      'SELECT id FROM book_requests WHERE id = ? FOR UPDATE',
      [requestId]
    );
    if (!locked.length) throw notFound('Book request not found');

    const existing = await requestModel.findVote(requestId, memberId, connection);
    let voted;
    if (existing) {
      await requestModel.deleteVote(connection, requestId, memberId);
      voted = false;
    } else {
      await requestModel.insertVote(connection, requestId, memberId);
      voted = true;
    }
    const voteCount = await requestModel.countVotes(requestId, connection);
    return { voted, vote_count: voteCount };
  });
}

export async function decideRequest({ id, status, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM book_requests WHERE id = ? FOR UPDATE', [id]);
    const request = await requestModel.findRawById(id, connection);
    if (!request) throw notFound('Book request not found');

    await requestModel.setStatus(connection, id, { status, notes, decidedBy: userId });
    await logAudit({
      connection,
      userId,
      action: 'BOOK_REQUEST_DECIDED',
      entityType: 'book_request',
      entityId: id,
      details: { status, notes, previousStatus: request.status },
      ip
    });
    return requestModel.findById(id, null, connection);
  });
}

export async function deleteRequest({ id, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM book_requests WHERE id = ? FOR UPDATE', [id]);
    const request = await requestModel.findRawById(id, connection);
    if (!request) throw notFound('Book request not found');

    if (!isStaff(user)) {
      if (!user?.member_id || Number(user.member_id) !== Number(request.member_id)) {
        throw forbidden('This request belongs to another member');
      }
      if (request.status !== 'pending') {
        throw conflict('Only pending requests can be removed by a member');
      }
    }

    await requestModel.remove(connection, id);
    return { id: Number(id) };
  });
}
