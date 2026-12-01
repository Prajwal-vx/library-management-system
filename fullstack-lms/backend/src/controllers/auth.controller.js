import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { withTransaction, queryOne } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound, unauthorized } from '../utils/errors.js';
import { sendMessage, sendSuccess } from '../utils/response.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { signAccessToken } from '../utils/jwt.js';
import { addHours } from '../utils/dates.js';
import { logAudit } from '../utils/audit.js';
import { sendPasswordResetEmail } from '../services/mailer.js';
import * as userModel from '../models/user.model.js';
import * as memberModel from '../models/member.model.js';
import * as authModel from '../models/auth.model.js';

async function issueSession(connection, user) {
  const { token, jti } = signAccessToken(user);
  const decoded = jwt.decode(token);
  await authModel.createSession(connection, {
    userId: user.id,
    jti,
    tokenVersion: user.token_version,
    expiresAt: new Date(decoded.exp * 1000)
  });
  return token;
}

function publicUser(user) {
  if (!user) return null;
  const { password_hash, token_version, ...safe } = user;
  return safe;
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, student_id, phone } = req.body;

  if (await userModel.findByEmail(email)) {
    throw badRequest('An account with that email already exists');
  }
  if (student_id && (await queryOne('SELECT id FROM users WHERE student_id = ?', [student_id]))) {
    throw badRequest('That student ID is already registered');
  }

  const result = await withTransaction(async (connection) => {
    const passwordHash = await hashPassword(password);
    const userId = await userModel.createUser(connection, {
      name, email, password_hash: passwordHash, student_id, phone, role: 'member', status: 'active'
    });
    const member = await memberModel.createMember(connection, { userId });
    const user = await userModel.findById(userId);
    const token = await issueSession(connection, user);
    await logAudit({
      connection, userId, action: 'MEMBER_REGISTERED', entityType: 'member',
      entityId: member.id, ip: req.ip
    });
    return { token, user: publicUser(user), member };
  });

  sendSuccess(res, result, 201);
});

export const login = asyncHandler(async (req, res) => {
  const { identifier, password } = req.body;
  const user = await userModel.findByIdentifier(identifier);
  if (!user || user.status !== 'active' || !(await comparePassword(password, user.password_hash))) {
    throw unauthorized('Email/student ID or password is incorrect');
  }

  await userModel.updateLastLogin(user.id);
  const result = await withTransaction(async (connection) => {
    const fresh = await userModel.findById(user.id);
    const token = await issueSession(connection, fresh);
    await logAudit({ connection, userId: user.id, action: 'LOGIN', ip: req.ip });
    return { token, user: publicUser(fresh) };
  });
  sendSuccess(res, result);
});

export const logout = asyncHandler(async (req, res) => {
  await authModel.revokeSession(req.sessionId);
  await logAudit({ userId: req.user.id, action: 'LOGOUT', ip: req.ip });
  sendMessage(res, 'Signed out successfully');
});

export const me = asyncHandler(async (req, res) => {
  const member = req.user.member_id
    ? await memberModel.findById(req.user.member_id)
    : null;
  sendSuccess(res, { user: publicUser(req.user), member });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await userModel.findByEmail(email);
  const response = { message: 'If that email is registered, a reset link has been created.' };

  if (!user || user.status !== 'active') {
    return sendSuccess(res, response);
  }

  const token = await withTransaction(async (connection) => {
    const issued = await authModel.createResetToken(connection, user.id, addHours(new Date(), 1));
    await logAudit({
      connection, userId: user.id, action: 'PASSWORD_RESET_REQUESTED', ip: req.ip
    });
    return issued;
  });

  // The token is delivered out of band. It is never included in an API response.
  const delivery = await sendPasswordResetEmail({ to: user.email, name: user.name, token });
  if (!delivery.delivered && env.nodeEnv !== 'production') {
    response.devNote = 'SMTP is not configured; the reset link was printed to the API server console.';
  }
  return sendSuccess(res, response);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, new_password } = req.body;
  const record = await authModel.findValidResetToken(authModel.hashResetToken(token));
  if (!record) throw badRequest('Reset token is invalid or has expired');

  await withTransaction(async (connection) => {
    // A successful reset invalidates every other outstanding link for the account.
    await authModel.invalidateResetTokensForUser(connection, record.user_id);
    await userModel.updatePassword(connection, record.user_id, await hashPassword(new_password));
    await authModel.revokeAllSessions(record.user_id, connection);
    await logAudit({
      connection, userId: record.user_id, action: 'PASSWORD_RESET_COMPLETED', ip: req.ip
    });
  });

  sendMessage(res, 'Password updated. Please sign in again.');
});
