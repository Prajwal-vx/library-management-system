import { toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { isStaffRole } from '../middleware/roles.js';

// Database modules are loaded only when a request needs them. The pure status
// machine above can therefore be imported by unit tests without a DB driver.
const loadPool = () => import('../db/pool.js');
const loadModel = () => import('../models/helpdesk.model.js');

async function audit(entry) {
  const { logAudit } = await import('../utils/audit.js');
  return logAudit(entry);
}

export const TICKET_CATEGORIES = [
  { key: 'account_access', label: 'Account and access' },
  { key: 'borrowing', label: 'Borrowing and returns' },
  { key: 'catalog_search', label: 'Catalog and search' },
  { key: 'fines', label: 'Fines and payments' },
  { key: 'reservations', label: 'Reservations' },
  { key: 'digital_resources', label: 'Digital resources' },
  { key: 'accessibility', label: 'Accessibility support' },
  { key: 'other', label: 'Other' }
];

export const TICKET_STATUSES = ['open', 'assigned', 'resolved', 'closed'];
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

// PATCH accepts the target status; assignment itself is handled by the
// dedicated assign endpoint, so 'assigned' here means "reopen to assigned".
const STATUS_ACTIONS = {
  assigned: 'reopen',
  resolved: 'resolve',
  closed: 'close',
  open: 'reopen'
};

/**
 * Pure state machine for the support workflow.
 * open -> assigned -> resolved -> closed, with a staff/member reopen path.
 * Members may confirm a resolution (close) but may never resolve a ticket.
 */
export function nextTicketStatus(currentStatus, action, actorRole) {
  const status = String(currentStatus || '').toLowerCase();
  const nextAction = String(action || '').toLowerCase();
  const staff = isStaffRole(actorRole);

  switch (nextAction) {
    case 'assign':
      if (!staff) throw forbidden('Only library staff can assign a ticket');
      if (status !== 'open') throw conflict(`Cannot assign a ticket from ${status || 'unknown'}`);
      return 'assigned';
    case 'resolve':
      if (!staff) throw forbidden('Only library staff can resolve a ticket');
      if (status !== 'assigned') throw conflict(`Cannot resolve a ticket from ${status || 'unknown'}`);
      return 'resolved';
    case 'close':
      if (status !== 'resolved') throw conflict(`Cannot close a ticket from ${status || 'unknown'}`);
      return 'closed';
    case 'reopen':
      if (!['resolved', 'closed'].includes(status)) {
        throw conflict(`Cannot reopen a ticket from ${status || 'unknown'}`);
      }
      return 'assigned';
    default:
      throw badRequest(`Unknown ticket action: ${action}`);
  }
}

export function assertStaffRole(actorRole) {
  if (!isStaffRole(actorRole)) throw forbidden('Only library staff can perform this action');
}

function assertActionRole(action, actorRole) {
  if (['assign', 'resolve'].includes(action)) assertStaffRole(actorRole);
}

export function assertTicketAccess(user, ticket) {
  if (!ticket) throw notFound('Ticket not found');
  if (isStaffRole(user?.role)) return;
  if (!user?.id || Number(user.id) !== Number(ticket.user_id)) {
    throw notFound('Ticket not found');
  }
}

function filtersFor(query = {}) {
  return {
    status: query.status,
    category: query.category,
    priority: query.priority,
    q: query.q,
    from: query.from,
    to: query.to
  };
}

export function categories() {
  return TICKET_CATEGORIES;
}

export async function listTicketRows(filters = {}, pagination = { limit: 20, offset: 0 }, user = {}) {
  const model = await loadModel();
  const viewerUserId = isStaffRole(user.role) ? null : user.id;
  const [rows, total] = await Promise.all([
    model.listTickets(filtersFor(filters), pagination, viewerUserId),
    model.countTickets(filtersFor(filters), viewerUserId)
  ]);
  return { rows, total };
}

/**
 * Shared detail loader so mutations can return a consistent payload through
 * the same connection (no extra pool checkout inside a transaction).
 */
async function ticketDetail(id, user, connection, model) {
  const ticket = await model.findTicket(id, connection);
  assertTicketAccess(user, ticket);
  const [comments, assignments] = await Promise.all([
    model.listComments(id, connection),
    model.listAssignments(id, connection)
  ]);
  return { ...ticket, comments, assignments };
}

export async function getTicketDetail(id, user) {
  const model = await loadModel();
  return ticketDetail(id, user, undefined, model);
}

export async function createTicket({ subject, body, category, priority = 'normal', userId, memberId = null, ip = null }) {
  if (!TICKET_CATEGORIES.some((item) => item.key === category)) {
    throw badRequest('Invalid helpdesk category');
  }
  if (!TICKET_PRIORITIES.includes(priority)) throw badRequest('Invalid ticket priority');

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    const id = await model.insertTicket(connection, {
      userId,
      memberId,
      category,
      subject,
      body,
      priority
    });
    await audit({
      connection,
      userId,
      action: 'HELPDESK_TICKET_CREATED',
      entityType: 'helpdesk_ticket',
      entityId: id,
      details: { category, priority, subject },
      ip
    });
    return ticketDetail(id, { id: userId, role: null }, connection, model);
  });
}

export async function addComment({ id, body, user, ip = null }) {
  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM helpdesk_tickets WHERE id = ? FOR UPDATE', [id]);
    const ticket = await model.findTicket(id, connection);
    assertTicketAccess(user, ticket);

    const staff = isStaffRole(user.role);
    const commentId = await model.insertComment(connection, {
      ticketId: id,
      authorUserId: user.id,
      body,
      isStaff: staff
    });

    if (staff && !ticket.first_response_at) {
      await model.updateTicket(connection, id, { firstResponseAt: toDbDateTime(new Date()) });
    }
    await audit({
      connection,
      userId: user.id,
      action: 'HELPDESK_COMMENT_ADDED',
      entityType: 'helpdesk_ticket',
      entityId: Number(id),
      details: { commentId, staff },
      ip
    });
    return ticketDetail(id, user, connection, model);
  });
}

export async function assignTicket({ id, assignedToUserId, note = null, actorRole, userId, ip = null }) {
  assertStaffRole(actorRole);
  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM helpdesk_tickets WHERE id = ? FOR UPDATE', [id]);
    const ticket = await model.findTicket(id, connection);
    if (!ticket) throw notFound('Ticket not found');

    const assignee = await model.findUser(assignedToUserId, connection);
    if (!assignee || assignee.status !== 'active' || !isStaffRole(assignee.role)) {
      throw badRequest('assignee_user_id must be an active library staff user');
    }

    let status = ticket.status;
    if (ticket.status !== 'assigned') {
      status = nextTicketStatus(ticket.status, 'assign', actorRole);
      await model.updateTicket(connection, id, {
        status,
        assignedTo: assignedToUserId,
        firstResponseAt: ticket.first_response_at || toDbDateTime(new Date())
      });
    } else {
      await model.updateTicket(connection, id, { assignedTo: assignedToUserId });
    }

    const assignmentId = await model.insertAssignment(connection, {
      ticketId: id,
      assignedToUserId,
      assignedByUserId: userId,
      note
    });
    await audit({
      connection,
      userId,
      action: 'HELPDESK_TICKET_ASSIGNED',
      entityType: 'helpdesk_ticket',
      entityId: Number(id),
      details: { assignmentId, assignedToUserId, previousStatus: ticket.status, status },
      ip
    });
    return ticketDetail(id, { id: userId, role: actorRole }, connection, model);
  });
}

export async function updateStatus({ id, status, note = null, actorRole, userId, ip = null }) {
  const action = STATUS_ACTIONS[String(status || '').toLowerCase()];
  if (!action) throw badRequest('Invalid ticket status');
  // Check permissions before touching the database so members cannot resolve.
  assertActionRole(action, actorRole);

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM helpdesk_tickets WHERE id = ? FOR UPDATE', [id]);
    const ticket = await model.findTicket(id, connection);
    if (!ticket) throw notFound('Ticket not found');
    if (!isStaffRole(actorRole) && Number(ticket.user_id) !== Number(userId)) {
      throw notFound('Ticket not found');
    }

    const next = nextTicketStatus(ticket.status, action, actorRole);
    const now = toDbDateTime(new Date());
    const changes = { status: next };
    if (action === 'resolve') changes.resolvedAt = now;
    if (action === 'close') changes.closedAt = now;
    if (action === 'reopen') {
      changes.resolvedAt = null;
      changes.closedAt = null;
    }
    await model.updateTicket(connection, id, changes);

    if (note) {
      await model.insertComment(connection, {
        ticketId: id,
        authorUserId: userId,
        body: note,
        isStaff: isStaffRole(actorRole)
      });
    }
    await audit({
      connection,
      userId,
      action: 'HELPDESK_TICKET_STATUS_CHANGED',
      entityType: 'helpdesk_ticket',
      entityId: Number(id),
      details: { from: ticket.status, to: next, action, note },
      ip
    });
    return ticketDetail(id, { id: userId, role: actorRole }, connection, model);
  });
}
