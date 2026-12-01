import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { protect } from '../middleware/auth.js';
import { loginLimiter, passwordLimiter, registerLimiter } from '../middleware/rate-limit.js';
import { forgotPasswordRules, loginRules, registerRules, resetPasswordRules } from '../middleware/validators.js';

const router = Router();

router.post('/register', registerLimiter, validate(registerRules), controller.register);
router.post('/login', loginLimiter, validate(loginRules), controller.login);
router.post('/logout', protect, controller.logout);
router.get('/me', protect, controller.me);
router.post('/forgot-password', passwordLimiter, validate(forgotPasswordRules), controller.forgotPassword);
router.post('/reset-password', passwordLimiter, validate(resetPasswordRules), controller.resetPassword);

export default router;
