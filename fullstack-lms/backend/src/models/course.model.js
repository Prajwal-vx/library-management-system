import { pool, query, queryOne } from '../db/pool.js';

const COURSE_SELECT = `c.id, c.program_id, c.code, c.title, c.description, c.semester, c.credits, c.status,
  c.created_by_user_id, c.created_at, c.updated_at,
  ap.name AS program_name, ap.code AS program_code,
  (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status = 'active') AS enrollment_count,
  (SELECT COUNT(*) FROM course_reading_assignments cra
     WHERE cra.course_id = c.id AND cra.status = 'active') AS reading_list_count`;

const COURSE_FROM = `FROM courses c LEFT JOIN academic_programs ap ON ap.id = c.program_id`;

export function listPrograms(connection = pool) {
  return connection.execute(
    `SELECT id, code, name, degree_type, department, status
       FROM academic_programs
      ORDER BY name ASC, id ASC`
  ).then(([rows]) => rows);
}

export function createProgram(connection, data) {
  return connection.execute(
    `INSERT INTO academic_programs (code, name, degree_type, department, status)
     VALUES (?, ?, ?, ?, ?)`,
    [data.code, data.name, data.degreeType || 'bachelor', data.department || null, data.status || 'active']
  ).then(([result]) => result.insertId);
}

export function findProgramById(id, connection = pool) {
  return connection.execute('SELECT id, code, name, status FROM academic_programs WHERE id = ? LIMIT 1', [id])
    .then(([rows]) => rows[0] || null);
}

export async function listCourses(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.program_id) {
    where.push('c.program_id = ?');
    params.push(filters.program_id);
  }
  if (filters.semester) {
    where.push('c.semester = ?');
    params.push(filters.semester);
  }
  if (filters.status) {
    where.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(c.title LIKE ? OR c.code LIKE ?)');
    params.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${COURSE_SELECT} ${COURSE_FROM} ${clause}
      ORDER BY c.semester DESC, c.code ASC, c.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countCourses(filters = {}) {
  const where = [];
  const params = [];
  if (filters.program_id) {
    where.push('c.program_id = ?');
    params.push(filters.program_id);
  }
  if (filters.semester) {
    where.push('c.semester = ?');
    params.push(filters.semester);
  }
  if (filters.status) {
    where.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(c.title LIKE ? OR c.code LIKE ?)');
    params.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${COURSE_FROM} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findCourse(id, connection = pool) {
  return connection.execute(`SELECT ${COURSE_SELECT} ${COURSE_FROM} WHERE c.id = ? LIMIT 1`, [id])
    .then(([rows]) => rows[0] || null);
}

export function findCourseByCode(code, connection = pool) {
  return connection.execute('SELECT id, code FROM courses WHERE code = ? LIMIT 1', [code])
    .then(([rows]) => rows[0] || null);
}

export function createCourse(connection, data) {
  return connection.execute(
    `INSERT INTO courses (program_id, code, title, description, semester, credits, status, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.programId || null,
      data.code,
      data.title,
      data.description || null,
      data.semester,
      data.credits ?? 3,
      data.status || 'active',
      data.createdBy
    ]
  ).then(([result]) => result.insertId);
}

export function findEnrollment(courseId, userId, connection = pool) {
  return connection.execute(
    `SELECT id, course_id, user_id, member_id, enrollment_role, status, enrolled_at
       FROM course_enrollments WHERE course_id = ? AND user_id = ? LIMIT 1`,
    [courseId, userId]
  ).then(([rows]) => rows[0] || null);
}

export function enroll(connection, data) {
  return connection.execute(
    `INSERT INTO course_enrollments (course_id, user_id, member_id, enrollment_role, status)
     VALUES (?, ?, ?, ?, 'active')
     ON DUPLICATE KEY UPDATE status = 'active', member_id = VALUES(member_id)`,
    [data.courseId, data.userId, data.memberId || null, data.role || 'student']
  ).then(([result]) => result.insertId);
}

export function findAssignment(courseId, listId, connection = pool) {
  return connection.execute(
    'SELECT id, course_id, list_id, status FROM course_reading_assignments WHERE course_id = ? AND list_id = ? LIMIT 1',
    [courseId, listId]
  ).then(([rows]) => rows[0] || null);
}

export function assignList(connection, data) {
  return connection.execute(
    `INSERT INTO course_reading_assignments (course_id, list_id, assigned_by_user_id, status)
     VALUES (?, ?, ?, 'active')
     ON DUPLICATE KEY UPDATE status = 'active', assigned_by_user_id = VALUES(assigned_by_user_id)`,
    [data.courseId, data.listId, data.assignedBy]
  ).then(([result]) => result.insertId);
}

export function createCourseReadingList(connection, data) {
  return connection.execute(
    `INSERT INTO reading_lists
       (title, description, list_type, status, created_by_user_id, program_id, course_id, semester, chapter, list_kind)
     VALUES (?, ?, 'course_pack', ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title,
      data.description || null,
      data.status || 'active',
      data.createdBy,
      data.programId || null,
      data.courseId,
      data.semester || null,
      data.chapter || null,
      data.listKind || 'recommended'
    ]
  ).then(([result]) => result.insertId);
}

export function addReadingListItem(connection, listId, bookId, sortOrder) {
  return connection.execute(
    'INSERT INTO reading_list_items (list_id, book_id, sort_order, is_required) VALUES (?, ?, ?, ?)',
    [listId, bookId, sortOrder, 1]
  ).then(([result]) => result.insertId);
}

export function findBookById(id, connection = pool) {
  return connection.execute(
    'SELECT id, title, author, is_active, available_copies, total_copies FROM books WHERE id = ? LIMIT 1',
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findListForCourse(listId, courseId, connection = pool) {
  return connection.execute(
    `SELECT rl.id, rl.title, rl.course_id, rl.list_kind, rl.semester, rl.chapter,
            cra.course_id AS assigned_course_id, cra.status AS assignment_status
       FROM reading_lists rl
       LEFT JOIN course_reading_assignments cra ON cra.list_id = rl.id AND cra.course_id = ?
      WHERE rl.id = ? LIMIT 1`,
    [courseId, listId]
  ).then(([rows]) => rows[0] || null);
}

export function findListById(listId, connection = pool) {
  return connection.execute(
    `SELECT id, title, status, program_id, course_id, semester, chapter, list_kind
       FROM reading_lists WHERE id = ? LIMIT 1`,
    [listId]
  ).then(([rows]) => rows[0] || null);
}

export function courseIdForList(listId, connection = pool) {
  return connection.execute(
    `SELECT course_id FROM course_reading_assignments
      WHERE list_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1`,
    [listId]
  ).then(([rows]) => rows[0]?.course_id || null);
}

export function bookOnList(listId, bookId, connection = pool) {
  return connection.execute(
    'SELECT id, book_id FROM reading_list_items WHERE list_id = ? AND book_id = ? LIMIT 1',
    [listId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export function listCourseLists(courseId, userId, connection = pool) {
  return connection.execute(
    `SELECT rl.id, rl.title, rl.description, rl.list_kind, rl.semester, rl.chapter, rl.status,
            (SELECT COUNT(*) FROM reading_list_items i WHERE i.list_id = rl.id) AS item_count,
            (SELECT COUNT(*) FROM reading_progress rp
              WHERE rp.list_id = rl.id AND rp.user_id = ? AND rp.status = 'completed') AS completed_count
       FROM course_reading_assignments cra
       JOIN reading_lists rl ON rl.id = cra.list_id
      WHERE cra.course_id = ? AND cra.status = 'active' AND rl.status = 'active'
      ORDER BY rl.semester DESC, rl.list_kind ASC, rl.id DESC`,
    [userId, courseId]
  ).then(([rows]) => rows);
}

export function booksForUser(userId, courseId = null, connection = pool) {
  const params = [userId, userId];
  let courseClause = '';
  if (courseId) {
    courseClause = 'AND c.id = ?';
    params.push(courseId);
  }
  return connection.execute(
    `SELECT c.id AS course_id, c.code AS course_code, c.title AS course_title, c.semester,
            ap.name AS program_name,
            rl.id AS list_id, rl.title AS list_title, rl.list_kind, rl.semester AS list_semester,
            rl.chapter,
            b.id AS book_id, b.title AS book_title, b.author AS book_author,
            b.available_copies, b.total_copies, b.is_active,
            cat.name AS category,
            rp.status AS progress_status, rp.completed_at, rp.progress_note
       FROM course_enrollments ce
       JOIN courses c ON c.id = ce.course_id AND c.status = 'active'
       LEFT JOIN academic_programs ap ON ap.id = c.program_id
       JOIN course_reading_assignments cra ON cra.course_id = c.id AND cra.status = 'active'
       JOIN reading_lists rl ON rl.id = cra.list_id AND rl.status = 'active'
       JOIN reading_list_items rli ON rli.list_id = rl.id
       JOIN books b ON b.id = rli.book_id
       LEFT JOIN categories cat ON cat.id = b.category_id
       LEFT JOIN reading_progress rp ON rp.list_id = rl.id AND rp.book_id = b.id AND rp.user_id = ?
      WHERE ce.user_id = ? AND ce.status = 'active' ${courseClause}
      ORDER BY c.semester DESC, c.code ASC, rl.list_kind ASC, rl.chapter ASC, b.title ASC`,
    params
  ).then(([rows]) => rows.map((row) => ({
    ...row,
    available_copies: Number(row.available_copies || 0),
    total_copies: Number(row.total_copies || 0),
    is_available: Boolean(row.is_active) && Number(row.available_copies || 0) > 0,
    progress_status: row.progress_status || 'not_started'
  })));
}

export function upsertProgress(connection, data) {
  return connection.execute(
    `INSERT INTO reading_progress (user_id, member_id, list_id, book_id, status, progress_note, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       status = VALUES(status),
       progress_note = VALUES(progress_note),
       completed_at = VALUES(completed_at)`,
    [
      data.userId,
      data.memberId || null,
      data.listId,
      data.bookId,
      data.status,
      data.note || null,
      data.status === 'completed' ? new Date() : null
    ]
  ).then(([result]) => result.insertId);
}
