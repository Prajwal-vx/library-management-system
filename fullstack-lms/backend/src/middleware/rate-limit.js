import rateLimit from 'express-rate-limit';
import { tooMany } from '../utils/errors.js';

const handler = (message) => (req, res, next, options) => {
  next(tooMany(message, { retryAfterSeconds: Math.ceil(options.windowMs / 1000) }));
};

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: handler('Too many sign-in attempts. Try again later.')
});

export const passwordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: handler('Too many password requests. Try again later.')
});

// Registration performs an expensive bcrypt hash and must not be an open
// resource-exhaustion endpoint.
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: handler('Too many accounts were requested from this network. Try again later.')
});

// Backstop for every /api request; endpoint-specific limiters remain stricter.
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: handler('Too many requests. Try again later.')
});
