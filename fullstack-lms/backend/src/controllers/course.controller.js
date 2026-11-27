import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as courseService from '../services/course.service.js';

export const listPrograms = asyncHandler(async (req, res) => {
  sendSuccess(res, await courseService.listPrograms());
});

export const createProgram = asyncHandler(async (req, res) => {
  const program = await courseService.createProgram({
    code: req.body.code,
    name: req.body.name,
    degreeType: req.body.degree_type,
    department: req.body.department,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, program, 201);
});

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await courseService.list(
    {
      program_id: req.query.program_id,
      semester: req.query.semester,
      status: req.query.status,
      q: req.query.q
    },
    { limit, offset }
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const detail = asyncHandler(async (req, res) => {
  sendSuccess(res, await courseService.detail(req.params.id, req.user.id));
});

export const create = asyncHandler(async (req, res) => {
  const course = await courseService.createCourse({
    programId: req.body.program_id,
    code: req.body.code,
    title: req.body.title,
    description: req.body.description,
    semester: req.body.semester,
    credits: req.body.credits,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, course, 201);
});

export const enroll = asyncHandler(async (req, res) => {
  sendSuccess(res, await courseService.enroll({ courseId: req.params.id, user: req.user, ip: req.ip }), 201);
});

export const myBooks = asyncHandler(async (req, res) => {
  const result = await courseService.myBooks(req.user.id);
  sendSuccess(res, result.rows, 200, { summary: result.summary });
});

export const createReadingList = asyncHandler(async (req, res) => {
  const list = await courseService.createReadingList({
    courseId: req.params.id,
    listId: req.body.list_id,
    title: req.body.title,
    description: req.body.description,
    bookIds: req.body.book_ids,
    semester: req.body.semester,
    chapter: req.body.chapter,
    listKind: req.body.list_kind,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, list, 201);
});

export const courseProgress = asyncHandler(async (req, res) => {
  const result = await courseService.progressForCourse({ courseId: req.params.id, userId: req.user.id });
  sendSuccess(res, result.rows, 200, { summary: result.summary });
});

export const updateProgress = asyncHandler(async (req, res) => {
  const progress = await courseService.updateProgress({
    bookId: req.params.bookId,
    listId: req.body.list_id,
    status: req.body.status,
    note: req.body.progress_note,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, progress);
});
