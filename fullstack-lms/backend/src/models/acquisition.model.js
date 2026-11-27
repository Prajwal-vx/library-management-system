import { pool, query, queryOne } from '../db/pool.js';

const REQUEST_SELECT = `ar.id, ar.request_id, ar.suggested_by_user_id, ar.member_id,
  ar.title, ar.author, ar.isbn, ar.publisher, ar.reason, ar.estimated_price, ar.quantity,
  ar.budget_id, ar.status, ar.review_notes, ar.reviewed_by_user_id, ar.reviewed_at,
  ar.approved_by_user_id, ar.approved_at, ar.catalog_book_id, ar.created_at, ar.updated_at,
  u.name AS suggested_by_name, m.membership_no,
  ab.fiscal_year, ab.scope_name AS budget_scope,
  b.title AS catalog_title`;

const REQUEST_JOINS = `FROM acquisition_requests ar
  LEFT JOIN users u ON u.id = ar.suggested_by_user_id
  LEFT JOIN members m ON m.id = ar.member_id
  LEFT JOIN acquisition_budgets ab ON ab.id = ar.budget_id
  LEFT JOIN books b ON b.id = ar.catalog_book_id`;

function like(value) {
  return `%${String(value)}%`;
}

function requestWhere(filters = {}, options = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('ar.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(ar.title LIKE ? OR ar.author LIKE ? OR ar.isbn LIKE ?)');
    params.push(like(filters.q), like(filters.q), like(filters.q));
  }
  if (filters.isbn) {
    clauses.push('ar.isbn = ?');
    params.push(filters.isbn);
  }
  if (options.suggestedByUserId) {
    clauses.push('ar.suggested_by_user_id = ?');
    params.push(options.suggestedByUserId);
  }
  return {
    clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

export async function listRequests(filters = {}, pagination = { limit: 20, offset: 0 }, options = {}) {
  const { clause, params } = requestWhere(filters, options);
  return query(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} ${clause}
      ORDER BY ar.created_at DESC, ar.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countRequests(filters = {}, options = {}) {
  const { clause, params } = requestWhere(filters, options);
  const row = await queryOne(`SELECT COUNT(*) AS total ${REQUEST_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findRequestById(id, connection = pool) {
  return connection
    .execute(`SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} WHERE ar.id = ? LIMIT 1`, [id])
    .then(([rows]) => rows[0] || null);
}

export async function createRequest(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO acquisition_requests
       (request_id, suggested_by_user_id, member_id, title, author, isbn, publisher,
        reason, estimated_price, quantity, budget_id, status, review_notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.requestId || null,
      data.suggestedByUserId,
      data.memberId || null,
      data.title,
      data.author || null,
      data.isbn || null,
      data.publisher || null,
      data.reason || null,
      data.estimatedPrice || null,
      data.quantity || 1,
      data.budgetId || null,
      data.status || 'pending',
      data.reviewNotes || null
    ]
  );
  return result.insertId;
}

export async function setRequestReview(connection, id, { status, notes, reviewerId }) {
  await connection.execute(
    `UPDATE acquisition_requests
        SET status = ?, review_notes = ?, reviewed_by_user_id = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
    [status, notes || null, reviewerId || null, id]
  );
}

export async function approveRequest(connection, id, { approverId, budgetId }) {
  await connection.execute(
    `UPDATE acquisition_requests
        SET status = 'approved', approved_by_user_id = ?, approved_at = CURRENT_TIMESTAMP,
            budget_id = COALESCE(?, budget_id)
      WHERE id = ?`,
    [approverId, budgetId || null, id]
  );
}

export async function setRequestStatus(connection, id, status) {
  await connection.execute('UPDATE acquisition_requests SET status = ? WHERE id = ?', [status, id]);
}

export async function linkCatalogBook(connection, id, bookId) {
  await connection.execute('UPDATE acquisition_requests SET catalog_book_id = ? WHERE id = ?', [bookId, id]);
}

export async function duplicateIsbnExists(connection, isbn, excludeId = null) {
  if (!isbn) return false;
  const [rows] = await connection.execute(
    `SELECT 1 AS found FROM books WHERE isbn = ?
      UNION ALL
     SELECT 1 AS found FROM acquisition_requests
      WHERE isbn = ? AND id <> ? AND status NOT IN ('rejected', 'cancelled')
      LIMIT 1`,
    [isbn, isbn, excludeId || 0]
  );
  return rows.length > 0;
}

export async function findBookByIsbn(isbn, connection = pool, lock = false) {
  if (!isbn) return null;
  const [rows] = await connection.execute(
    `SELECT id, title, author, isbn, total_copies FROM books WHERE isbn = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [isbn]
  );
  return rows[0] || null;
}

export function listSuppliers(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const clauses = [];
  const params = [];
  if (filters.q) {
    clauses.push('(name LIKE ? OR contact_name LIKE ? OR email LIKE ?)');
    params.push(like(filters.q), like(filters.q), like(filters.q));
  }
  if (filters.active === 'true' || filters.active === true || filters.active === '1') {
    clauses.push('is_active = 1');
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT id, name, contact_name, email, phone, address, payment_terms, notes, is_active,
            created_at, updated_at
       FROM suppliers ${where} ORDER BY name LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countSuppliers(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.q) {
    clauses.push('(name LIKE ? OR contact_name LIKE ? OR email LIKE ?)');
    params.push(like(filters.q), like(filters.q), like(filters.q));
  }
  if (filters.active === 'true' || filters.active === true || filters.active === '1') {
    clauses.push('is_active = 1');
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total FROM suppliers ${where}`, params);
  return Number(row?.total || 0);
}

export function findSupplierById(id, connection = pool) {
  return connection
    .execute(
      `SELECT id, name, contact_name, email, phone, address, payment_terms, notes, is_active,
              created_at, updated_at
         FROM suppliers WHERE id = ? LIMIT 1`,
      [id]
    )
    .then(([rows]) => rows[0] || null);
}

export async function createSupplier(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO suppliers (name, contact_name, email, phone, address, payment_terms, notes, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name,
      data.contactName || null,
      data.email || null,
      data.phone || null,
      data.address || null,
      data.paymentTerms || null,
      data.notes || null,
      data.isActive === false ? 0 : 1
    ]
  );
  return result.insertId;
}

export async function listBudgets(pagination = { limit: 20, offset: 0 }, filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.fiscal_year) {
    clauses.push('fiscal_year = ?');
    params.push(filters.fiscal_year);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT id, fiscal_year, scope_name, allocated_amount, spent_amount, committed_amount,
            (allocated_amount - spent_amount - committed_amount) AS remaining_amount,
            notes, created_by_user_id, created_at, updated_at
       FROM acquisition_budgets ${where}
      ORDER BY fiscal_year DESC, scope_name LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countBudgets(filters = {}) {
  const params = [];
  let where = '';
  if (filters.fiscal_year) {
    where = 'WHERE fiscal_year = ?';
    params.push(filters.fiscal_year);
  }
  const row = await queryOne(`SELECT COUNT(*) AS total FROM acquisition_budgets ${where}`, params);
  return Number(row?.total || 0);
}

export function findBudgetById(id, connection = pool) {
  return connection
    .execute(
      `SELECT id, fiscal_year, scope_name, allocated_amount, spent_amount, committed_amount,
              (allocated_amount - spent_amount - committed_amount) AS remaining_amount,
              notes, created_by_user_id, created_at, updated_at
         FROM acquisition_budgets WHERE id = ? LIMIT 1`,
      [id]
    )
    .then(([rows]) => rows[0] || null);
}

export async function createBudget(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO acquisition_budgets (fiscal_year, scope_name, allocated_amount, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?)`,
    [data.fiscalYear, data.scopeName || 'general', data.allocatedAmount, data.notes || null, data.createdByUserId]
  );
  return result.insertId;
}

export async function adjustBudget(connection, id, { spentDelta = 0, committedDelta = 0 }) {
  await connection.execute(
    `UPDATE acquisition_budgets
        SET spent_amount = GREATEST(spent_amount + ?, 0),
            committed_amount = GREATEST(committed_amount + ?, 0)
      WHERE id = ?`,
    [spentDelta, committedDelta, id]
  );
}

const PO_SELECT = `po.id, po.po_number, po.supplier_id, po.budget_id, po.acquisition_request_id,
  po.status, po.ordered_at, po.expected_at, po.total_amount, po.notes,
  po.created_by_user_id, po.created_at, po.updated_at,
  s.name AS supplier_name, ab.fiscal_year, ab.scope_name AS budget_scope,
  ar.title AS request_title, ar.isbn AS request_isbn`;

const PO_JOINS = `FROM purchase_orders po
  LEFT JOIN suppliers s ON s.id = po.supplier_id
  LEFT JOIN acquisition_budgets ab ON ab.id = po.budget_id
  LEFT JOIN acquisition_requests ar ON ar.id = po.acquisition_request_id`;

export async function listPurchaseOrders(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('po.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(po.po_number LIKE ? OR s.name LIKE ?)');
    params.push(like(filters.q), like(filters.q));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT ${PO_SELECT}, (SELECT COUNT(*) FROM purchase_order_items poi WHERE poi.purchase_order_id = po.id) AS item_count
       ${PO_JOINS} ${where}
      ORDER BY po.created_at DESC, po.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countPurchaseOrders(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('po.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(po.po_number LIKE ? OR s.name LIKE ?)');
    params.push(like(filters.q), like(filters.q));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${PO_JOINS} ${where}`, params);
  return Number(row?.total || 0);
}

export function findPurchaseOrderById(id, connection = pool) {
  return connection
    .execute(`SELECT ${PO_SELECT} ${PO_JOINS} WHERE po.id = ? LIMIT 1`, [id])
    .then(([rows]) => rows[0] || null);
}

export async function createPurchaseOrder(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO purchase_orders
       (po_number, supplier_id, budget_id, acquisition_request_id, status, ordered_at,
        expected_at, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.poNumber,
      data.supplierId,
      data.budgetId || null,
      data.acquisitionRequestId || null,
      data.status || 'draft',
      data.orderedAt || null,
      data.expectedAt || null,
      data.notes || null,
      data.createdByUserId
    ]
  );
  return result.insertId;
}

export async function createPurchaseOrderItem(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO purchase_order_items
       (purchase_order_id, acquisition_request_id, title, author, isbn, quantity, unit_price)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.purchaseOrderId,
      data.acquisitionRequestId || null,
      data.title,
      data.author || null,
      data.isbn || null,
      data.quantity,
      data.unitPrice || null
    ]
  );
  return result.insertId;
}

export function listPurchaseOrderItems(poId, connection = pool) {
  return connection
    .execute(
      `SELECT id, purchase_order_id, acquisition_request_id, title, author, isbn,
              quantity, unit_price, received_quantity, created_at, updated_at
         FROM purchase_order_items WHERE purchase_order_id = ? ORDER BY id`,
      [poId]
    )
    .then(([rows]) => rows);
}

export function findPurchaseOrderItemById(id, connection = pool) {
  return connection
    .execute(
      `SELECT id, purchase_order_id, acquisition_request_id, title, author, isbn,
              quantity, unit_price, received_quantity
         FROM purchase_order_items WHERE id = ? LIMIT 1`,
      [id]
    )
    .then(([rows]) => rows[0] || null);
}

export async function markItemReceived(connection, itemId, quantity) {
  await connection.execute(
    `UPDATE purchase_order_items
        SET received_quantity = LEAST(received_quantity + ?, quantity)
      WHERE id = ?`,
    [quantity, itemId]
  );
}

export async function refreshPurchaseOrderTotal(connection, poId) {
  await connection.execute(
    `UPDATE purchase_orders po
        SET total_amount = COALESCE(
              (SELECT SUM(COALESCE(poi.unit_price, 0) * poi.quantity)
                 FROM purchase_order_items poi WHERE poi.purchase_order_id = po.id), 0)
      WHERE po.id = ?`,
    [poId]
  );
}

export async function setPurchaseOrderStatus(connection, poId, status) {
  await connection.execute('UPDATE purchase_orders SET status = ? WHERE id = ?', [status, poId]);
}

export async function createReceiving(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO receiving_records
       (purchase_order_id, purchase_order_item_id, received_by_user_id, received_at,
        quantity, condition_grade, barcodes, notes, catalog_book_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.purchaseOrderId,
      data.purchaseOrderItemId || null,
      data.receivedByUserId,
      data.receivedAt || null,
      data.quantity,
      data.conditionGrade || 'new',
      data.barcodes ? JSON.stringify(data.barcodes) : null,
      data.notes || null,
      data.catalogBookId || null
    ]
  );
  return result.insertId;
}

export async function setReceivingCatalogBook(connection, id, bookId, barcodes) {
  await connection.execute(
    `UPDATE receiving_records
        SET catalog_book_id = ?, barcodes = ?
      WHERE id = ?`,
    [bookId, barcodes ? JSON.stringify(barcodes) : null, id]
  );
}

export function listReceivingRecords(poId = null, connection = pool) {
  const sql = `SELECT id, purchase_order_id, purchase_order_item_id, received_by_user_id, received_at,
                      quantity, condition_grade, barcodes, notes, catalog_book_id, created_at
                 FROM receiving_records
                ${poId ? 'WHERE purchase_order_id = ?' : ''}
                ORDER BY received_at DESC, id DESC
                LIMIT 500`;
  return connection.execute(sql, poId ? [poId] : []).then(([rows]) => rows);
}

export async function acquisitionReportRows(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('ar.status = ?');
    params.push(filters.status);
  }
  if (filters.from) {
    clauses.push('ar.created_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push('ar.created_at <= ?');
    params.push(filters.to);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT ar.id AS request_id, ar.title, ar.author, ar.isbn, ar.status AS request_status,
            ar.estimated_price, ar.quantity AS requested_quantity, ar.review_notes,
            ab.fiscal_year, ab.scope_name AS budget_scope,
            po.id AS po_id, po.po_number, po.status AS po_status, po.total_amount,
            po.ordered_at, po.expected_at,
            s.name AS supplier_name,
            rr.id AS receiving_id, rr.received_at, rr.quantity AS received_quantity,
            rr.condition_grade, rr.catalog_book_id,
            b.title AS catalog_title
       FROM acquisition_requests ar
       LEFT JOIN acquisition_budgets ab ON ab.id = ar.budget_id
       LEFT JOIN purchase_orders po ON po.acquisition_request_id = ar.id
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN receiving_records rr ON rr.purchase_order_id = po.id
       LEFT JOIN books b ON b.id = rr.catalog_book_id
       ${where}
      ORDER BY ar.created_at DESC, ar.id DESC
      LIMIT 1000`,
    params
  );
}
