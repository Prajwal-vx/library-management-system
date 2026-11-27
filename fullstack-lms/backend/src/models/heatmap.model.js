import { pool } from '../db/pool.js';
import { toDbDateTime } from '../utils/dates.js';

function loanWindow(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.from) {
    clauses.push('l.issued_at >= ?');
    params.push(toDbDateTime(filters.from));
  } else {
    clauses.push('l.issued_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)');
  }
  if (filters.to) {
    clauses.push('l.issued_at <= ?');
    params.push(toDbDateTime(filters.to));
  }
  return { sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '', params };
}

export function categoryDemand(filters = {}, connection = pool) {
  const { sql, params } = loanWindow(filters);
  return connection.execute(
    `SELECT c.id AS category_id, c.name AS label,
            COUNT(DISTINCT l.id) AS loans_30d,
            COUNT(DISTINCT CASE WHEN r.status IN ('pending', 'ready') THEN r.id END) AS reservations_active,
            COUNT(DISTINCT w.id) AS wishlists
       FROM categories c
       LEFT JOIN books b ON b.category_id = c.id
       LEFT JOIN loans l ON l.book_id = b.id ${sql}
       LEFT JOIN reservations r ON r.book_id = b.id AND r.status IN ('pending', 'ready')
       LEFT JOIN wishlists w ON w.book_id = b.id
      GROUP BY c.id, c.name
      ORDER BY c.name ASC`,
    params
  ).then(([rows]) => rows);
}

export function bookDemand(filters = {}, connection = pool) {
  const { sql, params } = loanWindow(filters);
  return connection.execute(
    `SELECT b.id AS book_id, b.title AS label, b.author, b.category_id, c.name AS category,
            (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id ${sql}) AS loans_30d,
            (SELECT COUNT(*) FROM reservations r
              WHERE r.book_id = b.id AND r.status IN ('pending', 'ready')) AS reservations_active,
            (SELECT COUNT(*) FROM wishlists w WHERE w.book_id = b.id) AS wishlists
       FROM books b
       LEFT JOIN categories c ON c.id = b.category_id
      WHERE b.is_active = 1
      ORDER BY b.title ASC`,
    params
  ).then(([rows]) => rows);
}

export async function deleteSnapshot(connection, snapshot) {
  await connection.execute(
    `DELETE FROM heatmap_snapshots
      WHERE snapshot_key = ? AND category_id <=> ? AND book_id <=> ?`,
    [snapshot.snapshotKey, snapshot.categoryId || null, snapshot.bookId || null]
  );
}

export async function insertSnapshot(connection, snapshot) {
  const [result] = await connection.execute(
    `INSERT INTO heatmap_snapshots
       (snapshot_key, category_id, book_id, loans_30d, reservations_active, wishlists,
        demand_score, suggested_extra_copies)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      snapshot.snapshotKey,
      snapshot.categoryId || null,
      snapshot.bookId || null,
      snapshot.loans_30d,
      snapshot.active_reservations,
      snapshot.wishlists,
      snapshot.demand_score,
      snapshot.suggested_extra_copies
    ]
  );
  return result.insertId;
}
