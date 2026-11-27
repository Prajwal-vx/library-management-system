import { withTransaction } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { hashPassword } from '../utils/password.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import * as userModel from '../models/user.model.js';
import * as memberModel from '../models/member.model.js';

const publicUser = ({ password_hash, token_version, ...user }) => user;

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { q: req.query.q, role: req.query.role, status: req.query.status };
  const [users, total] = await Promise.all([userModel.listUsers(filters, { limit, offset }), userModel.countUsers(filters)]);
  sendSuccess(res, users.map(publicUser), 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  const user = await userModel.findById(req.params.id);
  if (!user) throw notFound('User not found');
  sendSuccess(res, publicUser(user));
});

export const create = asyncHandler(async (req, res) => {
  const { name, email, password, role, student_id, phone } = req.body;
  const result = await withTransaction(async (connection) => {
    const userId = await userModel.createUser(connection, {
      name, email, password_hash: await hashPassword(password), role, student_id, phone, status: 'active'
    });
    if (role === 'member') {
      await memberModel.createMember(connection, { userId });
    }
    await logAudit({
      connection, userId: req.user.id, action: 'USER_CREATED', entityType: 'user', entityId: userId,
      details: { role, email }, ip: req.ip
    });
    return userModel.findById(userId);
  });
  sendSuccess(res, publicUser(result), 201);
});

export const update = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const user = await userModel.findById(id);
  if (!user) throw notFound('User not found');
  if (id === Number(req.user.id) && req.body.status === 'deactivated') {
    throw badRequest('You cannot deactivate your own account');
  }

  const result = await withTransaction(async (connection) => {
    await userModel.updateUser(connection, id, req.body);
    const updated = await userModel.findById(id);

    if (updated.role === 'member') {
      const member = await memberModel.findByUserId(id, connection);
      if (!member) await memberModel.createMember(connection, { userId: id });
      if (req.body.status !== undefined) {
        await memberModel.updateMember(connection, (await memberModel.findByUserId(id, connection)).id, {
          status: req.body.status
        });
      }
    }

    await logAudit({
      connection, userId: req.user.id, action: 'USER_UPDATED', entityType: 'user', entityId: id,
      details: req.body, ip: req.ip
    });
    return updated;
  });

  sendSuccess(res, publicUser(result));
});
