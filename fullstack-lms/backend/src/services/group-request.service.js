import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { issueLoan } from './loan.service.js';
import { notifyUsers } from './notification.service.js';
import * as groupModel from '../models/group.model.js';
import * as memberModel from '../models/member.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

export async function listRequests(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const [rows, total] = await Promise.all([
    groupModel.listAllRequests(filters, pagination),
    groupModel.countRequests(filters)
  ]);
  return { rows, total };
}

async function lockPendingRequest(connection, id) {
  await connection.execute('SELECT id FROM group_borrow_requests WHERE id = ? FOR UPDATE', [id]);
  const request = await groupModel.findRequest(id, connection);
  if (!request) throw notFound('Group request not found');
  if (request.status !== 'pending') throw conflict('Only pending requests can be decided');
  return request;
}

async function pickBorrower(connection, groupId) {
  const members = await groupModel.listMembers(groupId, connection);
  const ordered = [
    ...members.filter((member) => member.role === 'leader'),
    ...members.filter((member) => member.role !== 'leader')
  ];
  for (const member of ordered) {
    const profile = await memberModel.findByUserId(member.user_id, connection);
    if (profile && profile.status === 'active' && profile.user_status === 'active') {
      return profile;
    }
  }
  throw badRequest('No eligible borrower is in this group');
}

export async function approveRequest({ id, notes, userId, ip = null }) {
  const prepared = await withTransaction(async (connection) => {
    const request = await lockPendingRequest(connection, id);
    const group = await groupModel.findById(request.group_id, connection);
    if (!group || group.status !== 'active') throw conflict('This group is not active');
    const borrower = await pickBorrower(connection, request.group_id);
    return { request, borrower };
  });

  const loan = await issueLoan({
    memberId: prepared.borrower.id,
    bookId: prepared.request.book_id,
    copyId: null,
    dueAt: prepared.request.due_at,
    notes: notes || `Group borrow request #${id}`,
    issuedBy: userId,
    ip
  });

  return withTransaction(async (connection) => {
    const [locked] = await connection.execute(
      'SELECT id, status FROM group_borrow_requests WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!locked.length) throw notFound('Group request not found');
    if (locked[0].status !== 'pending') throw conflict('This request has already been decided');

    await groupModel.updateRequest(connection, id, {
      status: 'fulfilled',
      borrower_member_id: prepared.borrower.id,
      loan_id: loan.id,
      notes: notes || null,
      decided_by_user_id: userId,
      decided_at: toDbDateTime(new Date())
    });
    await connection.execute('UPDATE loans SET group_request_id = ? WHERE id = ?', [id, loan.id]);

    const userIds = await groupModel.memberUserIds(prepared.request.group_id, connection);
    await notifyUsers(connection, userIds, {
      title: 'Group borrow request approved',
      body: `The request for "${prepared.request.book_title}" was approved and issued on your group's card.`,
      type: 'group_request',
      relatedEntityType: 'group_request',
      relatedEntityId: id
    });
    await logAudit({
      connection,
      userId,
      action: 'GROUP_REQUEST_APPROVED',
      entityType: 'group_request',
      entityId: id,
      details: {
        groupId: prepared.request.group_id,
        bookId: prepared.request.book_id,
        borrowerMemberId: prepared.borrower.id,
        loanId: loan.id
      },
      ip
    });
    return { request: await groupModel.findRequest(id, connection), loan };
  });
}

export async function declineRequest({ id, notes, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const request = await lockPendingRequest(connection, id);
    await groupModel.updateRequest(connection, id, {
      status: 'declined',
      notes: notes || null,
      decided_by_user_id: userId,
      decided_at: toDbDateTime(new Date())
    });

    const userIds = await groupModel.memberUserIds(request.group_id, connection);
    await notifyUsers(connection, userIds, {
      title: 'Group borrow request declined',
      body: `The request for "${request.book_title}" was declined.${notes ? ` Reason: ${notes}` : ''}`,
      type: 'group_request',
      relatedEntityType: 'group_request',
      relatedEntityId: id
    });
    await logAudit({
      connection,
      userId,
      action: 'GROUP_REQUEST_DECLINED',
      entityType: 'group_request',
      entityId: id,
      details: { groupId: request.group_id, bookId: request.book_id },
      ip
    });
    return groupModel.findRequest(id, connection);
  });
}

export async function cancelRequest({ id, actor, ip = null }) {
  return withTransaction(async (connection) => {
    const request = await lockPendingRequest(connection, id);
    if (!isStaff(actor)) {
      let allowed = Number(request.requested_by_user_id) === Number(actor.id);
      if (!allowed) {
        const membership = await groupModel.findMember(request.group_id, actor.id, connection);
        allowed = Boolean(membership && membership.role === 'leader');
      }
      if (!allowed) throw forbidden('Only the requester or the group leader can cancel this request');
    }

    await groupModel.updateRequest(connection, id, { status: 'cancelled' });
    await logAudit({
      connection,
      userId: actor.id,
      action: 'GROUP_REQUEST_CANCELLED',
      entityType: 'group_request',
      entityId: id,
      ip
    });
    return groupModel.findRequest(id, connection);
  });
}
