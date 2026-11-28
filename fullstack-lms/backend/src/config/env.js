import dotenv from 'dotenv';

dotenv.config();

const required = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  db: {
    host: required('DB_HOST', '127.0.0.1'),
    port: Number(process.env.DB_PORT || 3306),
    user: required('DB_USER', 'root'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME', 'lms_db'),
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
    queueLimit: 0,
    timezone: 'Z',
    decimalNumbers: true
  },
  jwtSecret: required('JWT_SECRET', 'dev-only-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
});

if (env.nodeEnv === 'production') {
  if (!process.env.JWT_SECRET || env.jwtSecret === 'dev-only-secret-change-me' || env.jwtSecret.length < 32) {
    throw new Error('Production requires JWT_SECRET to be explicitly set to at least 32 characters.');
  }
  if (!process.env.DB_PASSWORD || env.db.user === 'root') {
    throw new Error('Production requires a dedicated MySQL user and an explicit DB_PASSWORD.');
  }
  if (env.corsOrigins.some((origin) => /localhost|127\.0\.0\.1/i.test(origin))) {
    throw new Error('Production CORS_ORIGIN must not include localhost origins.');
  }
}
