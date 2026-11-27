import { pool, query, queryOne } from '../db/pool.js';

const AUDIT_SELECT = `a.id, a.title, a.shelf_id, a.status, a.notes, a.created_by_user_id,
  a.started_at, a.analyzed_at, a.verified_by_user_id, a.verified_at, a.created_at, a.updated_at,
  s.name AS shelf_name, s.code AS shelf_code,
  cu.name AS creator_name, vu.name AS verifier_name,
  (SELECT COUNT(*) FROM inventory_scan_lines sl WHERE sl.audit_id = a.id) AS scan_count,
  (SELECT COUNT(*) FROM inventory_findings f WHERE f.audit_id = a.id) AS finding_count,
  (SELECT COUNT(*) FROM inventory_findings f WHERE f.audit_id = a.id AND f.status = 'open') AS open_finding_count`;

const AUDIT_JOINS = `FROM inventory_audits a
  LEFT JOIN shelves s ON s.id = a.shelf_id
  LEFT JOIN users cu ON cu.id = a.created_by_user_id
  LEFT JOIN users vu ON vu.id = a.verified_by_user_id`;

const FINDING_SELECT = `f.id, f.audit_id, f.scan_line_id, f.copy_id, f.finding_key,
  f.finding_type, f.severity, f.expected, f.observed, f.details, f.status,
  f.verified_by_user_id, f.verified_at, f.verification_notes, f.created_at, f.updated_at,
  bc.barcode, b.title AS book_title, s.name AS shelf_name,
  vu.name AS verified_by_name`;

const FINDING_JOINS = `FROM inventory_findings f
  LEFT JOIN book_copies bc ON bc.id = f.copy_id
  LEFT JOIN books b ON b.id = bc.book_id
  LEFT JOIN shelves s ON s.id = b.shelf_id
  LEFT JOIN users vu ON vu.id = f.verified_by_user_id`;

function auditFilters(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('a.status = ?');
    params.push(filters.status);
  }
  if (filters.shelf_id) {
    where.push('a.shelf_id = ?');
    params.push(filters.shelf_id);
  }
  if (filters.q) {
    where.push('(a.title LIKE ? OR s.name LIKE ? OR s.code LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listAudits(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = auditFilters(filters);
  return query(
    `SELECT ${AUDIT_SELECT} ${AUDIT_JOINS} ${clause}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countAudits(filters = {}) {
  const { clause, params } = auditFilters(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${AUDIT_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findAudit(id, connection = pool) {
  return connection.execute(
    `SELECT ${AUDIT_SELECT} ${AUDIT_JOINS} WHERE a.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function insertAudit(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO inventory_audits (title, shelf_id, status, notes, created_by_user_id)
     VALUES (?, ?, 'draft', ?, ?)`,
    [data.title, data.shelf_id || null, data.notes || null, data.created_by_user_id]
  );
  return result.insertId;
}

export async function markStarted(connection, id, startedAt) {
  await connection.execute(
    `UPDATE inventory_audits
        SET status = CASE WHEN status = 'draft' THEN 'in_progress' ELSE status END,
            started_at = COALESCE(started_at, ?)
      WHERE id = ?`,
    [startedAt, id]
  );
}

export async function markAnalyzed(connection, id, analyzedAt) {
  await connection.execute(
    `UPDATE inventory_audits
        SET status = 'analyzed', analyzed_at = ?,
            verified_by_user_id = NULL, verified_at = NULL
      WHERE id = ?`,
    [analyzedAt, id]
  );
}

export async function markVerifiedIfComplete(connection, id, userId, verifiedAt) {
  const [result] = await connection.execute(
    `UPDATE inventory_audits
        SET status = 'verified', verified_by_user_id = ?, verified_at = ?
      WHERE id = ?
        AND NOT EXISTS (
          SELECT 1 FROM inventory_findings f
           WHERE f.audit_id = ? AND f.status = 'open'
        )`,
    [userId, verifiedAt, id, id]
  );
  return result.affectedRows > 0;
}

export async function insertScanLines(connection, auditId, scans, userId) {
  const inserted = [];
  for (const scan of scans) {
    const [result] = await connection.execute(
      `INSERT INTO inventory_scan_lines
         (audit_id, barcode, shelf_id, category_id, rfid_tag, raw_payload, scanned_by_user_id, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
      [
        auditId,
        scan.barcode,
        scan.shelf_id || null,
        scan.category_id || null,
        scan.rfid_tag || null,
        scan.raw_payload || null,
        userId,
        scan.scanned_at || null
      ]
    );
    inserted.push(result.insertId);
  }
  return inserted;
}

export function listScanLines(auditId, connection = pool) {
  return connection.execute(
    `SELECT id, audit_id, barcode, shelf_id, category_id, rfid_tag, raw_payload,
            scanned_by_user_id, scanned_at
       FROM inventory_scan_lines
      WHERE audit_id = ?
      ORDER BY scanned_at ASC, id ASC`,
    [auditId]
  ).then(([rows]) => rows);
}

export function listInventory(scope = {}, connection = pool) {
  // Only copies that should physically be on a shelf are expected. Issued and
  // lost copies are deliberately excluded so they are not reported as missing.
  const where = ["b.is_active = TRUE", "bc.status IN ('available', 'reserved', 'damaged')"];
  const params = [];
  if (scope.shelf_id) {
    where.push('b.shelf_id = ?');
    params.push(scope.shelf_id);
  }
  if (scope.category_id) {
    where.push('b.category_id = ?');
    params.push(scope.category_id);
  }
  return connection.execute(
    `SELECT bc.id AS copy_id, bc.book_id, bc.barcode, bc.status,
            bc.shelf_row, bc.shelf_level, bc.condition_grade,
            b.title, b.shelf_id, b.category_id, b.is_active AS book_is_active
       FROM book_copies bc
       JOIN books b ON b.id = bc.book_id
      WHERE ${where.join(' AND ')}
      ORDER BY bc.barcode`,
    params
  ).then(([rows]) => rows);
}

export async function upsertFinding(connection, finding) {
  const [result] = await connection.execute(
    `INSERT INTO inventory_findings
       (audit_id, scan_line_id, copy_id, finding_key, finding_type, severity,
        expected, observed, details, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')
     ON DUPLICATE KEY UPDATE
       finding_type = VALUES(finding_type),
       severity = VALUES(severity),
       expected = VALUES(expected),
       observed = VALUES(observed),
       details = VALUES(details)`,
    [
      finding.audit_id,
      finding.scan_line_id || null,
      finding.copy_id || null,
      finding.finding_key,
      finding.finding_type,
      finding.severity,
      finding.expected ? JSON.stringify(finding.expected) : null,
      finding.observed ? JSON.stringify(finding.observed) : null,
      finding.details || null
    ]
  );
  return result.insertId;
}

export async function listFindings(auditId, filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = ['f.audit_id = ?'];
  const params = [auditId];
  if (filters.status) {
    where.push('f.status = ?');
    params.push(filters.status);
  }
  if (filters.finding_type) {
    where.push('f.finding_type = ?');
    params.push(filters.finding_type);
  }
  return query(
    `SELECT ${FINDING_SELECT} ${FINDING_JOINS}
      WHERE ${where.join(' AND ')}
      ORDER BY FIELD(f.status, 'open', 'confirmed', 'resolved', 'dismissed'), f.id
      LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countFindings(auditId, filters = {}) {
  const where = ['f.audit_id = ?'];
  const params = [auditId];
  if (filters.status) {
    where.push('f.status = ?');
    params.push(filters.status);
  }
  if (filters.finding_type) {
    where.push('f.finding_type = ?');
    params.push(filters.finding_type);
  }
  const row = await queryOne(
    `SELECT COUNT(*) AS total FROM inventory_findings f WHERE ${where.join(' AND ')}`,
    params
  );
  return Number(row?.total || 0);
}

export function findFinding(id, connection = pool) {
  return connection.execute(
    `SELECT ${FINDING_SELECT} ${FINDING_JOINS} WHERE f.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function updateFindingVerification(connection, id, { status, userId, notes, verifiedAt }) {
  const [result] = await connection.execute(
    `UPDATE inventory_findings
        SET status = ?, verified_by_user_id = ?, verified_at = ?, verification_notes = ?
      WHERE id = ?`,
    [status, userId, verifiedAt, notes || null, id]
  );
  return result.affectedRows > 0;
}
