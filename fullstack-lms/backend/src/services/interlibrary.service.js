import { pool, withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { evaluateSharingPolicy } from '../utils/citations.js';
import { isStaffRole } from '../middleware/roles.js';
import * as interlibraryModel from '../models/interlibrary.model.js';

// Re-exported for callers; the implementation is a pure, dependency-free helper.
export { evaluateSharingPolicy };

function policyError(result) {
  if (['invalid_institutions', 'invalid_loan_period', 'invalid_item_count', 'invalid_date'].includes(result.reason)) {
    const error = badRequest('Invalid resource sharing request');
    error.details = result;
    return error;
  }
  const error = forbidden('Resource sharing policy denied');
  error.details = result;
  return error;
}

async function assertCanManageBranch(user, branchId, connection = pool) {
  if (isStaffRole(user.role)) return;
  const branch = await interlibraryModel.findBranch(branchId, connection);
  if (!branch) throw notFound('Library branch not found');
  const userInstitution = await interlibraryModel.activeInstitutionForUser(user.id, connection);
  if (!userInstitution || Number(userInstitution.institution_id) !== Number(branch.institution_id)) {
    throw forbidden('You cannot manage requests for this institution');
  }
}

export function listInstitutions() {
  return interlibraryModel.listInstitutions();
}

export function createInstitution({ code, name, type, country, status, userId, ip = null }) {
  return withTransaction(async (connection) => {
    if (await interlibraryModel.findInstitutionByCode(code, connection)) throw conflict('Institution code already exists');
    const id = await interlibraryModel.createInstitution(connection, { code, name, type, country, status });
    await logAudit({
      connection,
      userId,
      action: 'INSTITUTION_CREATED',
      entityType: 'institution',
      entityId: id,
      details: { code, name },
      ip
    });
    return interlibraryModel.findInstitution(id, connection);
  });
}

export function listBranches(filters) {
  return interlibraryModel.listBranches(filters);
}

export function createBranch({ institutionId, code, name, address }, user, ip = null) {
  return withTransaction(async (connection) => {
    const institution = await interlibraryModel.findInstitution(institutionId, connection);
    if (!institution || institution.status !== 'active') throw notFound('Active institution not found');
    const existing = await connection.execute(
      'SELECT id FROM library_branches WHERE institution_id = ? AND code = ? LIMIT 1',
      [institutionId, code]
    );
    if (existing[0].length) throw conflict('Branch code already exists for this institution');
    const id = await interlibraryModel.createBranch(connection, { institutionId, code, name, address });
    await logAudit({
      connection,
      userId: user.id,
      action: 'LIBRARY_BRANCH_CREATED',
      entityType: 'library_branch',
      entityId: id,
      details: { institutionId, code, name },
      ip
    });
    return interlibraryModel.findBranch(id, connection);
  });
}

export function listMemberships() {
  return interlibraryModel.listMemberships();
}

export function createMembership(data, user, ip = null) {
  return withTransaction(async (connection) => {
    const institution = await interlibraryModel.findInstitution(data.institutionId, connection);
    if (!institution) throw notFound('Institution not found');
    if (await interlibraryModel.findMembership(data.institutionId, data.consortiumName, connection)) {
      throw conflict('Institution is already a member of this consortium');
    }
    if (data.contactUserId && !await interlibraryModel.userExists(data.contactUserId, connection)) {
      throw notFound('Contact user not found');
    }
    if (data.expiresAt && new Date(data.expiresAt) < new Date(data.joinedAt || Date.now())) {
      throw badRequest('expires_at must be after joined_at');
    }
    const id = await interlibraryModel.createMembership(connection, data);
    await logAudit({
      connection,
      userId: user.id,
      action: 'CONSORTIUM_MEMBERSHIP_CREATED',
      entityType: 'consortium_membership',
      entityId: id,
      details: {
        institutionId: data.institutionId,
        consortiumName: data.consortiumName,
        contactUserId: data.contactUserId || null
      },
      ip
    });
    return connection.execute(
      `SELECT cm.id, cm.institution_id, i.name AS institution_name, cm.consortium_name,
              cm.membership_role, cm.primary_contact_user_id, cm.status, cm.joined_at, cm.expires_at
         FROM consortium_memberships cm JOIN institutions i ON i.id = cm.institution_id
        WHERE cm.id = ? LIMIT 1`,
      [id]
    ).then(([rows]) => rows[0] || null);
  });
}

export function listPolicies(filters) {
  return interlibraryModel.listPolicies(filters);
}

export function createPolicy(data, user, ip = null) {
  return withTransaction(async (connection) => {
    const institution = await interlibraryModel.findInstitution(data.institutionId, connection);
    if (!institution || institution.status !== 'active') throw notFound('Active institution not found');
    if (!data.consortiumName && !data.allowedInstitutionId) {
      throw badRequest('Provide consortium_name or allowed_institution_id');
    }
    if (data.allowedInstitutionId) {
      const allowed = await interlibraryModel.findInstitution(data.allowedInstitutionId, connection);
      if (!allowed || allowed.status !== 'active') throw notFound('Active allowed institution not found');
      if (Number(allowed.id) === Number(data.institutionId)) throw badRequest('A policy cannot target its own institution');
    }
    const id = await interlibraryModel.createPolicy(connection, { ...data, createdBy: user.id });
    await logAudit({
      connection,
      userId: user.id,
      action: 'LENDING_POLICY_CREATED',
      entityType: 'lending_policy',
      entityId: id,
      details: {
        institutionId: data.institutionId,
        consortiumName: data.consortiumName || null,
        maxLoanDays: data.maxLoanDays,
        maxItems: data.maxItems
      },
      ip
    });
    return connection.execute(
      `SELECT p.id, p.institution_id, i.name AS institution_name, p.consortium_name, p.allowed_institution_id,
              p.max_loan_days, p.max_items, p.allows_transfers, p.requires_verification, p.status, p.created_at
         FROM lending_policies p JOIN institutions i ON i.id = p.institution_id
        WHERE p.id = ? LIMIT 1`,
      [id]
    ).then(([rows]) => rows[0] || null);
  });
}

export async function listRequests(filters, user, pagination) {
  const safeFilters = { status: filters.status };
  if (isStaffRole(user.role)) {
    if (filters.requesting_institution_id) safeFilters.requesting_institution_id = filters.requesting_institution_id;
    if (filters.owning_institution_id) safeFilters.owning_institution_id = filters.owning_institution_id;
  } else {
    const institution = await interlibraryModel.activeInstitutionForUser(user.id);
    if (!institution) return { rows: [], total: 0 };
    safeFilters.requesting_institution_id = institution.institution_id;
  }
  const [rows, total] = await Promise.all([
    interlibraryModel.listRequests(safeFilters, pagination),
    interlibraryModel.countRequests(safeFilters)
  ]);
  return { rows, total };
}

export function createRequest(data, user, ip = null) {
  return withTransaction(async (connection) => {
    const staff = isStaffRole(user.role);
    const userInstitution = await interlibraryModel.activeInstitutionForUser(user.id, connection);
    if (!staff && !userInstitution) {
      throw forbidden('You are not linked to an active participating library');
    }

    let requestingBranchId = data.requestingBranchId;
    if (!requestingBranchId) {
      const branch = await interlibraryModel.firstActiveBranch(userInstitution?.institution_id, connection);
      if (!branch) throw badRequest('Provide requesting_branch_id');
      requestingBranchId = branch.id;
    }
    const requestingBranch = await interlibraryModel.findBranch(requestingBranchId, connection);
    if (!requestingBranch || !requestingBranch.is_active || requestingBranch.institution_status !== 'active') {
      throw notFound('Active requesting branch not found');
    }
    const requestingInstitutionId = Number(requestingBranch.institution_id);
    if (!staff && Number(userInstitution.institution_id) !== requestingInstitutionId) {
      throw forbidden('You can only request from your own institution');
    }

    const owningBranch = await interlibraryModel.findBranch(data.owningBranchId, connection);
    if (!owningBranch || !owningBranch.is_active || owningBranch.institution_status !== 'active') {
      throw notFound('Active owning branch not found');
    }
    const owningInstitutionId = Number(owningBranch.institution_id);
    if (owningInstitutionId === requestingInstitutionId) {
      throw badRequest('Choose a branch at another institution');
    }

    const book = await interlibraryModel.findBook(data.bookId, connection);
    if (!book || !book.is_active) throw notFound('Active book not found');

    const [policies, ownerMemberships, requesterMemberships] = await Promise.all([
      interlibraryModel.policiesForInstitution(owningInstitutionId, connection),
      interlibraryModel.membershipsForInstitution(owningInstitutionId, connection),
      interlibraryModel.membershipsForInstitution(requestingInstitutionId, connection)
    ]);
    const decision = evaluateSharingPolicy({
      policies,
      memberships: [...ownerMemberships, ...requesterMemberships],
      ownerInstitutionId,
      requesterInstitutionId,
      loanDays: data.loanDays,
      items: 1
    });
    if (!decision.allowed) throw policyError(decision);

    const id = await interlibraryModel.createRequest(connection, {
      bookId: data.bookId,
      owningBranchId: data.owningBranchId,
      requestingBranchId,
      requesterInstitutionId: requestingInstitutionId,
      requestedBy: user.id,
      loanDays: data.loanDays
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'SHARING_REQUEST_CREATED',
      entityType: 'resource_sharing_request',
      entityId: id,
      details: {
        bookId: data.bookId,
        owningBranchId: data.owningBranchId,
        requestingBranchId,
        loanDays: data.loanDays,
        policyId: decision.policy_id
      },
      ip
    });
    return interlibraryModel.findRequest(id, connection);
  });
}

export function decideRequest({ id, decision, notes }, user, ip = null) {
  if (!['approved', 'rejected'].includes(decision)) throw badRequest('decision must be approved or rejected');
  return withTransaction(async (connection) => {
    const request = await interlibraryModel.findRequest(id, connection);
    if (!request) throw notFound('Sharing request not found');
    if (request.status !== 'pending') throw conflict('Only pending requests can be decided');
    await assertCanManageBranch(user, request.owning_branch_id, connection);

    const updated = await interlibraryModel.decideRequest(connection, id, {
      status: decision,
      decidedBy: user.id,
      notes
    });
    if (!updated) throw conflict('Request was already decided');
    await logAudit({
      connection,
      userId: user.id,
      action: 'SHARING_REQUEST_DECIDED',
      entityType: 'resource_sharing_request',
      entityId: id,
      details: { decision, notes: notes || null },
      ip
    });
    return interlibraryModel.findRequest(id, connection);
  });
}

export function transferRequest({ id, trackingCode }, user, ip = null) {
  return withTransaction(async (connection) => {
    const request = await interlibraryModel.findRequest(id, connection);
    if (!request) throw notFound('Sharing request not found');
    if (request.status !== 'approved') throw conflict('Only approved requests can be transferred');
    if (await interlibraryModel.findTransferForRequest(id, connection)) throw conflict('Request was already transferred');
    await assertCanManageBranch(user, request.owning_branch_id, connection);

    const owningInstitutionId = Number(request.owning_institution_id);
    const requestingInstitutionId = Number(request.requesting_institution_id);
    const [policies, ownerMemberships, requesterMemberships] = await Promise.all([
      interlibraryModel.policiesForInstitution(owningInstitutionId, connection),
      interlibraryModel.membershipsForInstitution(owningInstitutionId, connection),
      interlibraryModel.membershipsForInstitution(requestingInstitutionId, connection)
    ]);
    const decision = evaluateSharingPolicy({
      policies,
      memberships: [...ownerMemberships, ...requesterMemberships],
      ownerInstitutionId,
      requesterInstitutionId,
      loanDays: request.loan_period_days,
      wantsTransfer: true
    });
    if (!decision.allowed) throw policyError(decision);

    const transferId = await interlibraryModel.createTransfer(connection, {
      requestId: id,
      fromBranchId: request.owning_branch_id,
      toBranchId: request.requesting_branch_id,
      trackingCode,
      handledBy: user.id
    });
    const dueAt = new Date(Date.now() + decision.effective_loan_days * 24 * 60 * 60 * 1000);
    await interlibraryModel.markInTransit(connection, id, dueAt);
    await logAudit({
      connection,
      userId: user.id,
      action: 'SHARING_RESOURCE_TRANSFERRED',
      entityType: 'resource_transfer',
      entityId: transferId,
      details: { requestId: id, dueAt, policyId: decision.policy_id },
      ip
    });
    return interlibraryModel.findRequest(id, connection);
  });
}

export function returnRequest({ id }, user, ip = null) {
  return withTransaction(async (connection) => {
    const request = await interlibraryModel.findRequest(id, connection);
    if (!request) throw notFound('Sharing request not found');
    if (!['in_transit', 'received'].includes(request.status)) {
      throw conflict('Only transferred resources can be returned');
    }
    await assertCanManageBranch(user, request.owning_branch_id, connection);
    const transfer = await interlibraryModel.findTransferForRequest(id, connection);
    if (!transfer) throw notFound('Transfer record not found');
    await interlibraryModel.returnRequest(connection, id);
    await interlibraryModel.returnTransfer(connection, transfer.id);
    await logAudit({
      connection,
      userId: user.id,
      action: 'SHARING_RESOURCE_RETURNED',
      entityType: 'resource_sharing_request',
      entityId: id,
      details: { transferId: transfer.id },
      ip
    });
    return interlibraryModel.findRequest(id, connection);
  });
}
