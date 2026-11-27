import { randomBytes } from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { conflict, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendMessage, sendSuccess } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import * as bookModel from '../models/book.model.js';

function generatedBarcodes(isbn, count, startAt = 1) {
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  const stem = isbn.replace(/[^0-9Xx]/g, '').slice(-8).toUpperCase() || 'BOOK';
  return Array.from({ length: count }, (_, index) => `BCK-${stem}-${suffix}-${String(startAt + index).padStart(3, '0')}`);
}

async function bookWithCopies(id, connection) {
  const book = await bookModel.findBookById(id, connection);
  if (!book) throw notFound('Book not found');
  return { ...book, copies: await bookModel.listCopies(id, connection) };
}

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = {
    q: req.query.q,
    author: req.query.author,
    isbn: req.query.isbn,
    category: req.query.category,
    available: req.query.available
  };
  const [books, total] = await Promise.all([
    bookModel.listBooks(filters, { limit, offset }),
    bookModel.countBooks(filters)
  ]);
  sendSuccess(res, books, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await bookWithCopies(req.params.id));
});

export const create = asyncHandler(async (req, res) => {
  const { title, author, isbn, total_copies, copies, ...rest } = req.body;
  const barcodes = copies?.length ? copies : generatedBarcodes(isbn, total_copies);

  const result = await withTransaction(async (connection) => {
    const id = await bookModel.createBook(connection, { title, author, isbn, total_copies, ...rest });
    await bookModel.insertCopies(connection, id, barcodes);
    await logAudit({
      connection, userId: req.user.id, action: 'BOOK_CREATED', entityType: 'book', entityId: id,
      details: { title, isbn, total_copies }, ip: req.ip
    });
    return bookWithCopies(id, connection);
  });

  sendSuccess(res, result, 201);
});

export const update = asyncHandler(async (req, res) => {
  const id = req.params.id;
  const result = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM books WHERE id = ? FOR UPDATE', [id]);
    const current = await bookModel.findBookById(id, connection);
    if (!current) throw notFound('Book not found');

    if (req.body.total_copies !== undefined) {
      const existingCopies = await bookModel.countCopies(id, connection);
      if (req.body.total_copies < existingCopies) {
        throw conflict('Remove copies first before lowering the total copies');
      }
      if (req.body.total_copies > existingCopies) {
        await bookModel.insertCopies(
          connection, id, generatedBarcodes(req.body.isbn || current.isbn, req.body.total_copies - existingCopies, existingCopies + 1)
        );
      }
    }

    await bookModel.updateBook(connection, id, req.body);
    await logAudit({
      connection, userId: req.user.id, action: 'BOOK_UPDATED', entityType: 'book', entityId: id,
      details: req.body, ip: req.ip
    });
    return bookWithCopies(id, connection);
  });

  sendSuccess(res, result);
});

export const remove = asyncHandler(async (req, res) => {
  const id = req.params.id;
  const book = await bookModel.findBookById(id);
  if (!book) throw notFound('Book not found');
  await bookModel.updateBook(pool, id, { is_active: 0 });
  await logAudit({
    userId: req.user.id, action: 'BOOK_RETIRED', entityType: 'book', entityId: id, ip: req.ip
  });
  sendMessage(res, 'Book retired. Its history is preserved.');
});

export const addCopies = asyncHandler(async (req, res) => {
  const id = req.params.id;
  const result = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM books WHERE id = ? FOR UPDATE', [id]);
    const book = await bookModel.findBookById(id, connection);
    if (!book) throw notFound('Book not found');
    await bookModel.insertCopies(connection, id, req.body.barcodes);
    await bookModel.updateBook(connection, id, { total_copies: Number(book.total_copies) + req.body.barcodes.length });
    await logAudit({
      connection, userId: req.user.id, action: 'COPIES_ADDED', entityType: 'book', entityId: id,
      details: { count: req.body.barcodes.length }, ip: req.ip
    });
    return bookWithCopies(id, connection);
  });
  sendSuccess(res, result, 201);
});

export const updateCopy = asyncHandler(async (req, res) => {
  const { id, copyId } = req.params;
  const copy = await bookModel.findCopyById(copyId);
  if (!copy || Number(copy.book_id) !== Number(id)) throw notFound('Copy not found for this book');
  await bookModel.updateCopy(pool, copyId, req.body);
  await logAudit({
    userId: req.user.id, action: 'COPY_UPDATED', entityType: 'book_copy', entityId: copyId,
    details: req.body, ip: req.ip
  });
  sendSuccess(res, await bookModel.findCopyById(copyId));
});

export const deleteCopy = asyncHandler(async (req, res) => {
  const { id, copyId } = req.params;
  const result = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM books WHERE id = ? FOR UPDATE', [id]);
    const book = await bookModel.findBookById(id, connection);
    if (!book) throw notFound('Book not found');
    const copy = await bookModel.findCopyById(copyId, connection);
    if (!copy || Number(copy.book_id) !== Number(id)) throw notFound('Copy not found for this book');
    if (copy.status !== 'available') throw conflict('Only available copies can be removed');
    if (Number(book.total_copies) <= 1) throw conflict('A book must keep at least one copy');

    await bookModel.deleteCopy(connection, copyId);
    await bookModel.updateBook(connection, id, { total_copies: Number(book.total_copies) - 1 });
    await logAudit({
      connection, userId: req.user.id, action: 'COPY_DELETED', entityType: 'book_copy',
      entityId: copyId, ip: req.ip
    });
    return bookWithCopies(id, connection);
  });
  sendSuccess(res, result);
});
