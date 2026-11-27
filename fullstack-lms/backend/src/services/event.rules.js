export const CONFIRMED_STATUSES = ['registered', 'attended'];

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Pure capacity helper. Accepts an array of registrations or a counts object
 * with `confirmed_count`/`waitlisted_count`. Capacity 0 means unlimited.
 */
export function eventCapacityStatus(event = {}, registrations = []) {
  if (event.status === 'cancelled') return 'cancelled';
  const capacity = Math.max(0, Math.floor(number(event.capacity ?? 0)));
  if (capacity === 0) return 'open';

  let confirmed;
  if (Array.isArray(registrations)) {
    confirmed = registrations.filter((row) => CONFIRMED_STATUSES.includes(row.status)).length;
  } else {
    confirmed = number(
      registrations.confirmed_count ?? registrations.confirmed ?? registrations.registered ?? 0
    );
  }
  if (confirmed < capacity) return 'open';
  return event.waitlist_enabled === true || event.waitlist_enabled === 1 ? 'waitlist' : 'full';
}

export function summarizeRegistrations(rows = []) {
  const summary = {
    registered: 0,
    waitlisted: 0,
    attended: 0,
    cancelled: 0,
    no_show: 0,
    total: rows.length
  };
  rows.forEach((row) => {
    const key = String(row.status || '').toLowerCase();
    if (Object.hasOwn(summary, key)) summary[key] += 1;
  });
  return summary;
}
