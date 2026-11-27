import { withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import * as auditModel from '../models/inventory-audit.model.js';

export const MAX_SCAN_BATCH = 500;

const normalInt = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const normalBarcode = (value) => String(value ?? '').trim().toUpperCase();

/**
 * Pure comparison of physical shelf scans against database inventory rows.
 * No database or browser API is used, so this is safe to unit test.
 */
export function analyzeScanLines(scans, inventory) {
  const scanRows = (Array.isArray(scans) ? scans : []).map((scan, index) => ({
    index,
    id: scan?.id ?? scan?.scan_line_id ?? null,
    barcode: normalBarcode(scan?.barcode ?? scan?.raw_barcode),
    shelfId: normalInt(scan?.shelf_id ?? scan?.shelfId),
    categoryId: normalInt(scan?.category_id ?? scan?.categoryId),
    rfidTag: scan?.rfid_tag ? String(scan.rfid_tag).trim() : null
  })).filter((scan) => scan.barcode);

  const inventoryRows = (Array.isArray(inventory) ? inventory : []).map((row) => ({
    copyId: normalInt(row?.copy_id ?? row?.id),
    bookId: normalInt(row?.book_id),
    barcode: normalBarcode(row?.barcode),
    shelfId: normalInt(row?.shelf_id),
    categoryId: normalInt(row?.category_id),
    title: row?.title || null,
    status: row?.status || null
  })).filter((row) => row.barcode);

  const byBarcode = new Map();
  inventoryRows.forEach((row) => {
    if (!byBarcode.has(row.barcode)) byBarcode.set(row.barcode, []);
    byBarcode.get(row.barcode).push(row);
  });

  const findings = [];
  const observedCounts = new Map();
  const scannedLineIds = new Map();
  scanRows.forEach((scan) => {
    observedCounts.set(scan.barcode, (observedCounts.get(scan.barcode) || 0) + 1);
    if (scan.id !== null) {
      if (!scannedLineIds.has(scan.barcode)) scannedLineIds.set(scan.barcode, []);
      scannedLineIds.get(scan.barcode).push(scan.id);
    }
  });

  const pushFinding = (finding) => {
    findings.push({
      type: finding.type,
      key: finding.key,
      barcode: finding.barcode,
      copyId: finding.copyId ?? null,
      scanLineId: finding.scanLineId ?? null,
      severity: finding.severity || 'warning',
      expected: finding.expected || null,
      observed: finding.observed || null,
      details: finding.details || ''
    });
  };

  scanRows.forEach((scan) => {
    const candidates = byBarcode.get(scan.barcode) || [];
    const expected = candidates[0] || null;

    if (observedCounts.get(scan.barcode) > 1 &&
        scan.index === scanRows.findIndex((item) => item.barcode === scan.barcode)) {
      pushFinding({
        type: 'duplicate',
        key: `duplicate:${scan.barcode}`,
        barcode: scan.barcode,
        copyId: expected?.copyId ?? null,
        scanLineId: scan.id,
        severity: 'warning',
        expected: { occurrences: 1 },
        observed: { occurrences: observedCounts.get(scan.barcode), scanLineIds: scannedLineIds.get(scan.barcode) || [] },
        details: `Barcode ${scan.barcode} was scanned ${observedCounts.get(scan.barcode)} times.`
      });
    }

    if (!expected) {
      pushFinding({
        type: 'unrecognized',
        key: `unrecognized:${scan.barcode}:${scan.id ?? scan.index}`,
        barcode: scan.barcode,
        scanLineId: scan.id,
        severity: 'warning',
        expected: null,
        observed: { shelfId: scan.shelfId, categoryId: scan.categoryId },
        details: `Scanned barcode ${scan.barcode} is not in the catalogue.`
      });
      return;
    }

    if (scan.shelfId !== null && expected.shelfId !== null && scan.shelfId !== expected.shelfId) {
      pushFinding({
        type: 'misplaced',
        key: `misplaced:${expected.copyId ?? scan.barcode}`,
        barcode: scan.barcode,
        copyId: expected.copyId ?? null,
        scanLineId: scan.id,
        severity: 'warning',
        expected: { shelfId: expected.shelfId, title: expected.title },
        observed: { shelfId: scan.shelfId },
        details: `Copy found on shelf ${scan.shelfId} but catalogue expects shelf ${expected.shelfId}.`
      });
    }

    if (scan.categoryId !== null && expected.categoryId !== null && scan.categoryId !== expected.categoryId) {
      pushFinding({
        type: 'wrong_category',
        key: `wrong_category:${expected.copyId ?? scan.barcode}`,
        barcode: scan.barcode,
        copyId: expected.copyId ?? null,
        scanLineId: scan.id,
        severity: 'warning',
        expected: { categoryId: expected.categoryId, title: expected.title },
        observed: { categoryId: scan.categoryId },
        details: `Copy categorised as ${scan.categoryId} but catalogue expects ${expected.categoryId}.`
      });
    }
  });

  inventoryRows.forEach((row) => {
    if (!observedCounts.has(row.barcode)) {
      pushFinding({
        type: 'missing',
        key: `missing:${row.copyId ?? row.barcode}`,
        barcode: row.barcode,
        copyId: row.copyId ?? null,
        severity: 'critical',
        expected: { copyId: row.copyId, shelfId: row.shelfId, title: row.title },
        observed: null,
        details: `Catalogued copy ${row.barcode} was not scanned.`
      });
    }
  });

  const summary = {
    missing: 0,
    misplaced: 0,
    duplicate: 0,
    wrong_category: 0,
    unrecognized: 0,
    total: findings.length
  };
  findings.forEach((finding) => {
    if (Object.hasOwn(summary, finding.type)) summary[finding.type] += 1;
  });

  return {
    findings,
    summary,
    scannedCount: scanRows.length,
    inventoryCount: inventoryRows.length
  };
}

export async function listAudits({ filters = {}, pagination = {} } = {}) {
  const [rows, total] = await Promise.all([
    auditModel.listAudits(filters, pagination),
    auditModel.countAudits(filters)
  ]);
  return { rows, total };
}

export async function getAudit(id) {
  const audit = await auditModel.findAudit(id);
  if (!audit) throw notFound('Inventory audit not found');
  return audit;
}

export async function createAudit({ title, shelfId, notes, user, ip }) {
  const auditId = await withTransaction(async (connection) => {
    const id = await auditModel.insertAudit(connection, {
      title,
      shelf_id: shelfId,
      notes,
      created_by_user_id: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'INVENTORY_AUDIT_CREATED',
      entityType: 'inventory_audit',
      entityId: id,
      details: { title, shelfId: shelfId || null },
      ip
    });
    return id;
  });
  return getAudit(auditId);
}

export async function addScans({ auditId, scans, user, ip }) {
  if (!Array.isArray(scans) || scans.length === 0) {
    throw badRequest('scans must be a non-empty array');
  }
  if (scans.length > MAX_SCAN_BATCH) {
    throw badRequest(`A batch may contain at most ${MAX_SCAN_BATCH} scans`);
  }
  const cleaned = scans.map((scan) => {
    const barcode = String(scan?.barcode ?? '').trim();
    if (!barcode || barcode.length > 80) {
      throw badRequest('Every scan needs a barcode of at most 80 characters');
    }
    return {
      barcode,
      shelf_id: scan.shelf_id ?? null,
      category_id: scan.category_id ?? null,
      rfid_tag: scan.rfid_tag ?? null,
      raw_payload: scan.raw_payload ?? null,
      scanned_at: scan.scanned_at ?? null
    };
  });

  const added = await withTransaction(async (connection) => {
    const audit = await auditModel.findAudit(auditId, connection);
    if (!audit) throw notFound('Inventory audit not found');
    if (['verified', 'closed'].includes(audit.status)) {
      throw conflict('Scans cannot be added to a completed audit');
    }
    const now = toDbDateTime(new Date());
    const ids = await auditModel.insertScanLines(connection, auditId, cleaned, user.id);
    await auditModel.markStarted(connection, auditId, now);
    await logAudit({
      connection,
      userId: user.id,
      action: 'INVENTORY_SCANS_ADDED',
      entityType: 'inventory_audit',
      entityId: auditId,
      details: { count: ids.length },
      ip
    });
    return ids.length;
  });
  return { added, audit: await getAudit(auditId) };
}

export async function analyzeAudit({ auditId, user, ip }) {
  const result = await withTransaction(async (connection) => {
    const audit = await auditModel.findAudit(auditId, connection);
    if (!audit) throw notFound('Inventory audit not found');
    if (['verified', 'closed'].includes(audit.status)) {
      throw conflict('A completed audit must be reopened before re-analysis');
    }

    const [scans, inventory] = await Promise.all([
      auditModel.listScanLines(auditId, connection),
      auditModel.listInventory({ shelf_id: audit.shelf_id }, connection)
    ]);
    const analysis = analyzeScanLines(scans, inventory);
    for (const finding of analysis.findings) {
      await auditModel.upsertFinding(connection, { ...finding, audit_id: auditId });
    }
    await auditModel.markAnalyzed(connection, auditId, toDbDateTime(new Date()));
    await logAudit({
      connection,
      userId: user.id,
      action: 'INVENTORY_AUDIT_ANALYZED',
      entityType: 'inventory_audit',
      entityId: auditId,
      details: analysis.summary,
      ip
    });
    return analysis;
  });
  return { ...result, audit: await getAudit(auditId) };
}

export async function listFindings({ auditId, filters = {}, pagination = {} } = {}) {
  await getAudit(auditId);
  const [rows, total] = await Promise.all([
    auditModel.listFindings(auditId, filters, pagination),
    auditModel.countFindings(auditId, filters)
  ]);
  return { rows, total };
}

const VERIFY_STATUS = {
  confirm: 'confirmed',
  dismiss: 'dismissed',
  resolve: 'resolved'
};

export async function verifyFinding({ findingId, decision, notes, user, ip }) {
  const status = VERIFY_STATUS[decision];
  if (!status) throw badRequest('decision must be confirm, dismiss, or resolve');

  await withTransaction(async (connection) => {
    const finding = await auditModel.findFinding(findingId, connection);
    if (!finding) throw notFound('Inventory finding not found');
    const audit = await auditModel.findAudit(finding.audit_id, connection);
    if (['verified', 'closed'].includes(audit?.status)) {
      throw conflict('This audit is already complete');
    }
    await auditModel.updateFindingVerification(connection, findingId, {
      status,
      userId: user.id,
      notes,
      verifiedAt: toDbDateTime(new Date())
    });
    await auditModel.markVerifiedIfComplete(
      connection,
      finding.audit_id,
      user.id,
      toDbDateTime(new Date())
    );
    await logAudit({
      connection,
      userId: user.id,
      action: 'INVENTORY_FINDING_VERIFIED',
      entityType: 'inventory_finding',
      entityId: findingId,
      details: { decision, status, auditId: finding.audit_id },
      ip
    });
  });

  return auditModel.findFinding(findingId);
}

export async function reportRows(auditId) {
  await getAudit(auditId);
  return auditModel.listFindings(auditId, {}, { limit: 1000, offset: 0 });
}
