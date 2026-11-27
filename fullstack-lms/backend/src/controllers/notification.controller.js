import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as notificationService from '../services/notification.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total, unreadCount } = await notificationService.listMine(req.user.id, { limit, offset });
  sendSuccess(res, rows, 200, {
    pagination: buildPagination(page, limit, total),
    unread_count: unreadCount
  });
});

export const markRead = asyncHandler(async (req, res) => {
  const notification = await notificationService.markRead({ id: req.params.id, userId: req.user.id });
  sendSuccess(res, notification);
});

export const readAll = asyncHandler(async (req, res) => {
  const updated = await notificationService.markAllRead(req.user.id);
  sendSuccess(res, { marked_read: updated }, 200, { message: 'All notifications marked as read' });
});
