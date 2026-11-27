import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { unauthorized } from './errors.js';

export function signAccessToken(user) {
  const jti = randomUUID();
  const token = jwt.sign(
    { role: user.role, ver: user.token_version },
    env.jwtSecret,
    { subject: String(user.id), jwtid: jti, expiresIn: env.jwtExpiresIn }
  );
  return { token, jti };
}

export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Invalid or expired token');
  }
}
