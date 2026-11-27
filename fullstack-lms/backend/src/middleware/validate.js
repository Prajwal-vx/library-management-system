import { validationResult } from 'express-validator';
import { badRequest } from '../utils/errors.js';

export const validate = (chains) => async (req, res, next) => {
  try {
    await Promise.all(chains.map((chain) => chain.run(req)));
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return next(
        badRequest(
          'Validation failed',
          errors.array({ onlyFirstError: true }).map((error) => ({
            field: error.path || error.param,
            message: error.msg
          }))
        )
      );
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
