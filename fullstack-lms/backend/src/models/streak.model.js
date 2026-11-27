import { pool } from '../db/pool.js';

const STREAK_SELECT = `s.member_id, s.current_weeks, s.longest_weeks, s.total_active_weeks,
  s.last_active_week, s.updated_at`;

export function findStreak(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${STREAK_SELECT} FROM reading_streaks s WHERE s.member_id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertStreak(connection, data) {
  await connection.execute(
    `INSERT INTO reading_streaks
       (member_id, current_weeks, longest_weeks, total_active_weeks, last_active_week)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       current_weeks = VALUES(current_weeks),
       longest_weeks = VALUES(longest_weeks),
       total_active_weeks = VALUES(total_active_weeks),
       last_active_week = VALUES(last_active_week)`,
    [data.memberId, data.currentWeeks, data.longestWeeks, data.totalActiveWeeks, data.lastActiveWeek]
  );
}

export function listBadges(connection = pool) {
  return connection.execute(
    `SELECT id, badge_key, label, description, icon, criteria_json, sort_order, is_active
       FROM badges WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
  ).then(([rows]) => rows);
}

export function earnedBadgeIds(memberId, connection = pool) {
  return connection.execute(
    'SELECT badge_id FROM member_badges WHERE member_id = ?',
    [memberId]
  ).then(([rows]) => new Set(rows.map((row) => Number(row.badge_id))));
}

export async function awardBadge(connection, memberId, badgeId) {
  const [result] = await connection.execute(
    'INSERT IGNORE INTO member_badges (member_id, badge_id) VALUES (?, ?)',
    [memberId, badgeId]
  );
  return result.affectedRows > 0;
}

export function activeMembers(connection = pool) {
  return connection.execute(
    `SELECT m.id AS member_id, m.user_id, m.membership_no, u.name
       FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.status = 'active' AND u.status = 'active'
      ORDER BY m.id ASC`
  ).then(([rows]) => rows);
}

/**
 * One row per loan, with the book category needed for the genre badge.
 * Week keys are derived in the service so the same logic drives recalculation
 * and the preview endpoint.
 */
export function streakActivity(connection = pool) {
  return connection.execute(
    `SELECT l.member_id, l.book_id, l.issued_at, l.returned_at, l.due_at, l.status,
            b.category_id
       FROM loans l
       LEFT JOIN books b ON b.id = l.book_id
      ORDER BY l.member_id ASC, l.issued_at ASC, l.id ASC`
  ).then(([rows]) => rows);
}

export function leaderboardRows(connection = pool) {
  return connection.execute(
    `SELECT m.id AS member_id, u.name, m.membership_no, s.current_weeks, s.longest_weeks,
            s.total_active_weeks,
            (SELECT COUNT(*) FROM member_badges mb WHERE mb.member_id = m.id) AS badge_count
       FROM reading_streaks s
       JOIN members m ON m.id = s.member_id AND m.status = 'active'
       JOIN users u ON u.id = m.user_id AND u.status = 'active'
      ORDER BY s.current_weeks DESC, s.total_active_weeks DESC, u.name ASC, m.id ASC`
  ).then(([rows]) => rows);
}

export function activeWeeksByMonth(monthStart, monthEnd, connection = pool) {
  return connection.execute(
    `SELECT member_id,
            COUNT(DISTINCT DATE(DATE_SUB(issued_at, INTERVAL WEEKDAY(issued_at) DAY))) AS active_weeks
       FROM loans
      WHERE issued_at >= ? AND issued_at < ?
      GROUP BY member_id`,
    [monthStart, monthEnd]
  ).then(([rows]) => new Map(rows.map((row) => [Number(row.member_id), Number(row.active_weeks || 0)])));
}
