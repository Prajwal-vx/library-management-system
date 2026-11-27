export class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, AppError);
  }
}

export const badRequest = (message = 'Bad request', details = null) =>
  new AppError(400, message, 'BAD_REQUEST', details);
export const unauthorized = (message = 'Authentication required') =>
  new AppError(401, message, 'UNAUTHORIZED');
export const forbidden = (message = 'You do not have permission to do that') =>
  new AppError(403, message, 'FORBIDDEN');
export const notFound = (message = 'Resource not found') =>
  new AppError(404, message, 'NOT_FOUND');
export const conflict = (message = 'Request conflicts with existing data') =>
  new AppError(409, message, 'CONFLICT');
export const tooMany = (message = 'Too many requests', details = null) =>
  new AppError(429, message, 'TOO_MANY_REQUESTS', details);
export const internal = (message = 'Something went wrong') =>
  new AppError(500, message, 'INTERNAL_ERROR');
