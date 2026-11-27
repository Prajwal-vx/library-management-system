import { withTransaction } from '../db/pool.js';
import { notFound } from '../utils/errors.js';
import * as notificationModel from '../models/notification.model.js';

export async function notifyUsers(connection, userIds, {
  title,
  body = null,
  type = 'general',
  relatedEntityType = null,
  relatedEntityId = null
} = {}) {
  const ids = [...new Set((userIds || [])
    .filter((id) => id !== null && id !== undefined)
    .map((id) => Number(id)))]
    .filter((id) => Number.isInteger(id) && id > 0);
  if (!ids.length) return 0;

  const data = {
    title,
    body,
    type,
    related_entity_type: relatedEntityType,
    related_entity_id: relatedEntityId
  };

  if (connection && typeof connection.execute === 'function') {
    return notificationModel.insertMany(connection, ids, data);
  }
  return withTransaction((tx) => notificationModel.insertMany(tx, ids, data));
}

export async function listMine(userId, pagination = { limit: 20, offset: 0 }) {
  const [rows, counts] = await Promise.all([
    notificationModel.listForUser(userId, pagination),
    notificationModel.countForUser(userId)
  ]);
  return { rows, total: counts.total, unreadCount: counts.unread };
}

export async function markRead({ id, userId }) {
  return withTransaction(async (connection) => {
    const updated = await notificationModel.markRead(connection, id, userId);
    if (!updated) throw notFound('Notification not found');
    return notificationModel.findById(id, connection);
  });
}

export async function markAllRead(userId) {
  return withTransaction((connection) => notificationModel.markAllRead(connection, userId));
}
