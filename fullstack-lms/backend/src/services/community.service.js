import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { getNumberSetting } from './settings.service.js';
import { notifyUsers } from './notification.service.js';
import * as communityModel from '../models/community.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

export async function list({ filters, pagination, user }) {
  const staff = isStaff(user);
  const [rows, total] = await Promise.all([
    communityModel.listCommunityBooks(filters, pagination, staff),
    communityModel.countCommunityBooks(filters, staff)
  ]);
  return { rows, total };
}

export async function mine(memberId) {
  if (!memberId) throw badRequest('Member profile required');
  return communityModel.listMine(memberId);
}

export function createListing({
  memberId, title, author, isbn = null, conditionGrade = 'good', listingType,
  description = null, userId, ip = null
}) {
  if (!memberId) throw badRequest('Member profile required');
  return withTransaction(async (connection) => {
    const id = await communityModel.create(connection, {
      memberId, title, author, isbn, conditionGrade, listingType, description
    });
    await logAudit({
      connection,
      userId,
      action: 'COMMUNITY_BOOK_CREATED',
      entityType: 'community_book',
      entityId: id,
      details: { title, listingType, memberId },
      ip
    });
    return communityModel.findById(id, connection);
  });
}

export function decideListing({ id, status, decisionNotes = null, shelfId = null, tags = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM community_books WHERE id = ? FOR UPDATE', [id]);
    const listing = await communityModel.findById(id, connection);
    if (!listing) throw notFound('Community book listing not found');

    let catalogBookId = listing.catalog_book_id;
    let donationCreditId = null;

    if (status === 'added_to_catalog') {
      if (listing.catalog_book_id) {
        throw conflict('This listing has already been added to the catalog');
      }

      const category = await communityModel.firstCategory(connection);
      const preferredIsbn = listing.isbn ? String(listing.isbn).trim() : null;
      const isbnTaken = preferredIsbn
        ? await communityModel.findByIsbn(preferredIsbn, connection)
        : null;
      const isbn = preferredIsbn && !isbnTaken
        ? preferredIsbn
        : `COMM-${listing.id}-${Date.now()}`;

      catalogBookId = await communityModel.insertCatalogBook(connection, {
        title: listing.title,
        author: listing.author,
        isbn,
        categoryId: category?.id || null,
        shelfId: shelfId || null,
        tags: tags || null
      });
      const barcode = `SWC-${catalogBookId}-${Date.now()}`;
      await communityModel.insertCopy(connection, catalogBookId, barcode, listing.condition_grade);

      if (listing.listing_type === 'donation') {
        const amount = getNumberSetting('waiver_credit_donation_amount', 5, connection);
        donationCreditId = await communityModel.insertDonationCredit(
          connection,
          listing.member_id,
          amount,
          catalogBookId,
          userId
        );
      }
    }

    await communityModel.setDecision(connection, id, {
      status,
      notes: decisionNotes,
      decidedBy: userId,
      catalogBookId
    });

    await logAudit({
      connection,
      userId,
      action: 'COMMUNITY_BOOK_DECIDED',
      entityType: 'community_book',
      entityId: id,
      details: { status, previousStatus: listing.status, catalogBookId, donationCreditId, shelfId, tags },
      ip
    });

    await notifyUsers(connection, [listing.member_user_id], {
      title: status === 'added_to_catalog' ? 'Your book was added to the catalog' : 'Community listing update',
      body: status === 'added_to_catalog'
        ? `"${listing.title}" is now in the library catalog. Thank you!`
        : `Your listing "${listing.title}" is now ${status}.`,
      type: 'community',
      relatedEntityType: 'community_book',
      relatedEntityId: id
    });

    return communityModel.findById(id, connection);
  });
}
