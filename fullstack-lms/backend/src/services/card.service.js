import { withTransaction } from '../db/pool.js';
import { badRequest, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { getSettings } from './settings.service.js';
import * as cardModel from '../models/card.model.js';
import * as loanModel from '../models/loan.model.js';
import * as memberModel from '../models/member.model.js';

const DAY_MS = 86_400_000;

function buildCard(details, settings, activeLoans) {
  const tier = details.trust_tier || 'new';
  const borrowLimit = Number(settings[`trust_limit_${tier}`] || settings.trust_limit_new || 0);
  const expiresAt = details.membership_expires_at ? new Date(details.membership_expires_at) : null;
  const expired = expiresAt ? expiresAt.getTime() + DAY_MS <= Date.now() : false;
  const status = details.is_active && details.member_status === 'active' && !expired ? 'valid' : 'expired';

  return {
    card_uuid: details.card_uuid,
    member_id: details.member_id,
    membership_no: details.membership_no,
    name: details.name,
    student_id: details.student_id,
    phone: details.phone,
    email: details.email,
    issued_at: details.issued_at,
    membership_expires_at: details.membership_expires_at,
    borrow_limit: borrowLimit,
    active_loans: activeLoans,
    trust_tier: tier,
    status,
    qr_payload: `SHELFWISE:CARD:${details.card_uuid}`
  };
}

export async function getMyCard(memberId) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const member = await memberModel.findById(memberId, connection);
    if (!member) throw notFound('Member profile not found');
    await cardModel.ensureForMember(connection, memberId);

    const details = await cardModel.detailsByMemberId(memberId, connection);
    const settings = await getSettings(connection);
    const activeLoans = await loanModel.countActiveForMember(memberId, connection);
    return buildCard(details, settings, activeLoans);
  });
}

export async function verifyCard(cardUuid) {
  return withTransaction(async (connection) => {
    const details = await cardModel.detailsByUuid(cardUuid, connection);
    if (!details) throw notFound('Digital card not found');
    const settings = await getSettings(connection);
    const activeLoans = await loanModel.countActiveForMember(details.member_id, connection);
    return buildCard(details, settings, activeLoans);
  });
}

export async function regenerate({ memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('member_id is required');
  return withTransaction(async (connection) => {
    const member = await memberModel.findById(memberId, connection);
    if (!member) throw notFound('Member not found');

    const card = await cardModel.regenerate(connection, memberId);
    await logAudit({
      connection,
      userId,
      action: 'DIGITAL_CARD_REGENERATED',
      entityType: 'digital_card',
      entityId: card.id,
      details: { memberId },
      ip
    });
    const details = await cardModel.detailsByMemberId(memberId, connection);
    const settings = await getSettings(connection);
    const activeLoans = await loanModel.countActiveForMember(memberId, connection);
    return buildCard(details, settings, activeLoans);
  });
}
