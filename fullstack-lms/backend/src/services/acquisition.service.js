import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { toDbDate, toDbDateTime } from '../utils/dates.js';
import { getSettings } from './settings.service.js';
import { insertCopies } from '../models/book.model.js';
import * as acquisitionModel from '../models/acquisition.model.js';
import {
  APPROVABLE_STATUSES,
  evaluateAcquisitionRequest,
  summarizeAcquisitionRows
} from './acquisition.rules.js';

export { evaluateAcquisitionRequest, summarizeAcquisitionRows } from './acquisition.rules.js';

const ACTIVE_STATUSES = ['pending', 'shortlisted', 'approved', 'ordered', 'received'];

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);
const ownedFilter = (user) => (isStaff(user) ? {} : { suggestedByUserId: user?.id });

async function approvalPolicy(connection, settings) {
  return {
    budgetRequired: Number(settings.acquisition_budget_required || 0) > 0,
    eligibleStatuses: APPROVABLE_STATUSES
  };
}

export async function createSuggestion({ user, body = {}, ip = null }) {
  return withTransaction(async (connection) => {
    const [linked] = body.request_id
      ? await connection.execute('SELECT id, member_id FROM book_requests WHERE id = ? FOR UPDATE', [body.request_id])
      : [[]];
    if (body.request_id && !linked.length) throw notFound('Linked book request not found');
    if (
      body.request_id &&
      user.member_id &&
      linked[0].member_id &&
      Number(linked[0].member_id) !== Number(user.member_id)
    ) {
      throw forbidden('You can only link your own book request');
    }

    const id = await acquisitionModel.createRequest(connection, {
      requestId: body.request_id || null,
      suggestedByUserId: user.id,
      memberId: user.member_id || null,
      title: body.title,
      author: body.author || null,
      isbn: body.isbn || null,
      publisher: body.publisher || null,
      reason: body.reason || null,
      estimatedPrice: body.estimated_price || null,
      quantity: body.quantity || 1,
      budgetId: body.budget_id || null
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'ACQUISITION_SUGGESTION_CREATED',
      entityType: 'acquisition_request',
      entityId: id,
      details: { title: body.title, isbn: body.isbn || null, request_id: body.request_id || null },
      ip
    });
    return acquisitionModel.findRequestById(id, connection);
  });
}

export async function listSuggestions({ user, filters = {}, pagination = {}, requests = false }) {
  const options = requests ? {} : ownedFilter(user);
  const [rows, total] = await Promise.all([
    acquisitionModel.listRequests(filters, pagination, options),
    acquisitionModel.countRequests(filters, options)
  ]);
  return { rows, total };
}

export async function reviewRequest({ id, status, notes = null, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM acquisition_requests WHERE id = ? FOR UPDATE', [id]);
    const request = await acquisitionModel.findRequestById(id, connection);
    if (!request) throw notFound('Acquisition request not found');
    if (!APPROVABLE_STATUSES.includes(request.status)) {
      throw conflict('Only pending or shortlisted requests can be reviewed');
    }
    await acquisitionModel.setRequestReview(connection, id, { status, notes, reviewerId: user.id });
    await logAudit({
      connection,
      userId: user.id,
      action: 'ACQUISITION_REQUEST_REVIEWED',
      entityType: 'acquisition_request',
      entityId: id,
      details: { status, previousStatus: request.status, notes },
      ip
    });
    return acquisitionModel.findRequestById(id, connection);
  });
}

export async function approveRequest({ id, budget_id: budgetId = null, notes = null, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM acquisition_requests WHERE id = ? FOR UPDATE', [id]);
    const request = await acquisitionModel.findRequestById(id, connection);
    if (!request) throw notFound('Acquisition request not found');

    const budgetIdToUse = budgetId || request.budget_id || null;
    const budget = budgetIdToUse ? await acquisitionModel.findBudgetById(budgetIdToUse, connection) : null;
    const settings = await getSettings(connection);
    const duplicate = await acquisitionModel.duplicateIsbnExists(connection, request.isbn, request.id);
    const decision = evaluateAcquisitionRequest(request, budget, {
      ...(await approvalPolicy(connection, settings)),
      existingIsbns: duplicate && request.isbn ? [request.isbn] : []
    });
    if (!decision.eligible) {
      throw conflict('Acquisition request is not eligible for approval', decision.reasons);
    }

    await acquisitionModel.approveRequest(connection, id, {
      approverId: user.id,
      budgetId: budgetIdToUse
    });
    if (budget) {
      await acquisitionModel.adjustBudget(connection, budget.id, { committedDelta: decision.cost });
    }
    await logAudit({
      connection,
      userId: user.id,
      action: 'ACQUISITION_REQUEST_APPROVED',
      entityType: 'acquisition_request',
      entityId: id,
      details: { notes, budgetId: budget?.id || null, cost: decision.cost },
      ip
    });
    return acquisitionModel.findRequestById(id, connection);
  });
}

export async function createSupplier({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await acquisitionModel.createSupplier(connection, body);
    await logAudit({
      connection,
      userId: user.id,
      action: 'SUPPLIER_CREATED',
      entityType: 'supplier',
      entityId: id,
      details: { name: body.name },
      ip
    });
    return acquisitionModel.findSupplierById(id, connection);
  });
}

export async function createBudget({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await acquisitionModel.createBudget(connection, {
      fiscalYear: String(body.fiscal_year),
      scopeName: body.scope_name || 'general',
      allocatedAmount: body.allocated_amount,
      notes: body.notes || null,
      createdByUserId: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'ACQUISITION_BUDGET_CREATED',
      entityType: 'acquisition_budget',
      entityId: id,
      details: { fiscal_year: body.fiscal_year, scope_name: body.scope_name || 'general' },
      ip
    });
    return acquisitionModel.findBudgetById(id, connection);
  });
}

function purchaseOrderNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const suffix = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `PO-${stamp}-${suffix}`;
}

async function resolvePurchaseOrderItem(connection, item, poId) {
  let request = null;
  if (item.acquisition_request_id) {
    request = await acquisitionModel.findRequestById(item.acquisition_request_id, connection);
    if (!request) throw notFound(`Acquisition request ${item.acquisition_request_id} not found`);
    if (!ACTIVE_STATUSES.includes(request.status)) {
      throw conflict(`Acquisition request ${item.acquisition_request_id} is not active`);
    }
  }
  const title = String(item.title ?? request?.title ?? '').trim();
  const author = item.author ?? request?.author ?? null;
  const isbn = item.isbn ?? request?.isbn ?? null;
  if (!title) throw badRequest('Every purchase order item needs a title');
  const quantity = Math.floor(number(item.quantity ?? request?.quantity ?? 1));
  if (quantity < 1) throw badRequest('Item quantity must be at least 1');
  return acquisitionModel.createPurchaseOrderItem(connection, {
    purchaseOrderId: poId,
    acquisitionRequestId: item.acquisition_request_id || null,
    title,
    author,
    isbn,
    quantity,
    unitPrice: item.unit_price ?? request?.estimated_price ?? null
  });
}

export async function createPurchaseOrder({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const supplier = await acquisitionModel.findSupplierById(body.supplier_id, connection);
    if (!supplier) throw notFound('Supplier not found');

    const requestId = body.acquisition_request_id || null;
    let request = null;
    if (requestId) {
      request = await acquisitionModel.findRequestById(requestId, connection);
      if (!request) throw notFound('Acquisition request not found');
    }
    const budgetId = body.budget_id || request?.budget_id || null;
    const budget = budgetId ? await acquisitionModel.findBudgetById(budgetId, connection) : null;

    const items = Array.isArray(body.items) && body.items.length
      ? body.items
      : request
        ? [{ acquisition_request_id: request.id, quantity: request.quantity }]
        : [];
    if (!items.length) throw badRequest('Add at least one item to the purchase order');

    const total = items.reduce((sum, item) => {
      const price = number(item.unit_price ?? request?.estimated_price ?? 0);
      return sum + price * Math.floor(number(item.quantity ?? request?.quantity ?? 1));
    }, 0);
    if (budget && total > 0) {
      const remaining =
        number(budget.allocated_amount) - number(budget.spent_amount) - number(budget.committed_amount);
      if (total > remaining) {
        throw conflict('Purchase order total exceeds the remaining budget');
      }
    }

    const poId = await acquisitionModel.createPurchaseOrder(connection, {
      poNumber: body.po_number || purchaseOrderNumber(),
      supplierId: body.supplier_id,
      budgetId,
      acquisitionRequestId: requestId,
      status: body.status || 'draft',
      orderedAt: body.status === 'sent' ? toDbDateTime(new Date()) : body.ordered_at ? toDbDateTime(body.ordered_at) : null,
      expectedAt: body.expected_at ? toDbDate(body.expected_at) : null,
      notes: body.notes || null,
      createdByUserId: user.id
    });
    for (const item of items) {
      await resolvePurchaseOrderItem(connection, item, poId);
    }
    await acquisitionModel.refreshPurchaseOrderTotal(connection, poId);

    // Approved requests already reserved their cost; reserve only unapproved orders.
    if (budget && total > 0 && !request?.approved_at) {
      await acquisitionModel.adjustBudget(connection, budget.id, { committedDelta: total });
    }
    if (requestId) await acquisitionModel.setRequestStatus(connection, requestId, 'ordered');
    await logAudit({
      connection,
      userId: user.id,
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'purchase_order',
      entityId: poId,
      details: { supplier_id: body.supplier_id, budget_id: budgetId, total, request_id: requestId },
      ip
    });
    return acquisitionModel.findPurchaseOrderById(poId, connection);
  });
}

export async function receiveOrder({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const poId = body.purchase_order_id;
    await connection.execute('SELECT id FROM purchase_orders WHERE id = ? FOR UPDATE', [poId]);
    const order = await acquisitionModel.findPurchaseOrderById(poId, connection);
    if (!order) throw notFound('Purchase order not found');
    if (['cancelled', 'received'].includes(order.status)) {
      throw conflict('This purchase order cannot receive more items');
    }

    const items = await acquisitionModel.listPurchaseOrderItems(poId, connection);
    const itemId = body.purchase_order_item_id || (items.length === 1 ? items[0].id : null);
    if (!itemId) throw badRequest('Select a purchase order item to receive');
    const item = await acquisitionModel.findPurchaseOrderItemById(itemId, connection);
    if (!item || Number(item.purchase_order_id) !== Number(poId)) {
      throw notFound('Purchase order item not found');
    }
    const quantity = Math.floor(number(body.quantity));
    if (quantity < 1) throw badRequest('Received quantity must be at least 1');
    const outstanding = Number(item.quantity) - Number(item.received_quantity);
    if (quantity > outstanding) throw conflict(`Only ${outstanding} copy/copies are outstanding`);

    const barcodes = Array.isArray(body.barcodes)
      ? body.barcodes.map((value) => String(value).trim()).filter(Boolean)
      : [];
    const receivedAt = body.received_at ? toDbDateTime(body.received_at) : toDbDateTime(new Date());

    // Insert the receiving record first so generated barcodes are stable.
    const receivingId = await acquisitionModel.createReceiving(connection, {
      purchaseOrderId: poId,
      purchaseOrderItemId: itemId,
      receivedByUserId: user.id,
      receivedAt,
      quantity,
      conditionGrade: body.condition_grade || 'new',
      barcodes: null,
      notes: body.notes || null
    });

    let catalogBookId = null;
    let finalBarcodes = barcodes;
    if (body.create_catalog !== false && item.isbn) {
      const existing = await acquisitionModel.findBookByIsbn(item.isbn, connection, true);
      if (existing) {
        catalogBookId = existing.id;
      } else {
        await connection.execute(
          `INSERT INTO books (title, author, isbn, language, total_copies, available_copies)
           VALUES (?, ?, ?, NULL, ?, 0)`,
          [item.title, item.author, item.isbn, quantity]
        );
        const [newBook] = await connection.execute('SELECT LAST_INSERT_ID() AS id');
        catalogBookId = Number(newBook[0].id);
      }
      if (!finalBarcodes.length) {
        finalBarcodes = Array.from({ length: quantity }, (_, index) => `ACQ-${receivingId}-${index + 1}`);
      }
      await insertCopies(connection, catalogBookId, finalBarcodes);
    }
    await acquisitionModel.setReceivingCatalogBook(connection, receivingId, catalogBookId, finalBarcodes);
    await acquisitionModel.markItemReceived(connection, itemId, quantity);

    const [progress] = await connection.execute(
      `SELECT COALESCE(SUM(received_quantity), 0) AS received, COALESCE(SUM(quantity), 0) AS ordered
         FROM purchase_order_items WHERE purchase_order_id = ?`,
      [poId]
    );
    const fullyReceived = Number(progress[0].received) >= Number(progress[0].ordered);
    await acquisitionModel.setPurchaseOrderStatus(
      connection,
      poId,
      fullyReceived ? 'received' : 'partially_received'
    );

    if (item.acquisition_request_id) {
      if (fullyReceived) await acquisitionModel.setRequestStatus(connection, item.acquisition_request_id, 'received');
      if (catalogBookId) {
        await acquisitionModel.linkCatalogBook(connection, item.acquisition_request_id, catalogBookId);
      }
    }

    const spentAmount = Math.round(number(item.unit_price) * quantity * 100) / 100;
    const budgetId = order.budget_id ||
      (item.acquisition_request_id
        ? (await acquisitionModel.findRequestById(item.acquisition_request_id, connection))?.budget_id
        : null);
    const budget = budgetId ? await acquisitionModel.findBudgetById(budgetId, connection) : null;
    if (budget && spentAmount > 0) {
      await acquisitionModel.adjustBudget(connection, budget.id, {
        spentDelta: spentAmount,
        committedDelta: -spentAmount
      });
    }

    await logAudit({
      connection,
      userId: user.id,
      action: 'ACQUISITION_RECEIVING_RECORDED',
      entityType: 'receiving_record',
      entityId: receivingId,
      details: { purchase_order_id: poId, quantity, catalog_book_id: catalogBookId },
      ip
    });
    return {
      id: receivingId,
      purchase_order_id: poId,
      quantity,
      catalog_book_id: catalogBookId,
      barcodes: finalBarcodes
    };
  });
}

export async function acquisitionReport(filters = {}) {
  const rows = await acquisitionModel.acquisitionReportRows(filters);
  return { rows, summary: summarizeAcquisitionRows(rows) };
}
