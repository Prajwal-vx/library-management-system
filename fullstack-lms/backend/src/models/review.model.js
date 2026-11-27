import { pool, query, queryOne } from '../db/pool.js';

const REVIEW_SELECT = `r.id, r.book_id, r.member_id, r.loan_id, r.rating, r.title, r.body,
  r.status, r.created_at, r.updated_at,
  u.name AS member_name, m.membership_no,
  b.title AS book_title, b.author AS book_author`;

const REVIEW_JOINS = `FROM book_reviews r
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id
  JOIN books b ON b.id = r.book_id`;

function buildWhere(filters = {}, staff = false) {
  const clauses = [];
  const params = [];
  if (!staff) clauses.push("r.status = 'published'");
  if (filters.status) {
    clauses.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.book_id) {
    clauses.push('r.book_id = ?');
    params.push(filters.book_id);
  }
  if (filters.member_id) {
    clauses.push('r.member_id = ?');
    params.push(filters.member_id);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listReviews(filters = {}, pagination = { limit: 20, offset: 0 }, staff = false) {
  const { clause, params } = buildWhere(filters, staff);
  return query(
    `SELECT ${REVIEW_SELECT} ${REVIEW_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countReviews(filters = {}, staff = false) {
  const { clause, params } = buildWhere(filters, staff);
  const row = await queryOne(`SELECT COUNT(*) AS total ${REVIEW_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${REVIEW_SELECT} ${REVIEW_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listForBook(bookId, staff = false) {
  return query(
    `SELECT ${REVIEW_SELECT} ${REVIEW_JOINS}
      WHERE r.book_id = ? ${staff ? '' : "AND r.status = 'published'"}
      ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
    [bookId]
  );
}

export function listMine(memberId) {
  return query(
    `SELECT ${REVIEW_SELECT} ${REVIEW_JOINS}
      WHERE r.member_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
    [memberId]
  );
}

export function latestReturnedLoan(memberId, bookId, connection = pool) {
  return connection.execute(
    `SELECT id, book_id, member_id, returned_at FROM loans
      WHERE member_id = ? AND book_id = ? AND status = 'returned' AND returned_at IS NOT NULL
      ORDER BY returned_at DESC, id DESC LIMIT 1`,
    [memberId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export function findReturnedLoan(loanId, memberId, bookId, connection = pool) {
  return connection.execute(
    `SELECT id, book_id, member_id, returned_at FROM loans
      WHERE id = ? AND member_id = ? AND book_id = ?
        AND status = 'returned' AND returned_at IS NOT NULL LIMIT 1`,
    [loanId, memberId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO book_reviews (book_id, member_id, loan_id, rating, title, body, status)
      VALUES (?, ?, ?, ?, ?, ?, 'published')`,
    [data.bookId, data.memberId, data.loanId || null, data.rating, data.title || null, data.body]
  );
  return result.insertId;
}

export async function update(connection, id, data) {
  const [result] = await connection.execute(
    `UPDATE book_reviews SET rating = ?, title = ?, body = ? WHERE id = ?`,
    [data.rating, data.title || null, data.body, id]
  );
  return result.affectedRows > 0;
}

export async function setStatus(connection, id, status) {
  const [result] = await connection.execute(
    'UPDATE book_reviews SET status = ? WHERE id = ?',
    [status, id]
  );
  return result.affectedRows > 0;
}

export async function remove(connection, id) {
  const [result] = await connection.execute('DELETE FROM book_reviews WHERE id = ?', [id]);
  return result.affectedRows > 0;
}

export async function popularBooks(limit = 10) {
  const rows = await query(
    `SELECT b.id AS book_id, b.title, b.author,
            ROUND(AVG(r.rating), 2) AS avg_rating,
            COUNT(*) AS review_count,
            CASE WHEN AVG(r.rating) >= 4.5 THEN 1 ELSE 0 END AS most_loved
       FROM book_reviews r
       JOIN books b ON b.id = r.book_id
      WHERE r.status = 'published'
      GROUP BY b.id, b.title, b.author
      ORDER BY avg_rating DESC, review_count DESC, b.title ASC
      LIMIT ?`,
    [limit]
  );
  return rows.map((row) => ({
    ...row,
    avg_rating: Number(row.avg_rating || 0),
    review_count: Number(row.review_count || 0),
    most_loved: Boolean(Number(row.most_loved))
  }));
}
