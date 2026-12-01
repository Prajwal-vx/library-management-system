import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

let transport = null;

const configured = () => Boolean(env.mail.host && env.mail.user && env.mail.password && env.mail.from);

function getTransport() {
  if (!configured()) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.secure,
      requireTLS: !env.mail.secure,
      auth: { user: env.mail.user, pass: env.mail.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
      disableFileAccess: true,
      disableUrlAccess: true,
      tls: { minVersion: 'TLSv1.2' }
    });
  }
  return transport;
}

export function resetLinkFor(token) {
  const base = env.mail.appUrl || 'http://localhost:5173';
  // Fragment is never sent to a server or included in a Referer header.
  return `${base}/forgot-password#token=${encodeURIComponent(token)}`;
}

/**
 * Delivers a real password-reset link by SMTP. When SMTP is not configured in
 * development, the link is printed to the API console instead of being sent,
 * and the caller is told so explicitly. Production startup requires SMTP.
 */
export async function sendPasswordResetEmail({ to, name, token }) {
  if (typeof to !== 'string' || /[\r\n]/.test(to)) {
    throw new Error('Invalid reset email recipient');
  }
  const link = resetLinkFor(token);
  const sender = getTransport();
  if (!sender) {
    if (env.nodeEnv === 'production') {
      throw new Error('Password reset delivery is unavailable: SMTP is not configured');
    }
    console.info(`[development password reset] ${name || 'Member'} <${to}>: ${link}`);
    return { delivered: false, channel: 'console' };
  }
  await sender.sendMail({
    from: env.mail.from,
    to,
    subject: 'Reset your library password',
    text: [
      `Hello ${name || 'there'},`,
      '',
      'Use this link to choose a new password:',
      link,
      '',
      'The link expires in one hour. If you did not request it, you can ignore this message.'
    ].join('\n')
  });
  return { delivered: true, channel: 'smtp' };
}
