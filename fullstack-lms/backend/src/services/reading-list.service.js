import { pool, withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import * as bookModel from '../models/book.model.js';
import * as memberModel from '../models/member.model.js';
import * as reservationModel from '../models/reservation.model.js';
import * as readingListModel from '../models/reading-list.model.js';

function decorate(list, items) {
  return {
    ...list,
    item_count: Number(list.item_count || items.length),
    items
  };
}

export async function list(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const [rows, total] = await Promise.all([
    readingListModel.listReadingLists(filters, pagination),
    readingListModel.countReadingLists(filters)
  ]);
  const decorated = await Promise.all(
    rows.map(async (row) => decorate(row, await readingListModel.itemsForList(row.id)))
  );
  return { rows: decorated, total };
}

export async function detail(id, connection = pool) {
  const list = await readingListModel.findById(id, connection);
  if (!list) throw notFound('Reading list not found');
  return decorate(list, await readingListModel.itemsForList(id, connection));
}

export function createList({ title, description = null, listType = 'reading_list', status = 'active', userId, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await readingListModel.create(connection, { title, description, listType, status, createdBy: userId });
    await logAudit({
      connection,
      userId,
      action: 'READING_LIST_CREATED',
      entityType: 'reading_list',
      entityId: id,
      details: { title, listType, status },
      ip
    });
    return detail(id, connection);
  });
}

export function updateList({ id, title, description = null, listType = 'reading_list', status = 'active', userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reading_lists WHERE id = ? FOR UPDATE', [id]);
    const current = await readingListModel.findById(id, connection);
    if (!current) throw notFound('Reading list not found');

    await readingListModel.update(connection, id, { title, description, listType, status });
    await logAudit({
      connection,
      userId,
      action: 'READING_LIST_UPDATED',
      entityType: 'reading_list',
      entityId: id,
      details: { title, listType, status },
      ip
    });
    return detail(id, connection);
  });
}

export function addItem({ id, bookId, sortOrder = 0, isRequired = true, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reading_lists WHERE id = ? FOR UPDATE', [id]);
    const list = await readingListModel.findById(id, connection);
    if (!list) throw notFound('Reading list not found');

    const book = await bookModel.findBookById(bookId, connection);
    if (!book) throw notFound('Book not found');
    const existing = await readingListModel.findItemByBook(id, bookId, connection);
    if (existing) throw conflict('This book is already on the list');

    const itemId = await readingListModel.addItem(connection, id, { bookId, sortOrder, isRequired });
    await logAudit({
      connection,
      userId,
      action: 'READING_LIST_ITEM_ADDED',
      entityType: 'reading_list',
      entityId: id,
      details: { itemId, bookId },
      ip
    });
    return detail(id, connection);
  });
}

export function removeItem({ id, itemId, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reading_lists WHERE id = ? FOR UPDATE', [id]);
    const item = await readingListModel.findItemById(id, itemId, connection);
    if (!item) throw notFound('Reading list item not found');

    await readingListModel.removeItem(connection, item.id);
    await logAudit({
      connection,
      userId,
      action: 'READING_LIST_ITEM_REMOVED',
      entityType: 'reading_list',
      entityId: id,
      details: { itemId: item.id, bookId: item.book_id },
      ip
    });
    return detail(id, connection);
  });
}

export function reserveAll({ id, memberId, requestedBy, ip = null }) {
  if (!memberId) throw badRequest('Member profile required');
  return withTransaction(async (connection) => {
    const list = await readingListModel.findById(id, connection);
    if (!list) throw notFound('Reading list not found');

    const member = await memberModel.findById(memberId, connection);
    if (!member || member.status !== 'active' || member.user_status !== 'active') {
      throw badRequest('Member is not active');
    }

    const items = await readingListModel.itemsForList(id, connection);
    const created = [];
    const skipped = [];

    for (const item of items) {
      const [locked] = await connection.execute(
        'SELECT id, available_copies, is_active FROM books WHERE id = ? FOR UPDATE',
        [item.book_id]
      );
      const book = locked[0];
      if (!book || !book.is_active || Number(book.available_copies) > 0) {
        skipped.push({ book_id: item.book_id, reason: 'available_or_inactive' });
        continue;
      }

      const existing = await reservationModel.activeForMemberBook(memberId, item.book_id, connection);
      if (existing) {
        skipped.push({ book_id: item.book_id, reason: 'already_reserved', reservation_id: existing.id });
        continue;
      }

      const position = await reservationModel.nextPosition(item.book_id, connection);
      const reservationId = await reservationModel.create(connection, {
        bookId: item.book_id,
        memberId,
        position
      });
      created.push({ book_id: item.book_id, reservation_id: reservationId, position });
    }

    if (created.length) {
      await readingListModel.upsertListReservation(connection, id, memberId);
    }

    await logAudit({
      connection,
      userId: requestedBy,
      action: 'READING_LIST_RESERVE_ALL',
      entityType: 'reading_list',
      entityId: id,
      details: { memberId, created, skipped },
      ip
    });
    return { created, skipped };
  });
}
