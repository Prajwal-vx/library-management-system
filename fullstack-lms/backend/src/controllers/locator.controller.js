import { asyncHandler } from '../utils/async-handler.js';
import { notFound } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as locatorModel from '../models/locator.model.js';

export const shelves = asyncHandler(async (req, res) => {
  sendSuccess(res, await locatorModel.listShelves());
});

export const search = asyncHandler(async (req, res) => {
  const books = await locatorModel.searchBooks({
    q: req.query.q,
    isbn: req.query.isbn,
    shelf_id: req.query.shelf_id
  });
  sendSuccess(res, books);
});

export const copyDetail = asyncHandler(async (req, res) => {
  const copy = await locatorModel.findCopyLocation(req.params.copyId);
  if (!copy) throw notFound('Copy not found');

  const borrower = copy.borrower_member_id
    ? {
        member_id: copy.borrower_member_id,
        membership_no: copy.borrower_membership_no,
        name: copy.borrower_name,
        student_id: copy.borrower_student_id,
        due_at: copy.borrower_due_at,
        loan_id: copy.loan_id
      }
    : null;

  sendSuccess(res, {
    id: copy.id,
    book_id: copy.book_id,
    book_title: copy.book_title,
    book_author: copy.book_author,
    title: copy.book_title,
    author: copy.book_author,
    isbn: copy.book_isbn,
    barcode: copy.barcode,
    status: copy.status,
    shelf_id: copy.shelf_id,
    shelf_location: copy.shelf_location,
    shelf_name: copy.shelf_name,
    shelf_code: copy.shelf_code,
    shelf_row: copy.shelf_row || copy.book_shelf_row,
    shelf_level: copy.shelf_level || copy.book_shelf_level,
    floor: copy.floor,
    zone: copy.zone,
    aisle: copy.aisle,
    map_row: copy.map_row,
    map_col: copy.map_col,
    condition_notes: copy.condition_notes,
    borrower,
    current_borrower: borrower
  });
});
