import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { parsePagination } from '../utils/response.js';
import * as donationModel from '../models/donation.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);
const DECISIONS = new Set(['accepted', 'rejected', 'needs_repair']);
const GRADES = ['new', 'good', 'worn', 'damaged'];

export const DEFAULT_DONATION_POLICY = Object.freeze({
  require_inspection: true,
  allowed_grades: ['new', 'good', 'worn'],
  auto_reject_damaged: true
});

/**
 * Pure donation decision helper. It never awards waiver credits: credits stay
 * in the community module. Accepted offers are always tagged for a separate
 * donated/exchanged inventory stream.
 */
export function donationDecision(offer = {}, inspection = {}, policy = {}) {
  const cfg = { ...DEFAULT_DONATION_POLICY, ...(policy || {}) };
  const sourceOffer = offer || {};
  const reviewed = inspection || {};
  const grade = String(reviewed.condition_grade || sourceOffer.condition_grade || '').toLowerCase();
  const recommendation = String(reviewed.recommendation || '').toLowerCase();
  const allowedGrades = Array.isArray(cfg.allowed_grades)
    ? cfg.allowed_grades.map((item) => String(item).toLowerCase())
    : DEFAULT_DONATION_POLICY.allowed_grades;
  const hasInspection = Boolean(reviewed.id || reviewed.recommendation || reviewed.condition_grade);
  let decision = 'needs_repair';
  let reason = 'An inspection with an accepted condition is required.';

  if (recommendation === 'rejected') {
    decision = 'rejected';
    reason = 'Inspector rejected the offer.';
  } else if (recommendation === 'needs_repair') {
    decision = 'needs_repair';
    reason = 'Inspector requested repairs before acceptance.';
  } else if (grade === 'damaged' && cfg.auto_reject_damaged !== false) {
    decision = 'rejected';
    reason = 'Damaged books are rejected by policy.';
  } else if (grade === 'damaged') {
    decision = 'needs_repair';
    reason = 'Damaged books require repair before inventory conversion.';
  } else if (cfg.require_inspection && !hasInspection) {
    decision = 'needs_repair';
    reason = 'Inspection is required before a decision.';
  } else if (recommendation === 'accepted' || (grade && allowedGrades.includes(grade))) {
    decision = 'accepted';
    reason = 'Condition meets the acceptance policy.';
  }

  const source = String(sourceOffer.offer_type || 'donation').toLowerCase() === 'exchange' ? 'exchange' : 'donation';
  const separateInventory = decision === 'accepted';
  return {
    decision,
    suggested_status: decision,
    inventory_source: separateInventory ? source : null,
    separate_inventory: separateInventory,
    condition_grade: grade || null,
    inspection_required: Boolean(cfg.require_inspection),
    waiver_credits_awarded: 0,
    integration_point: {
      community_book_id: sourceOffer.community_book_id ?? null,
      note: 'Waiver credits are managed by the community module; no credits are awarded here.'
    },
    reason
  };
}

export async function listOffers({ filters = {}, query = {}, user }) {
  const pagination = parsePagination(query);
  const memberId = isStaff(user) ? null : user?.member_id;
  if (!isStaff(user) && !memberId) throw badRequest('Member profile required');
  const [rows, total] = await Promise.all([
    donationModel.listOffers(filters, pagination, memberId),
    donationModel.countOffers(filters, memberId)
  ]);
  return { rows, total, pagination };
}

export function createOffer({
  memberId, title, author, isbn = null, conditionGrade = 'good', description = null,
  communityBookId = null, offerType = 'donation', userId, ip = null
}) {
  if (!memberId) throw badRequest('Member profile required');
  return withTransaction(async (connection) => {
    if (communityBookId) {
      const listing = await donationModel.findCommunityBook(communityBookId, connection);
      if (!listing) throw notFound('Community book listing not found');
      if (Number(listing.member_id) !== Number(memberId)) {
        throw forbidden('This community listing belongs to another member');
      }
    }
    const id = await donationModel.createOffer(connection, {
      memberId, title, author, isbn, conditionGrade, description, communityBookId, offerType
    });
    await logAudit({
      connection,
      userId,
      action: 'DONATION_OFFER_CREATED',
      entityType: 'donation_offer',
      entityId: id,
      details: { memberId, title, offerType, communityBookId },
      ip
    });
    return donationModel.findOffer(id, connection);
  });
}

export async function listInspections(query = {}) {
  const pagination = parsePagination(query);
  const filters = {
    recommendation: query.recommendation || null,
    offer_id: query.offer_id ? Number(query.offer_id) : null
  };
  const [rows, total] = await Promise.all([
    donationModel.listInspections(filters, pagination),
    donationModel.countInspections(filters)
  ]);
  return { rows, total, pagination };
}

export function inspectOffer({ id, conditionGrade, recommendation, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM donation_offers WHERE id = ? FOR UPDATE', [id]);
    const offer = await donationModel.findOffer(id, connection);
    if (!offer) throw notFound('Donation offer not found');
    if (['rejected', 'converted', 'exchanged'].includes(offer.status)) {
      throw conflict('This offer can no longer be inspected');
    }
    const inspectionId = await donationModel.createInspection(connection, {
      offerId: id,
      inspectedBy: userId,
      conditionGrade,
      recommendation,
      notes
    });
    await logAudit({
      connection,
      userId,
      action: 'DONATION_OFFER_INSPECTED',
      entityType: 'donation_offer',
      entityId: id,
      details: { inspectionId, conditionGrade, recommendation },
      ip
    });
    return donationModel.findOffer(id, connection);
  });
}

export function decideOffer({ id, decision: override = null, notes = null, policy = {}, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM donation_offers WHERE id = ? FOR UPDATE', [id]);
    const offer = await donationModel.findOffer(id, connection);
    if (!offer) throw notFound('Donation offer not found');
    if (['converted', 'exchanged'].includes(offer.status)) {
      throw conflict('This offer has already been finalised');
    }
    const inspection = await donationModel.latestInspection(id, connection);
    const suggestion = donationDecision(offer, inspection, policy);
    if (override && !DECISIONS.has(override)) throw badRequest('Invalid decision override');
    const decision = override || suggestion.decision;
    const updated = await donationModel.setDecision(connection, id, {
      status: decision,
      notes,
      userId
    });
    await logAudit({
      connection,
      userId,
      action: 'DONATION_OFFER_DECIDED',
      entityType: 'donation_offer',
      entityId: id,
      details: {
        decision,
        suggested_decision: suggestion.decision,
        previous_status: offer.status,
        inventory_source: decision === 'accepted' ? suggestion.inventory_source : null,
        waiver_credits_awarded: 0
      },
      ip
    });
    return { ...updated, decision, suggestion };
  });
}

export function addToInventory({
  id, barcode = null, bookId = null, shelfId = null, tags = null,
  conditionGrade = null, notes = null, userId, ip = null
}) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM donation_offers WHERE id = ? FOR UPDATE', [id]);
    const offer = await donationModel.findOffer(id, connection);
    if (!offer) throw notFound('Donation offer not found');
    if (offer.status !== 'accepted') throw conflict('Only accepted offers can be converted to inventory');
    const existing = await connection.execute(
      'SELECT id FROM donated_inventory WHERE offer_id = ? LIMIT 1',
      [id]
    ).then(([rows]) => rows[0] || null);
    if (existing) throw conflict('This offer has already been converted to inventory');

    const inspection = await donationModel.latestInspection(id, connection);
    const source = String(offer.offer_type || 'donation').toLowerCase() === 'exchange' ? 'exchange' : 'donation';
    const grade = conditionGrade || inspection?.condition_grade || offer.condition_grade || 'good';
    let catalogBookId = bookId ? Number(bookId) : null;
    if (!catalogBookId) {
      const preferredIsbn = offer.isbn ? String(offer.isbn).trim() : null;
      const isbnTaken = preferredIsbn ? await donationModel.findBookByIsbn(preferredIsbn, connection) : null;
      const category = await donationModel.firstCategory(connection);
      catalogBookId = await donationModel.insertCatalogBook(connection, {
        title: offer.title,
        author: offer.author,
        isbn: preferredIsbn && !isbnTaken ? preferredIsbn : `DON-${offer.id}-${Date.now()}`.slice(0, 32),
        categoryId: category?.id || null,
        shelfId: shelfId || null,
        tags: tags || `donation,${source}`,
        source
      });
    }

    const finalBarcode = barcode ? String(barcode).trim() : `${source.toUpperCase()}-${catalogBookId}-${Date.now()}`;
    const bookCopyId = await donationModel.insertCopy(connection, {
      bookId: catalogBookId,
      barcode: finalBarcode,
      conditionGrade: GRADES.includes(grade) ? grade : 'good',
      source
    });
    const inventoryId = await donationModel.insertInventory(connection, {
      offerId: id,
      bookId: catalogBookId,
      bookCopyId,
      barcode: finalBarcode,
      source,
      conditionGrade: GRADES.includes(grade) ? grade : 'good',
      status: 'available',
      notes,
      userId
    });
    await donationModel.markConverted(connection, id);
    await logAudit({
      connection,
      userId,
      action: 'DONATION_INVENTORY_ADDED',
      entityType: 'donated_inventory',
      entityId: inventoryId,
      details: { offer_id: id, book_id: catalogBookId, book_copy_id: bookCopyId, source },
      ip
    });
    return donationModel.findInventoryItem(inventoryId, connection);
  });
}

export function recordExchange({ offerId, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM donation_offers WHERE id = ? FOR UPDATE', [offerId]);
    const offer = await donationModel.findOffer(offerId, connection);
    if (!offer) throw notFound('Donation offer not found');
    if (offer.status !== 'accepted') throw conflict('Only accepted offers can be exchanged');
    const transactionId = await donationModel.createExchange(connection, {
      offerId,
      memberId: offer.member_id,
      notes,
      userId
    });
    await logAudit({
      connection,
      userId,
      action: 'DONATION_EXCHANGE_RECORDED',
      entityType: 'exchange_transaction',
      entityId: transactionId,
      details: { offer_id: offerId, member_id: offer.member_id },
      ip
    });
    return donationModel.findExchange(transactionId, connection);
  });
}

export async function listInventory({ filters = {}, query = {} }) {
  const pagination = parsePagination(query);
  const [rows, total] = await Promise.all([
    donationModel.listInventory(filters, pagination),
    donationModel.countInventory(filters)
  ]);
  return { rows, total, pagination };
}

export const DONATION_GRADES = GRADES;
