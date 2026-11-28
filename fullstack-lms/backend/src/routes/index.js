import { Router } from 'express';
import authRoutes from './auth.routes.js';
import auditRoutes from './audit.routes.js';
import bookRoutes from './book.routes.js';
import cardRoutes from './card.routes.js';
import challengeRoutes from './challenge.routes.js';
import communityRoutes from './community.routes.js';
import conditionRoutes from './condition.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import discoveryRoutes from './discovery.routes.js';
import dropboxRoutes from './dropbox.routes.js';
import fineRoutes from './fine.routes.js';
import groupRoutes from './group.routes.js';
import groupRequestRoutes from './group-request.routes.js';
import heatmapRoutes from './heatmap.routes.js';
import loanRoutes from './loan.routes.js';
import locatorRoutes from './locator.routes.js';
import lookupRoutes from './lookup.routes.js';
import lostRoutes from './lost.routes.js';
import memberRoutes from './member.routes.js';
import noticeRoutes from './notice.routes.js';
import notificationRoutes from './notification.routes.js';
import passportRoutes from './passport.routes.js';
import preferenceRoutes from './preference.routes.js';
import qrRoutes from './qr.routes.js';
import readingDashboardRoutes from './reading-dashboard.routes.js';
import readingListRoutes from './reading-list.routes.js';
import reminderRoutes from './reminder.routes.js';
import reportRoutes from './report.routes.js';
import requestRoutes from './request.routes.js';
import reservationRoutes from './reservation.routes.js';
import reviewRoutes from './review.routes.js';
import streakRoutes from './streak.routes.js';
import studyRoutes from './study.routes.js';
import syncRoutes from './sync.routes.js';
import trustRoutes from './trust.routes.js';
import userRoutes from './user.routes.js';
import waiverRoutes from './waiver.routes.js';
import wishlistRoutes from './wishlist.routes.js';

// Advanced academic & operations modules
import accessibilityRoutes from './accessibility.routes.js';
import acquisitionRoutes from './acquisition.routes.js';
import appealRoutes from './appeal.routes.js';
import courseRoutes from './course.routes.js';
import digitalResourceRoutes from './digital-resource.routes.js';
import donationRoutes from './donation.routes.js';
import equipmentRoutes from './equipment.routes.js';
import eventRoutes from './event.routes.js';
import helpdeskRoutes from './helpdesk.routes.js';
import interlibraryRoutes from './interlibrary.routes.js';
import inventoryAuditRoutes from './inventory-audit.routes.js';
import kioskRoutes from './kiosk.routes.js';
import occupancyRoutes from './occupancy.routes.js';
import privacyRoutes from './privacy.routes.js';
import researchRoutes from './research.routes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/lookups', lookupRoutes);
router.use('/books', bookRoutes);
router.use('/members', memberRoutes);
// Drop-box paths include the static /dropbox route, so mount before /loans/:id.
router.use('/loans', dropboxRoutes);
router.use('/loans', loanRoutes);
router.use('/reservations', reservationRoutes);
router.use('/fines', fineRoutes);
router.use('/reports', reportRoutes);
router.use('/dashboard', dashboardRoutes);

// Differentiators
router.use('/audit', auditRoutes);
router.use('/card', cardRoutes);
router.use('/challenges', challengeRoutes);
router.use('/discover', discoveryRoutes);
router.use('/groups', groupRoutes);
router.use('/group-requests', groupRequestRoutes);
router.use('/locator', locatorRoutes);
router.use('/lost-reports', lostRoutes);
router.use('/notices', noticeRoutes);
router.use('/notifications', notificationRoutes);
router.use('/passport', passportRoutes);
router.use('/book-requests', requestRoutes);
router.use('/sync', syncRoutes);
router.use('/trust', trustRoutes);

// Smart library extensions
router.use('/community-books', communityRoutes);
router.use('/conditions', conditionRoutes);
router.use('/heatmap', heatmapRoutes);
router.use('/preferences', preferenceRoutes);
router.use('/qr', qrRoutes);
router.use('/reading-dashboard', readingDashboardRoutes);
router.use('/reading-lists', readingListRoutes);
router.use('/reminders', reminderRoutes);
router.use('/reviews', reviewRoutes);
router.use('/streaks', streakRoutes);
router.use('/study', studyRoutes);
router.use('/waivers', waiverRoutes);
router.use('/wishlist', wishlistRoutes);

// Advanced academic & operations modules
router.use('/accessibility', accessibilityRoutes);
router.use('/acquisitions', acquisitionRoutes);
router.use('/appeals', appealRoutes);
router.use('/courses', courseRoutes);
router.use('/digital-resources', digitalResourceRoutes);
router.use('/donations', donationRoutes);
router.use('/equipment', equipmentRoutes);
router.use('/events', eventRoutes);
router.use('/helpdesk', helpdeskRoutes);
router.use('/interlibrary', interlibraryRoutes);
router.use('/inventory-audits', inventoryAuditRoutes);
// Alias kept for the singular page label used in early integration notes.
router.use('/inventory-audit', inventoryAuditRoutes);
router.use('/kiosk', kioskRoutes);
router.use('/occupancy', occupancyRoutes);
router.use('/privacy', privacyRoutes);
router.use('/research', researchRoutes);

export default router;
