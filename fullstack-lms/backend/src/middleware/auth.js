import { queryOne } from '../db/pool.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { unauthorized } from '../utils/errors.js';
import { asyncHandler } from '../utils/async-handler.js';

export const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw unauthorized('Authentication required');
  }

  const payload = verifyAccessToken(token);
  const user = await queryOne(
    `SELECT u.id, u.name, u.email, u.student_id, u.role, u.status, u.token_version,
            m.id AS member_id, m.membership_no
       FROM users u
       LEFT JOIN members m ON m.user_id = u.id
      WHERE u.id = ?`,
    [payload.sub]
  );

  if (!user || user.status !== 'active') {
    throw unauthorized('Account is not active');
  }
  if (Number(payload.ver) !== Number(user.token_version)) {
    throw unauthorized('Session is no longer valid');
  }

  const session = await queryOne(
    `SELECT id FROM sessions
      WHERE jti = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > NOW()`,
    [payload.jti, payload.sub]
  );
  if (!session) {
    throw unauthorized('Session is no longer valid');
  }

  req.user = user;
  req.sessionId = session.id;
  req.authToken = token;
  next();
});
