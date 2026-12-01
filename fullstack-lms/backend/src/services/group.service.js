import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { isStaffRole } from '../middleware/roles.js';
import { redactGroupMember, redactGroupRequest } from '../utils/redact.js';
import { getSettings } from './settings.service.js';
import { defaultDueDateString } from './fine.service.js';
import { notifyUsers } from './notification.service.js';
import * as bookModel from '../models/book.model.js';
import * as groupModel from '../models/group.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

export async function listGroups(userId = null, viewer = null, model = groupModel) {
  const groups = await model.listGroups(userId);
  const full = isStaffRole(viewer?.role);
  return Promise.all(groups.map(async (group) => ({
    ...group,
    members: (await model.listMembers(group.id)).map(full ? (row) => row : redactGroupMember)
  })));
}

export async function getGroup(id, viewer = null, model = groupModel) {
  const group = await model.findById(id);
  if (!group) throw notFound('Group not found');
  const full = isStaffRole(viewer?.role);
  if (!full) {
    const membership = await model.findMember(id, viewer?.id);
    if (!membership) throw forbidden('You are not a member of this group');
  }
  const [members, requests] = await Promise.all([
    model.listMembers(id),
    model.listRequestsForGroup(id)
  ]);
  return {
    ...group,
    members: members.map(full ? (row) => row : redactGroupMember),
    request_count: requests.length,
    requests: requests.map(full ? (row) => row : redactGroupRequest)
  };
}

async function assertCanManageGroup(user, group, connection) {
  if (isStaff(user)) return;
  const membership = await groupModel.findMember(group.id, user.id, connection);
  if (!membership || membership.role !== 'leader') {
    throw forbidden('Only the group leader or a librarian can do that');
  }
}

async function findActiveGroup(id, connection) {
  const group = await groupModel.findById(id, connection);
  if (!group) throw notFound('Group not found');
  if (group.status !== 'active') throw conflict('This group has been dissolved');
  return group;
}

function resolveUser(identifier, rows) {
  if (!rows.length) throw notFound('No user matches that identifier');
  const exact = rows.find((row) =>
    row.email === identifier || row.student_id === identifier || row.name === identifier
  );
  const user = exact || (rows.length === 1 ? rows[0] : null);
  if (!user) throw conflict('Several users match that name; use an email or student ID instead');
  if (user.status !== 'active') throw conflict('That user is not active');
  return user;
}

export async function createGroup({ name, description, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await groupModel.create(connection, { name, description, createdBy: userId });
    await groupModel.addMember(connection, { groupId: id, userId, role: 'leader' });
    await logAudit({
      connection,
      userId,
      action: 'GROUP_CREATED',
      entityType: 'group',
      entityId: id,
      details: { name },
      ip
    });
    const group = await groupModel.findById(id, connection);
    return { ...group, members: await groupModel.listMembers(id, connection), request_count: 0 };
  });
}

export async function addMember({ groupId, identifier, actor, ip = null }) {
  return withTransaction(async (connection) => {
    const group = await findActiveGroup(groupId, connection);
    await assertCanManageGroup(actor, group, connection);

    const target = resolveUser(identifier, await groupModel.findUsersByIdentifier(identifier, connection));
    const existing = await groupModel.findMember(groupId, target.id, connection);
    if (existing) throw conflict('That user is already a member of this group');

    const membershipId = await groupModel.addMember(connection, { groupId, userId: target.id });
    await notifyUsers(connection, [target.id], {
      title: 'Added to a borrowing group',
      body: `You were added to "${group.name}" by ${actor.name}.`,
      type: 'group',
      relatedEntityType: 'group',
      relatedEntityId: groupId
    });
    await logAudit({
      connection,
      userId: actor.id,
      action: 'GROUP_MEMBER_ADDED',
      entityType: 'group',
      entityId: groupId,
      details: { userId: target.id },
      ip
    });
    const membership = await groupModel.findMember(groupId, target.id, connection);
    return {
      ...membership,
      id: membershipId,
      name: target.name,
      email: target.email,
      student_id: target.student_id
    };
  });
}

export async function removeMember({ groupId, userId, actor, ip = null }) {
  return withTransaction(async (connection) => {
    const group = await findActiveGroup(groupId, connection);
    await assertCanManageGroup(actor, group, connection);

    const membership = await groupModel.findMember(groupId, userId, connection);
    if (!membership) throw notFound('Group member not found');
    if (membership.role === 'leader' && !isStaff(actor)) {
      throw forbidden('The group leader cannot be removed');
    }

    await groupModel.removeMember(connection, groupId, userId);
    await notifyUsers(connection, [userId], {
      title: 'Removed from a borrowing group',
      body: `You were removed from "${group.name}".`,
      type: 'group',
      relatedEntityType: 'group',
      relatedEntityId: groupId
    });
    await logAudit({
      connection,
      userId: actor.id,
      action: 'GROUP_MEMBER_REMOVED',
      entityType: 'group',
      entityId: groupId,
      details: { userId },
      ip
    });
    return { group_id: groupId, user_id: userId, removed: true };
  });
}

export async function createRequest({ groupId, bookId, dueAt, actor, ip = null }) {
  return withTransaction(async (connection) => {
    const group = await findActiveGroup(groupId, connection);
    if (!isStaff(actor)) {
      const membership = await groupModel.findMember(groupId, actor.id, connection);
      if (!membership) throw forbidden('You are not a member of this group');
    }

    const book = await bookModel.findBookById(bookId, connection);
    if (!book) throw notFound('Book not found');
    if (!book.is_active) throw conflict('This book is retired and cannot be requested');

    const settings = await getSettings(connection);
    const due = dueAt ? toDbDateTime(dueAt) : defaultDueDateString(settings, new Date());
    const requestId = await groupModel.createRequest(connection, {
      groupId,
      bookId,
      requestedBy: actor.id,
      dueAt: due
    });

    const userIds = await groupModel.memberUserIds(groupId, connection);
    await notifyUsers(connection, userIds, {
      title: 'New group borrow request',
      body: `${actor.name} requested "${book.title}" for "${group.name}".`,
      type: 'group_request',
      relatedEntityType: 'group_request',
      relatedEntityId: requestId
    });
    await logAudit({
      connection,
      userId: actor.id,
      action: 'GROUP_REQUEST_CREATED',
      entityType: 'group_request',
      entityId: requestId,
      details: { groupId, bookId, dueAt: due },
      ip
    });
    return groupModel.findRequest(requestId, connection);
  });
}

export async function dissolveGroup({ id, actor, ip = null }) {
  return withTransaction(async (connection) => {
    const group = await findActiveGroup(id, connection);
    await assertCanManageGroup(actor, group, connection);

    const dissolved = await groupModel.dissolve(connection, id);
    if (!dissolved) throw conflict('This group has already been dissolved');
    await logAudit({
      connection,
      userId: actor.id,
      action: 'GROUP_DISSOLVED',
      entityType: 'group',
      entityId: id,
      details: { name: group.name },
      ip
    });
    return { ...group, status: 'dissolved' };
  });
}
