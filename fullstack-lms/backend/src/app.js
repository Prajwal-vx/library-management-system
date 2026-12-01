import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { healthCheck } from './db/pool.js';
import { asyncHandler } from './utils/async-handler.js';
import { sendSuccess } from './utils/response.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { globalLimiter } from './middleware/rate-limit.js';
import routes from './routes/index.js';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: env.corsOrigins }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

app.get('/api/health', asyncHandler(async (req, res) => {
  await healthCheck();
  sendSuccess(res, { status: 'ok', environment: env.nodeEnv });
}));

app.use('/api', globalLimiter);
app.use('/api', routes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
