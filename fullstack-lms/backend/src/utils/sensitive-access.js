import { logSensitiveAccess } from '../services/privacy.service.js';
import { isStaffRole } from '../middleware/roles.js';

const DEFAULT_REASON = 'Staff review of member records';

function subjectIdOf(record, actor) {
  const memberId = Number(record?.member_id);
  if (!Number.isInteger(memberId) || memberId <= 0) return null;
  if (actor?.member_id && Number(actor.member_id) === memberId) return null;
  return memberId;
}

/**
 * Records one audit/privacy entry per distinct member included in a staff
 * result set. Self-service reads and aggregate-only endpoints are skipped.
 */
export async function logStaffSensitiveReads({
  user,
  rows = [],
  recordType,
  endpoint = null,
  ip = null,
  reason
}) {
  if (!isStaffRole(user?.role)) return 0;
  const counts = new Map();
  for (const row of rows) {
    const memberId = subjectIdOf(row, user);
    if (memberId) counts.set(memberId, (counts.get(memberId) || 0) + 1);
  }
  for (const [subjectMemberId, recordCount] of counts) {
    await logSensitiveAccess({
      actorUser: user,
      subjectMemberId,
      recordType,
      reason: reason || DEFAULT_REASON,
      endpoint,
      recordCount,
      ip
    });
  }
  return counts.size;
}

/** Records a single staff read of one member's sensitive record. */
export async function logStaffSensitiveRead({
  user,
  record,
  recordType,
  endpoint = null,
  ip = null,
  reason,
  recordCount = 1
}) {
  if (!isStaffRole(user?.role) || !record) return 0;
  const subjectMemberId = subjectIdOf(record, user);
  if (!subjectMemberId) return 0;
  await logSensitiveAccess({
    actorUser: user,
    subjectMemberId,
    recordType,
    reason: reason || DEFAULT_REASON,
    endpoint,
    recordCount,
    ip
  });
  return 1;
}
