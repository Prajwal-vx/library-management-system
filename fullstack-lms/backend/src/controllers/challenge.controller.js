import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as challengeModel from '../models/challenge.model.js';
import * as challengeService from '../services/challenge.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { status: req.query.status, q: req.query.q };
  const [challenges, total] = await Promise.all([
    challengeModel.listChallenges(filters, { limit, offset }, req.user.member_id),
    challengeModel.countChallenges(filters)
  ]);
  sendSuccess(res, challenges, 200, { pagination: buildPagination(page, limit, total) });
});

export const mine = asyncHandler(async (req, res) => {
  sendSuccess(res, await challengeService.myEnrollments({
    memberId: req.user.member_id,
    userId: req.user.id,
    ip: req.ip
  }));
});

export const get = asyncHandler(async (req, res) => {
  const challenge = await challengeModel.findById(req.params.id, req.user.member_id);
  if (!challenge) throw notFound('Challenge not found');
  sendSuccess(res, challenge);
});

export const create = asyncHandler(async (req, res) => {
  const challenge = await challengeService.createChallenge({
    title: req.body.title,
    description: req.body.description,
    goalBooks: req.body.goal_books,
    durationDays: req.body.duration_days,
    startDate: req.body.start_date,
    reward: req.body.reward,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, challenge, 201);
});

export const enroll = asyncHandler(async (req, res) => {
  const enrollment = await challengeService.enrollInChallenge({
    challengeId: req.params.id,
    memberId: req.user.member_id,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, enrollment, 201);
});

export const certificate = asyncHandler(async (req, res) => {
  const result = await challengeService.issueCertificate({
    challengeId: req.params.id,
    memberId: req.user.member_id,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const update = asyncHandler(async (req, res) => {
  const challenge = await challengeService.updateChallenge({
    id: req.params.id,
    fields: {
      title: req.body.title,
      description: req.body.description,
      goal_books: req.body.goal_books,
      duration_days: req.body.duration_days,
      start_date: req.body.start_date,
      reward: req.body.reward,
      status: req.body.status
    },
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, challenge);
});
