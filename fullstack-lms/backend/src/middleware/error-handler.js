export function errorHandler(error, req, res, next) {
  let statusCode = error.statusCode || 500;
  let code = error.code || 'INTERNAL_ERROR';
  let message = error.isOperational ? error.message : 'Something went wrong';
  let details = error.details || null;

  if (error.code === 'ER_DUP_ENTRY') {
    statusCode = 409;
    code = 'DUPLICATE_RECORD';
    message = 'A record with that value already exists';
    details = null;
  } else if (['ER_NO_REFERENCED_ROW_2', 'ER_ROW_IS_REFERENCED_2'].includes(error.code)) {
    statusCode = 409;
    code = 'RELATED_RECORD';
    message = 'This record is linked to other records and cannot be changed that way';
    details = null;
  } else if (error instanceof SyntaxError && 'body' in error) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
    details = null;
  }

  if (statusCode >= 500 && !error.isOperational) {
    console.error('[unhandled]', error);
  }

  res.status(statusCode).json({
    success: false,
    error: { code, message, ...(details ? { details } : {}) }
  });
}
