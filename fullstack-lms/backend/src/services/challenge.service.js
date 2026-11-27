import { withTransaction } from '../db/pool.js';
import { addDays, toDbDate } from '../utils/dates.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import * as challengeModel from '../models/challenge.model.js';

const DAY_MS = 86_400_000;

function daysRemaining(endDate, now = new Date()) {
  const end = new Date(`${endDate}T23:59:59Z`).getTime();
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS));
}

function endDateFor(startDate, durationDays) {
  return toDbDate(addDays(startDate, durationDays));
}

export async function createChallenge({
  title,
  description = null,
  goalBooks,
  durationDays,
  startDate,
  reward = null,
  userId,
  ip = null
}) {
  return withTransaction(async (connection) => {
    const endDate = endDateFor(startDate, durationDays);
    const id = await challengeModel.createChallenge(connection, {
      title,
      description,
      goalBooks,
      durationDays,
      startDate: toDbDate(startDate),
      endDate,
      reward,
      createdBy: userId
    });
    await logAudit({
      connection,
      userId,
      action: 'CHALLENGE_CREATED',
      entityType: 'challenge',
      entityId: id,
      details: { title, goalBooks, durationDays, startDate, endDate },
      ip
    });
    return challengeModel.findById(id, null, connection);
  });
}

export async function enrollInChallenge({ challengeId, memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const [locked] = await connection.execute(
      'SELECT id FROM reading_challenges WHERE id = ? FOR UPDATE',
      [challengeId]
    );
    if (!locked.length) throw notFound('Challenge not found');

    const existing = await challengeModel.findEnrollment(challengeId, memberId, connection);
    if (existing) return existing;

    const enrollmentId = await challengeModel.create(connection, { challengeId, memberId });
    await logAudit({
      connection,
      userId,
      action: 'CHALLENGE_ENROLLED',
      entityType: 'challenge_enrollment',
      entityId: enrollmentId,
      details: { challengeId, memberId },
      ip
    });
    return challengeModel.findEnrollment(challengeId, memberId, connection);
  });
}

export async function myEnrollments({ memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const enrollments = await challengeModel.myEnrollments(memberId, connection);
    const now = new Date();
    const result = [];

    for (const enrollment of enrollments) {
      await challengeModel.lockEnrollment(enrollment.id, connection);
      const challenge = enrollment.challenge;
      const progress = await challengeModel.countReturnedBooks(
        memberId,
        `${challenge.start_date} 00:00:00`,
        `${challenge.end_date} 23:59:59`,
        connection
      );
      const goal = Number(challenge.goal_books);
      const newlyCompleted = progress >= goal && enrollment.status !== 'completed';

      await challengeModel.updateProgress(connection, enrollment.id, {
        progressBooks: progress,
        completed: newlyCompleted
      });

      if (newlyCompleted) {
        await logAudit({
          connection,
          userId,
          action: 'CHALLENGE_COMPLETED',
          entityType: 'challenge_enrollment',
          entityId: enrollment.id,
          details: { challengeId: challenge.id, progressBooks: progress, goalBooks: goal },
          ip
        });
      }

      const fresh = await challengeModel.findEnrollment(challenge.id, memberId, connection);
      result.push({
        id: fresh.id,
        challenge,
        progress_books: progress,
        goal_books: goal,
        percent: goal > 0 ? Math.min(100, Math.round((progress / goal) * 100)) : 0,
        days_remaining: daysRemaining(challenge.end_date, now),
        status: fresh.status,
        completed_at: fresh.completed_at,
        certificate_issued_at: fresh.certificate_issued_at
      });
    }

    return result;
  });
}

export async function issueCertificate({ challengeId, memberId, ip = null }) {
  if (!memberId) throw badRequest('Member profile not found');
  return withTransaction(async (connection) => {
    const challenge = await challengeModel.findById(challengeId, memberId, connection);
    if (!challenge) throw notFound('Challenge not found');

    const enrollment = await challengeModel.findEnrollment(challengeId, memberId, connection);
    if (!enrollment) throw notFound('You are not enrolled in this challenge');
    if (enrollment.status !== 'completed') {
      throw conflict('Complete the challenge before requesting a certificate');
    }

    await challengeModel.issueCertificate(connection, enrollment.id);
    const fresh = await challengeModel.findEnrollment(challengeId, memberId, connection);
    const name = await challengeModel.memberDisplayName(memberId, connection);
    return {
      certificate_issued_at: fresh.certificate_issued_at,
      certificate_text: `Shelfwise Reading Challenge Certificate awarded to ${name} for completing ${challenge.title}`
    };
  });
}

export async function updateChallenge({ id, fields = {}, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reading_challenges WHERE id = ? FOR UPDATE', [id]);
    const current = await challengeModel.findRawChallenge(id, connection);
    if (!current) throw notFound('Challenge not found');

    const updates = {};
    for (const field of ['title', 'description', 'goal_books', 'duration_days', 'start_date', 'reward', 'status']) {
      if (fields[field] !== undefined && fields[field] !== null) {
        updates[field] = fields[field];
      }
    }
    if (updates.duration_days !== undefined || updates.start_date !== undefined) {
      const startDate = updates.start_date || current.start_date;
      const durationDays = updates.duration_days || current.duration_days;
      updates.end_date = endDateFor(startDate, durationDays);
    }

    await challengeModel.updateChallenge(connection, id, updates);
    await logAudit({
      connection,
      userId,
      action: 'CHALLENGE_UPDATED',
      entityType: 'challenge',
      entityId: id,
      details: { fields: Object.keys(updates), end_date: updates.end_date || null },
      ip
    });
    return challengeModel.findById(id, null, connection);
  });
}
