import { query, queryOne } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

async function staffDashboard() {
  const [books, loans, overdue, members, activity] = await Promise.all([
    queryOne(
      `SELECT COUNT(*) AS titles,
              COALESCE(SUM(total_copies), 0) AS total_copies,
              COALESCE(SUM(available_copies), 0) AS available_copies
         FROM books WHERE is_active = 1`
    ),
    queryOne(
      `SELECT COUNT(*) AS total FROM loans WHERE status = 'active' AND returned_at IS NULL`
    ),
    queryOne(
      `SELECT COUNT(*) AS total FROM loans
        WHERE status = 'active' AND returned_at IS NULL AND due_at < NOW()`
    ),
    queryOne(`SELECT COUNT(*) AS total FROM members WHERE status = 'active'`),
    query(
      `SELECT id, action, entity_type, entity_id, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT 10`
    )
  ]);

  return {
    totals: {
      bookTitles: Number(books?.titles || 0),
      totalCopies: Number(books?.total_copies || 0),
      availableCopies: Number(books?.available_copies || 0),
      issuedBooks: Number(loans?.total || 0),
      overdueBooks: Number(overdue?.total || 0),
      activeMembers: Number(members?.total || 0)
    },
    recentActivity: activity
  };
}

async function memberDashboard(memberId) {
  const [loans, overdue, fines, reservations, activity] = await Promise.all([
    queryOne(
      `SELECT COUNT(*) AS total FROM loans
        WHERE member_id = ? AND status = 'active' AND returned_at IS NULL`,
      [memberId]
    ),
    queryOne(
      `SELECT COUNT(*) AS total FROM loans
        WHERE member_id = ? AND status = 'active' AND returned_at IS NULL AND due_at < NOW()`,
      [memberId]
    ),
    queryOne(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
         FROM fines WHERE member_id = ? AND status = 'unpaid'`,
      [memberId]
    ),
    queryOne(
      `SELECT COUNT(*) AS total FROM reservations
        WHERE member_id = ? AND status IN ('pending', 'ready')`,
      [memberId]
    ),
    query(
      `SELECT l.id, l.issued_at, l.due_at, l.returned_at, l.status, b.title
         FROM loans l JOIN books b ON b.id = l.book_id
        WHERE l.member_id = ? ORDER BY l.issued_at DESC LIMIT 5`,
      [memberId]
    )
  ]);

  return {
    totals: {
      borrowedBooks: Number(loans?.total || 0),
      overdueBooks: Number(overdue?.total || 0),
      unpaidFines: Number(fines?.total || 0),
      unpaidFineCount: Number(fines?.count || 0),
      activeReservations: Number(reservations?.total || 0)
    },
    recentLoans: activity
  };
}

export const get = asyncHandler(async (req, res) => {
  const data = isStaff(req.user)
    ? await staffDashboard()
    : await memberDashboard(req.user.member_id);
  sendSuccess(res, { role: req.user.role, ...data });
});
