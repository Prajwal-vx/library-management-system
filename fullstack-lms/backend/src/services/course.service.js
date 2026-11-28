import { pool, withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { isAcademicRole } from '../middleware/roles.js';
import { summarizeReadingProgress } from '../utils/citations.js';
import * as courseModel from '../models/course.model.js';

export { summarizeReadingProgress };

export function listPrograms() {
  return courseModel.listPrograms();
}

export function createProgram({ code, name, degreeType, department, status, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const existing = await connection.execute('SELECT id FROM academic_programs WHERE code = ? LIMIT 1', [code]);
    if (existing[0].length) throw conflict('Program code already exists');
    const id = await courseModel.createProgram(connection, { code, name, degreeType, department, status });
    await logAudit({
      connection,
      userId,
      action: 'ACADEMIC_PROGRAM_CREATED',
      entityType: 'academic_program',
      entityId: id,
      details: { code, name, degreeType },
      ip
    });
    return courseModel.findProgramById(id, connection);
  });
}

export function list(filters = {}, pagination = { limit: 20, offset: 0 }) {
  return Promise.all([
    courseModel.listCourses(filters, pagination),
    courseModel.countCourses(filters)
  ]).then(([rows, total]) => ({ rows, total }));
}

export async function detail(id, userId, connection = pool) {
  const course = await courseModel.findCourse(id, connection);
  if (!course) throw notFound('Course not found');
  if (course.status !== 'active') throw notFound('Course is not active');
  const [readingLists, books] = await Promise.all([
    courseModel.listCourseLists(id, userId, connection),
    courseModel.booksForUser(userId, id, connection)
  ]);
  return { ...course, reading_lists: readingLists, summary: summarizeReadingProgress(books) };
}

export function createCourse({ programId, code, title, description, semester, credits, status, userId, ip = null }) {
  return withTransaction(async (connection) => {
    if (programId) {
      const program = await courseModel.findProgramById(programId, connection);
      if (!program) throw notFound('Academic program not found');
    }
    if (await courseModel.findCourseByCode(code, connection)) throw conflict('Course code already exists');
    const id = await courseModel.createCourse(connection, {
      programId,
      code,
      title,
      description,
      semester,
      credits,
      status,
      createdBy: userId
    });
    await logAudit({
      connection,
      userId,
      action: 'COURSE_CREATED',
      entityType: 'course',
      entityId: id,
      details: { code, title, semester, programId },
      ip
    });
    return detail(id, userId, connection);
  });
}

export function enroll({ courseId, user, ip = null }) {
  return withTransaction(async (connection) => {
    const course = await courseModel.findCourse(courseId, connection);
    if (!course || course.status !== 'active') throw notFound('Active course not found');

    const existing = await courseModel.findEnrollment(courseId, user.id, connection);
    if (existing?.status === 'active') throw conflict('You are already enrolled in this course');

    const role = isAcademicRole(user.role) ? 'faculty' : 'student';
    await courseModel.enroll(connection, {
      courseId,
      userId: user.id,
      memberId: user.member_id || null,
      role
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'COURSE_ENROLLED',
      entityType: 'course',
      entityId: courseId,
      details: { role, memberId: user.member_id || null },
      ip
    });
    return courseModel.findEnrollment(courseId, user.id, connection);
  });
}

export async function myBooks(userId) {
  const rows = await courseModel.booksForUser(userId);
  return { rows, summary: summarizeReadingProgress(rows) };
}

export async function progressForCourse({ courseId, userId }) {
  const enrollment = await courseModel.findEnrollment(courseId, userId);
  if (!enrollment || enrollment.status !== 'active') {
    throw forbidden('Enroll in this course to view its reading progress');
  }
  const rows = await courseModel.booksForUser(userId, courseId);
  return { rows, summary: summarizeReadingProgress(rows) };
}

export function createReadingList({ courseId, listId, title, description, bookIds, semester, chapter, listKind, user, ip = null }) {
  return withTransaction(async (connection) => {
    const course = await courseModel.findCourse(courseId, connection);
    if (!course || course.status !== 'active') throw notFound('Active course not found');

    let targetListId = listId;
    let resolvedTitle = title;

    if (listId) {
      const list = await courseModel.findListById(listId, connection);
      if (!list) throw notFound('Reading list not found');
      if (list.course_id && Number(list.course_id) !== Number(courseId)) {
        throw conflict('Reading list is already assigned to another course');
      }
      await connection.execute(
        `UPDATE reading_lists
            SET course_id = ?, program_id = COALESCE(?, program_id),
                semester = COALESCE(?, semester), chapter = COALESCE(?, chapter),
                list_kind = COALESCE(?, list_kind), list_type = 'course_pack'
          WHERE id = ?`,
        [courseId, course.program_id || null, semester || null, chapter || null, listKind || null, listId]
      );
      resolvedTitle = list.title;
    } else {
      if (!title || !Array.isArray(bookIds) || !bookIds.length) {
        throw badRequest('Provide a title and at least one book, or an existing list_id');
      }
      const uniqueBookIds = [...new Set(bookIds.map(Number))];
      for (const bookId of uniqueBookIds) {
        const book = await courseModel.findBookById(bookId, connection);
        if (!book || !book.is_active) throw notFound(`Active book ${bookId} not found`);
      }
      targetListId = await courseModel.createCourseReadingList(connection, {
        title,
        description,
        createdBy: user.id,
        programId: course.program_id,
        courseId,
        semester: semester || course.semester,
        chapter,
        listKind
      });
      for (const [index, bookId] of uniqueBookIds.entries()) {
        await courseModel.addReadingListItem(connection, targetListId, bookId, index + 1);
      }
    }

    await courseModel.assignList(connection, { courseId, listId: targetListId, assignedBy: user.id });
    await logAudit({
      connection,
      userId: user.id,
      action: 'COURSE_READING_LIST_ASSIGNED',
      entityType: 'course',
      entityId: courseId,
      details: { listId: targetListId, title: resolvedTitle, listKind, reused: Boolean(listId) },
      ip
    });
    const lists = await courseModel.listCourseLists(courseId, user.id, connection);
    return lists.find((row) => Number(row.id) === Number(targetListId)) || { id: targetListId, title: resolvedTitle };
  });
}

export function updateProgress({ bookId, listId, status, note, user, ip = null }) {
  if (!['not_started', 'in_progress', 'completed'].includes(status)) throw badRequest('Invalid progress status');
  return withTransaction(async (connection) => {
    const list = await courseModel.findListById(listId, connection);
    if (!list) throw notFound('Reading list not found');
    const courseId = await courseModel.courseIdForList(listId, connection);
    if (!courseId) throw badRequest('Reading list is not assigned to a course');
    const enrollment = await courseModel.findEnrollment(courseId, user.id, connection);
    if (!enrollment || enrollment.status !== 'active') {
      throw forbidden('Enroll in this course to track its reading list');
    }
    if (!await courseModel.bookOnList(listId, bookId, connection)) {
      throw badRequest('Book is not on this reading list');
    }

    await courseModel.upsertProgress(connection, {
      userId: user.id,
      memberId: user.member_id || null,
      listId,
      bookId,
      status,
      note
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'READING_PROGRESS_UPDATED',
      entityType: 'reading_progress',
      entityId: bookId,
      details: { listId, courseId, status },
      ip
    });
    return connection.execute(
      `SELECT rp.id, rp.list_id, rp.book_id, rp.status, rp.progress_note, rp.completed_at,
              b.title AS book_title, rl.title AS list_title
         FROM reading_progress rp
         JOIN books b ON b.id = rp.book_id
         JOIN reading_lists rl ON rl.id = rp.list_id
        WHERE rp.user_id = ? AND rp.list_id = ? AND rp.book_id = ? LIMIT 1`,
      [user.id, listId, bookId]
    ).then(([rows]) => rows[0] || null);
  });
}
