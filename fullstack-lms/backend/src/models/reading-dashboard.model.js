import { pool } from '../db/pool.js';

export function returnedLoansForYear(memberId, start, end, connection = pool) {
  return connection.execute(
    `SELECT l.id AS loan_id, l.book_id, l.returned_at, l.due_at,
            CASE WHEN l.returned_at <= l.due_at THEN 1 ELSE 0 END AS on_time,
            b.title, b.author, b.pages, b.category_id, c.name AS category, r.rating
       FROM loans l
       JOIN books b ON b.id = l.book_id
       LEFT JOIN categories c ON c.id = b.category_id
       LEFT JOIN book_reviews r ON r.book_id = l.book_id AND r.member_id = l.member_id
      WHERE l.member_id = ? AND l.status = 'returned'
        AND l.returned_at >= ? AND l.returned_at < ?
      ORDER BY l.returned_at ASC, l.id ASC`,
    [memberId, start, end]
  ).then(([rows]) => rows);
}

export async function recordExport(connection, memberId, year, format = 'pdf') {
  const [result] = await connection.execute(
    `INSERT INTO reading_report_exports (member_id, report_year, format)
      VALUES (?, ?, ?)`,
    [memberId, year, format]
  );
  return result.insertId;
}
