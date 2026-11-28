import { withTransaction, queryOne } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendMessage, sendSuccess } from '../utils/response.js';
import { hashPassword } from '../utils/password.js';
import { logAudit } from '../utils/audit.js';
import * as userModel from '../models/user.model.js';
import * as memberModel from '../models/member.model.js';
import { logStaffSensitiveRead } from '../utils/sensitive-access.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { q: req.query.q, status: req.query.status };
  const [members, total] = await Promise.all([
    memberModel.listMembers(filters, { limit, offset }),
    memberModel.countMembers(filters)
  ]);
  sendSuccess(res, members, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  const member = await memberModel.findById(req.params.id);
  if (!member) throw notFound('Member not found');
  sendSuccess(res, member);
});

export const create = asyncHandler(async (req, res) => {
  const { name, email, password, student_id, phone, max_loans_override } = req.body;
  if (await userModel.findByEmail(email)) throw badRequest('An account with that email already exists');
  if (student_id && (await queryOne('SELECT id FROM users WHERE student_id = ?', [student_id]))) {
    throw badRequest('That student ID is already registered');
  }

  const member = await withTransaction(async (connection) => {
    const userId = await userModel.createUser(connection, {
      name, email, password_hash: await hashPassword(password), student_id, phone,
      role: 'member', status: 'active'
    });
    const created = await memberModel.createMember(connection, { userId, maxLoansOverride: max_loans_override });
    await logAudit({
      connection, userId: req.user.id, action: 'MEMBER_CREATED', entityType: 'member',
      entityId: created.id, details: { name, email }, ip: req.ip
    });
    return created;
  });

  sendSuccess(res, member, 201);
});

export const update = asyncHandler(async (req, res) => {
  const id = req.params.id;
  const result = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM members WHERE id = ? FOR UPDATE', [id]);
    const member = await memberModel.findById(id, connection);
    if (!member) throw notFound('Member not found');

    await userModel.updateUser(connection, member.user_id, req.body);
    await memberModel.updateMember(connection, id, req.body);
    await logAudit({
      connection, userId: req.user.id, action: 'MEMBER_UPDATED', entityType: 'member',
      entityId: id, details: req.body, ip: req.ip
    });
    return memberModel.findById(id, connection);
  });
  sendSuccess(res, result);
});

export const deactivate = asyncHandler(async (req, res) => {
  const id = req.params.id;
  await withTransaction(async (connection) => {
    const member = await memberModel.findById(id, connection);
    if (!member) throw notFound('Member not found');
    await memberModel.updateMember(connection, id, { status: 'deactivated' });
    await userModel.updateUser(connection, member.user_id, { status: 'deactivated' });
    await logAudit({
      connection, userId: req.user.id, action: 'MEMBER_DEACTIVATED', entityType: 'member', entityId: id, ip: req.ip
    });
  });
  sendMessage(res, 'Member deactivated. Their borrowing history is preserved.');
});

export const history = asyncHandler(async (req, res) => {
  const member = await memberModel.findById(req.params.id);
  if (!member) throw notFound('Member not found');
  const rows = await memberModel.getBorrowingHistory(member.id);
  await logStaffSensitiveRead({
    user: req.user,
    record: { member_id: member.id },
    recordType: 'loans',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    recordCount: Array.isArray(rows) ? rows.length : 0,
    ip: req.ip
  });
  sendSuccess(res, rows);
});
