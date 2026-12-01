import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as groupService from '../services/group.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

export const list = asyncHandler(async (req, res) => {
  const groups = await groupService.listGroups(isStaff(req.user) ? null : req.user.id, req.user);
  sendSuccess(res, groups);
});

export const create = asyncHandler(async (req, res) => {
  const group = await groupService.createGroup({
    name: req.body.name,
    description: req.body.description,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, group, 201);
});

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await groupService.getGroup(req.params.id, req.user));
});

export const addMember = asyncHandler(async (req, res) => {
  const member = await groupService.addMember({
    groupId: req.params.id,
    identifier: req.body.identifier,
    actor: req.user,
    ip: req.ip
  });
  sendSuccess(res, member, 200, { message: 'Member added to group' });
});

export const removeMember = asyncHandler(async (req, res) => {
  const result = await groupService.removeMember({
    groupId: req.params.id,
    userId: req.params.userId,
    actor: req.user,
    ip: req.ip
  });
  sendSuccess(res, result, 200, { message: 'Member removed from group' });
});

export const createRequest = asyncHandler(async (req, res) => {
  const request = await groupService.createRequest({
    groupId: req.params.id,
    bookId: req.body.book_id,
    dueAt: req.body.due_at,
    actor: req.user,
    ip: req.ip
  });
  sendSuccess(res, request, 201);
});

export const dissolve = asyncHandler(async (req, res) => {
  const group = await groupService.dissolveGroup({ id: req.params.id, actor: req.user, ip: req.ip });
  sendSuccess(res, group, 200, { message: 'Group dissolved' });
});
