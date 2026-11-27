import { pool, queryOne } from '../db/pool.js';

export function listInstitutions(connection = pool) {
  return connection.execute(
    `SELECT id, code, name, type, country, status, created_at
       FROM institutions ORDER BY name ASC, id ASC`
  ).then(([rows]) => rows);
}

export function findInstitution(id, connection = pool) {
  return connection.execute(
    'SELECT id, code, name, type, status FROM institutions WHERE id = ? LIMIT 1',
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findInstitutionByCode(code, connection = pool) {
  return connection.execute('SELECT id, code FROM institutions WHERE code = ? LIMIT 1', [code])
    .then(([rows]) => rows[0] || null);
}

export function createInstitution(connection, data) {
  return connection.execute(
    'INSERT INTO institutions (code, name, type, country, status) VALUES (?, ?, ?, ?, ?)',
    [data.code, data.name, data.type || 'other', data.country || null, data.status || 'active']
  ).then(([result]) => result.insertId);
}

export function listBranches(filters = {}, connection = pool) {
  if (filters.institution_id) {
    return connection.execute(
      `SELECT b.id, b.institution_id, b.code, b.name, b.address, b.is_active, i.name AS institution_name
         FROM library_branches b JOIN institutions i ON i.id = b.institution_id
        WHERE b.institution_id = ? ORDER BY b.name ASC`,
      [filters.institution_id]
    ).then(([rows]) => rows);
  }
  return connection.execute(
    `SELECT b.id, b.institution_id, b.code, b.name, b.address, b.is_active, i.name AS institution_name
       FROM library_branches b JOIN institutions i ON i.id = b.institution_id
      ORDER BY i.name ASC, b.name ASC`
  ).then(([rows]) => rows);
}

export function findBranch(id, connection = pool) {
  return connection.execute(
    `SELECT b.id, b.institution_id, b.code, b.name, b.is_active, i.name AS institution_name, i.status AS institution_status
       FROM library_branches b JOIN institutions i ON i.id = b.institution_id
      WHERE b.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function firstActiveBranch(institutionId, connection = pool) {
  return connection.execute(
    'SELECT id, institution_id, name FROM library_branches WHERE institution_id = ? AND is_active = TRUE ORDER BY id ASC LIMIT 1',
    [institutionId]
  ).then(([rows]) => rows[0] || null);
}

export function createBranch(connection, data) {
  return connection.execute(
    'INSERT INTO library_branches (institution_id, code, name, address, is_active) VALUES (?, ?, ?, ?, TRUE)',
    [data.institutionId, data.code, data.name, data.address || null]
  ).then(([result]) => result.insertId);
}

export function listMemberships(connection = pool) {
  return connection.execute(
    `SELECT cm.id, cm.institution_id, i.name AS institution_name, cm.consortium_name, cm.membership_role,
            cm.primary_contact_user_id, cm.status, cm.joined_at, cm.expires_at
       FROM consortium_memberships cm JOIN institutions i ON i.id = cm.institution_id
      ORDER BY cm.consortium_name ASC, i.name ASC`
  ).then(([rows]) => rows);
}

export function findMembership(institutionId, consortiumName, connection = pool) {
  return connection.execute(
    `SELECT id, institution_id, consortium_name, status, expires_at
       FROM consortium_memberships WHERE institution_id = ? AND consortium_name = ? LIMIT 1`,
    [institutionId, consortiumName]
  ).then(([rows]) => rows[0] || null);
}

export function membershipsForInstitution(institutionId, connection = pool) {
  return connection.execute(
    `SELECT id, institution_id, consortium_name, status, expires_at
       FROM consortium_memberships WHERE institution_id = ?`,
    [institutionId]
  ).then(([rows]) => rows);
}

export function activeInstitutionForUser(userId, connection = pool) {
  return connection.execute(
    `SELECT DISTINCT cm.institution_id, i.name AS institution_name
       FROM consortium_memberships cm
       JOIN institutions i ON i.id = cm.institution_id AND i.status = 'active'
      WHERE cm.primary_contact_user_id = ? AND cm.status = 'active'
        AND (cm.expires_at IS NULL OR cm.expires_at >= CURRENT_DATE)
      ORDER BY cm.institution_id ASC`,
    [userId]
  ).then(([rows]) => rows[0] || null);
}

export function createMembership(connection, data) {
  return connection.execute(
    `INSERT INTO consortium_memberships
       (institution_id, consortium_name, membership_role, primary_contact_user_id, status, joined_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.institutionId,
      data.consortiumName,
      data.membershipRole || 'member',
      data.contactUserId || null,
      data.status || 'active',
      data.joinedAt || null,
      data.expiresAt || null
    ]
  ).then(([result]) => result.insertId);
}

export function listPolicies(filters = {}, connection = pool) {
  if (filters.institution_id) {
    return connection.execute(
      `SELECT p.id, p.institution_id, i.name AS institution_name, p.consortium_name, p.allowed_institution_id,
              p.max_loan_days, p.max_items, p.allows_transfers, p.requires_verification, p.status, p.created_at
         FROM lending_policies p JOIN institutions i ON i.id = p.institution_id
        WHERE p.institution_id = ? ORDER BY p.id DESC`,
      [filters.institution_id]
    ).then(([rows]) => rows);
  }
  return connection.execute(
    `SELECT p.id, p.institution_id, i.name AS institution_name, p.consortium_name, p.allowed_institution_id,
            p.max_loan_days, p.max_items, p.allows_transfers, p.requires_verification, p.status, p.created_at
       FROM lending_policies p JOIN institutions i ON i.id = p.institution_id
      ORDER BY p.id DESC`
  ).then(([rows]) => rows);
}

export function policiesForInstitution(institutionId, connection = pool) {
  return connection.execute(
    `SELECT id, institution_id, consortium_name, allowed_institution_id,
            max_loan_days, max_items, allows_transfers, requires_verification, status
       FROM lending_policies WHERE institution_id = ?`,
    [institutionId]
  ).then(([rows]) => rows);
}

export function createPolicy(connection, data) {
  return connection.execute(
    `INSERT INTO lending_policies
       (institution_id, consortium_name, allowed_institution_id, max_loan_days, max_items,
        allows_transfers, requires_verification, status, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.institutionId,
      data.consortiumName || null,
      data.allowedInstitutionId || null,
      data.maxLoanDays,
      data.maxItems,
      data.allowsTransfers === false ? 0 : 1,
      data.requiresVerification === false ? 0 : 1,
      data.status || 'active',
      data.createdBy
    ]
  ).then(([result]) => result.insertId);
}

export function findBook(id, connection = pool) {
  return connection.execute(
    'SELECT id, title, author, is_active, available_copies, total_copies FROM books WHERE id = ? LIMIT 1',
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findRequest(id, connection = pool) {
  return connection.execute(
    `SELECT r.id, r.book_id, b.title AS book_title, b.author AS book_author,
            r.owning_branch_id, ob.name AS owning_branch_name, ob.institution_id AS owning_institution_id,
            r.requesting_branch_id, rb.name AS requesting_branch_name, rb.institution_id AS requesting_institution_id,
            r.requesting_institution_id, r.requested_by_user_id, r.loan_period_days, r.status,
            r.due_at, r.decision_by_user_id, r.decision_at, r.decision_notes, r.returned_at,
            r.created_at, r.updated_at
       FROM resource_sharing_requests r
       JOIN books b ON b.id = r.book_id
       JOIN library_branches ob ON ob.id = r.owning_branch_id
       JOIN library_branches rb ON rb.id = r.requesting_branch_id
      WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listRequests(filters = {}, pagination = { limit: 20, offset: 0 }, connection = pool) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.requesting_institution_id) {
    where.push('r.requesting_institution_id = ?');
    params.push(filters.requesting_institution_id);
  }
  if (filters.owning_institution_id) {
    where.push('ob.institution_id = ?');
    params.push(filters.owning_institution_id);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM resource_sharing_requests r
                JOIN books b ON b.id = r.book_id
                JOIN library_branches ob ON ob.id = r.owning_branch_id
                JOIN library_branches rb ON rb.id = r.requesting_branch_id`;
  return connection.execute(
    `SELECT r.id, r.book_id, b.title AS book_title, r.owning_branch_id, ob.name AS owning_branch_name,
            ob.institution_id AS owning_institution_id, r.requesting_branch_id, rb.name AS requesting_branch_name,
            r.requesting_institution_id, r.loan_period_days, r.status, r.due_at, r.created_at
       ${from} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([result]) => result);
}

export function createRequest(connection, data) {
  return connection.execute(
    `INSERT INTO resource_sharing_requests
       (book_id, owning_branch_id, requesting_branch_id, requesting_institution_id,
        requested_by_user_id, loan_period_days, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    [
      data.bookId,
      data.owningBranchId,
      data.requestingBranchId,
      data.requesterInstitutionId,
      data.requestedBy,
      data.loanDays
    ]
  ).then(([result]) => result.insertId);
}

export function decideRequest(connection, id, data) {
  return connection.execute(
    `UPDATE resource_sharing_requests
        SET status = ?, decision_by_user_id = ?, decision_at = NOW(), decision_notes = ?
      WHERE id = ? AND status = 'pending'`,
    [data.status, data.decidedBy, data.notes || null, id]
  ).then(([result]) => result.affectedRows > 0);
}

export function findTransferForRequest(requestId, connection = pool) {
  return connection.execute(
    'SELECT id, request_id, status, sent_at, received_at, returned_at, tracking_code FROM resource_transfers WHERE request_id = ? LIMIT 1',
    [requestId]
  ).then(([rows]) => rows[0] || null);
}

export function createTransfer(connection, data) {
  return connection.execute(
    `INSERT INTO resource_transfers
       (request_id, from_branch_id, to_branch_id, tracking_code, status, handled_by_user_id)
     VALUES (?, ?, ?, ?, 'in_transit', ?)`,
    [data.requestId, data.fromBranchId, data.toBranchId, data.trackingCode || null, data.handledBy]
  ).then(([result]) => result.insertId);
}

export function markInTransit(connection, id, dueAt) {
  return connection.execute(
    "UPDATE resource_sharing_requests SET status = 'in_transit', due_at = ? WHERE id = ? AND status = 'approved'",
    [dueAt, id]
  ).then(([result]) => result.affectedRows > 0);
}

export function returnRequest(connection, id) {
  return connection.execute(
    `UPDATE resource_sharing_requests
        SET status = 'returned', returned_at = NOW()
      WHERE id = ? AND status IN ('in_transit', 'received')`,
    [id]
  ).then(([result]) => result.affectedRows > 0);
}

export function returnTransfer(connection, transferId) {
  return connection.execute(
    "UPDATE resource_transfers SET status = 'returned', returned_at = NOW() WHERE id = ?",
    [transferId]
  ).then(([result]) => result.affectedRows > 0);
}

export function userExists(id, connection = pool) {
  return connection.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [id])
    .then(([rows]) => Boolean(rows.length));
}

export async function countRequests(filters = {}, connection = pool) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.requesting_institution_id) {
    where.push('r.requesting_institution_id = ?');
    params.push(filters.requesting_institution_id);
  }
  if (filters.owning_institution_id) {
    where.push('ob.institution_id = ?');
    params.push(filters.owning_institution_id);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(
    `SELECT COUNT(*) AS total FROM resource_sharing_requests r
       JOIN library_branches ob ON ob.id = r.owning_branch_id
       JOIN library_branches rb ON rb.id = r.requesting_branch_id ${clause}`,
    params
  );
  return Number(row?.total || 0);
}
