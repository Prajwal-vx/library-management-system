import dotenv from 'dotenv';

dotenv.config();

const required = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

// No source-known fallback: a deployment with a missing or short secret fails
// fast instead of silently signing forgeable tokens.
const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters.');
}
const devSecrets = new Set([
  'dev-only-secret-change-me',
  'replace-with-a-long-random-secret',
  'changeme',
  'secret'
]);
if (isProduction && devSecrets.has(jwtSecret)) {
  throw new Error('Production requires a unique JWT_SECRET; the development placeholder is not allowed.');
}

const mail = {
  host: process.env.SMTP_HOST || null,
  port: Number(process.env.SMTP_PORT || 587),
  secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
  user: process.env.SMTP_USER || null,
  password: process.env.SMTP_PASSWORD || null,
  from: process.env.SMTP_FROM || null,
  appUrl: (process.env.PUBLIC_APP_URL || '').replace(/\/$/, '') || null
};

export const env = Object.freeze({
  nodeEnv,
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
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  mail
});

if (isProduction) {
  if (!process.env.DB_PASSWORD || env.db.user === 'root') {
    throw new Error('Production requires a dedicated MySQL user and an explicit DB_PASSWORD.');
  }
  if (env.corsOrigins.some((origin) => /localhost|127\.0\.0\.1/i.test(origin))) {
    throw new Error('Production CORS_ORIGIN must not include localhost origins.');
  }
  if (!mail.host || !mail.user || !mail.password || !mail.from) {
    throw new Error('Production requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM for password reset delivery.');
  }
  if (!Number.isInteger(mail.port) || mail.port < 1 || mail.port > 65535) {
    throw new Error('SMTP_PORT must be a valid port number.');
  }
  if (!mail.appUrl || !/^https:\/\//i.test(mail.appUrl) || /localhost|127\.0\.0\.1/i.test(mail.appUrl)) {
    throw new Error('Production requires PUBLIC_APP_URL to be the public HTTPS frontend origin.');
  }
}
