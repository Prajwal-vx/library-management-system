import { query } from '../db/pool.js';
import { toDbDateTime } from '../utils/dates.js';

function periodClause(filters, column) {
  const clauses = [];
  const params = [];
  if (filters.from) {
    clauses.push(`${column} >= ?`);
    params.push(toDbDateTime(filters.from));
  }
  if (filters.to) {
    clauses.push(`${column} <= ?`);
    params.push(toDbDateTime(filters.to));
  }
  return { sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '', params };
}

export function overdueBooks(limit = 100) {
  return query(
    `SELECT l.id AS loan_id, l.due_at, l.returned_at, l.status,
            DATEDIFF(NOW(), l.due_at) AS days_overdue,
            m.membership_no, u.name AS member_name, u.email AS member_email,
            b.id AS book_id, b.title, b.author, b.isbn, bc.barcode
       FROM loans l
       JOIN members m ON m.id = l.member_id
       JOIN users u ON u.id = m.user_id
       JOIN books b ON b.id = l.book_id
       JOIN book_copies bc ON bc.id = l.copy_id
      WHERE l.status = 'active' AND l.due_at < NOW()
      ORDER BY l.due_at ASC LIMIT ?`,
    [limit]
  );
}

export function mostBorrowed(filters = {}, limit = 20) {
  const { sql, params } = periodClause(filters, 'l.issued_at');
  return query(
    `SELECT b.id AS book_id, b.title, b.author, b.isbn, c.name AS category,
            COUNT(*) AS loan_count, COUNT(DISTINCT l.member_id) AS unique_members
       FROM loans l
       JOIN books b ON b.id = l.book_id
       LEFT JOIN categories c ON c.id = b.category_id
      WHERE 1 = 1 ${sql}
      GROUP BY b.id, b.title, b.author, b.isbn, c.name
      ORDER BY loan_count DESC, b.title ASC LIMIT ?`,
    [...params, limit]
  );
}

export function fineCollection(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.from) {
    clauses.push('f.issued_at >= ?');
    params.push(toDbDateTime(filters.from));
  }
  if (filters.to) {
    clauses.push('f.issued_at <= ?');
    params.push(toDbDateTime(filters.to));
  }
  if (filters.status) {
    clauses.push('f.status = ?');
    params.push(filters.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT f.id, f.reason, f.amount, f.days_late, f.status, f.issued_at, f.paid_at,
            f.payment_reference, u.name AS member_name, u.email AS member_email,
            m.membership_no, b.title AS book_title, b.isbn AS book_isbn
       FROM fines f
       JOIN members m ON m.id = f.member_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN loans l ON l.id = f.loan_id
       LEFT JOIN books b ON b.id = l.book_id
       ${where}
      ORDER BY f.issued_at DESC, f.id DESC`,
    params
  );
}

export async function fineSummary(filters = {}) {
  const { sql, params } = periodClause(filters, 'issued_at');
  const rows = await query(
    `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
       FROM fines
      WHERE 1 = 1 ${sql}
      GROUP BY status`,
    params
  );
  const summary = { unpaid: { count: 0, total: 0 }, paid: { count: 0, total: 0 }, waived: { count: 0, total: 0 } };
  rows.forEach((row) => {
    summary[row.status] = { count: Number(row.count), total: Number(row.total) };
  });
  return summary;
}
