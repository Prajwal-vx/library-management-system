import { pool, query, queryOne } from '../db/pool.js';

const CHALLENGE_SELECT = `c.id, c.title, c.description, c.goal_books, c.duration_days,
  c.start_date, c.end_date, c.reward, c.status, c.created_by_user_id,
  u.name AS created_by_name,
  (SELECT COUNT(*) FROM challenge_enrollments ec WHERE ec.challenge_id = c.id) AS enrollment_count,
  me.id AS my_enrollment_id, me.member_id AS my_enrollment_member_id,
  me.enrolled_at AS my_enrollment_enrolled_at,
  me.progress_books AS my_enrollment_progress_books,
  me.last_recalculated_at AS my_enrollment_last_recalculated_at,
  me.completed_at AS my_enrollment_completed_at,
  me.certificate_issued_at AS my_enrollment_certificate_issued_at,
  me.status AS my_enrollment_status`;

const CHALLENGE_JOINS = `FROM reading_challenges c
  JOIN users u ON u.id = c.created_by_user_id
  LEFT JOIN challenge_enrollments me ON me.challenge_id = c.id AND me.member_id = ?`;

function decorateChallenge(row) {
  if (!row) return null;
  const myEnrollment = row.my_enrollment_id
    ? {
        id: row.my_enrollment_id,
        challenge_id: row.id,
        member_id: row.my_enrollment_member_id,
        enrolled_at: row.my_enrollment_enrolled_at,
        progress_books: row.my_enrollment_progress_books,
        last_recalculated_at: row.my_enrollment_last_recalculated_at,
        completed_at: row.my_enrollment_completed_at,
        certificate_issued_at: row.my_enrollment_certificate_issued_at,
        status: row.my_enrollment_status
      }
    : null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    goal_books: row.goal_books,
    duration_days: row.duration_days,
    start_date: row.start_date,
    end_date: row.end_date,
    reward: row.reward,
    status: row.status,
    created_by_user_id: row.created_by_user_id,
    created_by_name: row.created_by_name,
    enrollment_count: Number(row.enrollment_count || 0),
    my_enrollment: myEnrollment
  };
}

function decorateEnrollment(row) {
  if (!row) return null;
  return {
    id: row.id,
    challenge_id: row.challenge_id,
    member_id: row.member_id,
    enrolled_at: row.enrolled_at,
    progress_books: row.progress_books,
    last_recalculated_at: row.last_recalculated_at,
    completed_at: row.completed_at,
    certificate_issued_at: row.certificate_issued_at,
    status: row.status,
    challenge: {
      id: row.challenge_id,
      title: row.challenge_title,
      description: row.challenge_description,
      goal_books: row.challenge_goal_books,
      duration_days: row.challenge_duration_days,
      start_date: row.challenge_start_date,
      end_date: row.challenge_end_date,
      reward: row.challenge_reward,
      status: row.challenge_status,
      created_by_user_id: row.challenge_created_by_user_id
    }
  };
}

function buildWhere(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(c.title LIKE ? OR c.description LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listChallenges(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  viewerMemberId = null
) {
  const { clause, params } = buildWhere(filters);
  const rows = await query(
    `SELECT ${CHALLENGE_SELECT} ${CHALLENGE_JOINS} ${clause}
      ORDER BY c.start_date DESC, c.id DESC LIMIT ? OFFSET ?`,
    [viewerMemberId || 0, ...params, pagination.limit, pagination.offset]
  );
  return rows.map(decorateChallenge);
}

export async function countChallenges(filters = {}) {
  const { clause, params } = buildWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${CHALLENGE_JOINS} ${clause}`, [
    null,
    ...params
  ]);
  return Number(row?.total || 0);
}

export function findById(id, viewerMemberId = null, connection = pool) {
  return connection.execute(
    `SELECT ${CHALLENGE_SELECT} ${CHALLENGE_JOINS} WHERE c.id = ? LIMIT 1`,
    [viewerMemberId || 0, id]
  ).then(([rows]) => decorateChallenge(rows[0] || null));
}

export function myEnrollments(memberId, connection = pool) {
  return connection.execute(
    `SELECT e.id, e.challenge_id, e.member_id, e.enrolled_at, e.progress_books,
            e.last_recalculated_at, e.completed_at, e.certificate_issued_at, e.status,
            c.title AS challenge_title, c.description AS challenge_description,
            c.goal_books AS challenge_goal_books, c.duration_days AS challenge_duration_days,
            c.start_date AS challenge_start_date, c.end_date AS challenge_end_date,
            c.reward AS challenge_reward, c.status AS challenge_status,
            c.created_by_user_id AS challenge_created_by_user_id
       FROM challenge_enrollments e
       JOIN reading_challenges c ON c.id = e.challenge_id
      WHERE e.member_id = ?
      ORDER BY e.enrolled_at DESC, e.id DESC`,
    [memberId]
  ).then(([rows]) => rows.map(decorateEnrollment));
}

export function findEnrollment(challengeId, memberId, connection = pool) {
  return connection.execute(
    `SELECT id, challenge_id, member_id, enrolled_at, progress_books,
            last_recalculated_at, completed_at, certificate_issued_at, status
       FROM challenge_enrollments
      WHERE challenge_id = ? AND member_id = ? LIMIT 1`,
    [challengeId, memberId]
  ).then(([rows]) => rows[0] || null);
}

export function lockEnrollment(id, connection = pool) {
  return connection.execute(
    `SELECT id FROM challenge_enrollments WHERE id = ? FOR UPDATE`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO challenge_enrollments (challenge_id, member_id, progress_books, status)
     VALUES (?, ?, ?, 'enrolled')`,
    [data.challengeId, data.memberId, data.progressBooks || 0]
  );
  return result.insertId;
}

export async function createChallenge(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO reading_challenges
       (title, description, goal_books, duration_days, start_date, end_date, reward, status, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    [
      data.title,
      data.description || null,
      data.goalBooks,
      data.durationDays,
      data.startDate,
      data.endDate,
      data.reward || null,
      data.createdBy
    ]
  );
  return result.insertId;
}

export async function updateChallenge(connection, id, fields) {
  const entries = Object.entries(fields).filter(([, value]) => value !== undefined && value !== null);
  if (!entries.length) return false;
  const setSql = entries.map(([field]) => `${field} = ?`).join(', ');
  const [result] = await connection.execute(
    `UPDATE reading_challenges SET ${setSql} WHERE id = ?`,
    [...entries.map(([, value]) => value), id]
  );
  return result.affectedRows > 0;
}

export async function updateProgress(connection, id, { progressBooks, completed = false }) {
  const setSql = completed
    ? 'progress_books = ?, last_recalculated_at = NOW(), status = ?, completed_at = COALESCE(completed_at, NOW())'
    : 'progress_books = ?, last_recalculated_at = NOW()';
  const values = completed ? [progressBooks, 'completed', id] : [progressBooks, id];
  const [result] = await connection.execute(
    `UPDATE challenge_enrollments SET ${setSql} WHERE id = ?`,
    values
  );
  return result.affectedRows > 0;
}

export async function issueCertificate(connection, id) {
  const [result] = await connection.execute(
    `UPDATE challenge_enrollments
        SET certificate_issued_at = NOW()
      WHERE id = ? AND status = 'completed'`,
    [id]
  );
  return result.affectedRows > 0;
}

export function countReturnedBooks(memberId, startAt, endAt, connection = pool) {
  return connection.execute(
    `SELECT COUNT(DISTINCT l.id) AS total
       FROM loans l
      WHERE l.member_id = ? AND l.status = 'returned'
        AND l.returned_at >= ? AND l.returned_at <= ?`,
    [memberId, startAt, endAt]
  ).then(([rows]) => Number(rows[0]?.total || 0));
}

export function memberDisplayName(memberId, connection = pool) {
  return connection.execute(
    `SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0]?.name || 'Member');
}

export function findRawChallenge(id, connection = pool) {
  return connection.execute(
    `SELECT * FROM reading_challenges WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}
