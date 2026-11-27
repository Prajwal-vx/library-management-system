import { badRequest } from './errors.js';

const DAY_MS = 86_400_000;

export function toDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw badRequest('Invalid date value');
    return value;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw badRequest('Invalid date value');
  }
  const text = String(value);
  const mysqlLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text);
  const normalized = mysqlLike ? `${text.replace(' ', 'T')}Z` : text;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) throw badRequest('Invalid date value');
  return date;
}

export function toDbDateTime(value) {
  return toDate(value).toISOString().slice(0, 19).replace('T', ' ');
}

export function toDbDate(value) {
  return toDate(value).toISOString().slice(0, 10);
}

export function addDays(value, days) {
  const date = toDate(value);
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date;
}

export function addHours(value, hours) {
  const date = toDate(value);
  date.setUTCHours(date.getUTCHours() + Number(hours));
  return date;
}

export function daysLate(dueAt, now = new Date()) {
  const due = toDate(dueAt);
  return Math.max(0, Math.ceil((now.getTime() - due.getTime()) / DAY_MS));
}

export function roundingMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
