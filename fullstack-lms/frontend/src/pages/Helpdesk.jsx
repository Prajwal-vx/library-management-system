import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Inbox,
  LifeBuoy,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  UserCheck
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  SearchField,
  Spinner,
  StatCard,
  StatusBadge
} from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { category: 'account_access', priority: 'normal', subject: '', body: '' };
const STATUSES = ['open', 'assigned', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

const STATUS_TONES = {
  open: 'pending',
  assigned: 'ready',
  resolved: 'paid',
  closed: 'deactivated'
};

const PRIORITY_CLASSES = {
  low: 'bg-ink-100 text-ink-700',
  normal: 'bg-sky-100 text-sky-700',
  high: 'bg-accent-100 text-accent-700',
  urgent: 'bg-red-100 text-red-700'
};

function StatusPill({ status }) {
  const key = String(status || 'open');
  return <StatusBadge status={STATUS_TONES[key] || 'pending'} label={titleCase(key)} />;
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
}

function fieldErrors(error) {
  const mapped = {};
  (error?.details || []).forEach((item) => {
    if (item.field) mapped[item.field] = item.message;
  });
  return mapped;
}

export default function Helpdesk() {
  const { user, isStaff } = useAuth();
  const { notify } = useToast();

  const [filters, setFilters] = useState({ status: '', priority: '', q: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [comment, setComment] = useState('');
  const [commentSaving, setCommentSaving] = useState(false);
  const [assignee, setAssignee] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/helpdesk/tickets', {
        params: {
          status: filters.status,
          priority: filters.priority,
          q: debouncedQuery,
          page,
          limit: 20
        }
      });
      setRows(toArray(unwrap(response)));
      setPagination(response?.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filters.status, filters.priority, debouncedQuery, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api('/helpdesk/categories')
      .then((response) => setCategories(toArray(unwrap(response))))
      .catch(() => setCategories([]));
  }, []);

  const openDetail = useCallback(async (id) => {
    setDetailLoading(true);
    setComment('');
    setAssignNote('');
    setAssignee(user?.id ? String(user.id) : '');
    try {
      setDetail(unwrap(await api(`/helpdesk/tickets/${id}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setDetailLoading(false);
    }
  }, [notify, user?.id]);

  const submitTicket = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!form.subject.trim()) errors.subject = 'Give the ticket a short subject.';
    if (!form.body.trim()) errors.body = 'Describe what you need help with.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    setFormErrors({});
    try {
      await api('/helpdesk/tickets', {
        method: 'POST',
        body: {
          category: form.category,
          priority: form.priority,
          subject: form.subject.trim(),
          body: form.body.trim()
        }
      });
      notify('Support ticket submitted.', 'success');
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      setPage(1);
      await load();
    } catch (requestError) {
      setFormErrors({ ...fieldErrors(requestError), form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const submitComment = async (event) => {
    event.preventDefault();
    if (!comment.trim() || !detail) return;
    setCommentSaving(true);
    try {
      const response = unwrap(await api(`/helpdesk/tickets/${detail.id}/comments`, {
        method: 'POST',
        body: { body: comment.trim() }
      }));
      setDetail(response);
      setComment('');
      notify('Reply added.', 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setCommentSaving(false);
    }
  };

  const submitAssignment = async (event) => {
    event.preventDefault();
    if (!detail || !assignee) return;
    setAssigning(true);
    try {
      const response = unwrap(await api(`/helpdesk/tickets/${detail.id}/assign`, {
        method: 'POST',
        body: { assignee_user_id: Number(assignee), note: assignNote.trim() || null }
      }));
      setDetail(response);
      setAssignNote('');
      notify('Ticket assigned.', 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setAssigning(false);
    }
  };

  const changeStatus = async () => {
    if (!statusTarget || !detail) return;
    setStatusSaving(true);
    try {
      const response = unwrap(await api(`/helpdesk/tickets/${detail.id}/status`, {
        method: 'PATCH',
        body: { status: statusTarget }
      }));
      setDetail(response);
      setStatusTarget(null);
      notify(`Ticket marked ${statusTarget}.`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setStatusSaving(false);
    }
  };

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const availableActions = [];
  if (detail) {
    if (isStaff && detail.status === 'assigned') availableActions.push({ status: 'resolved', label: 'Resolve', icon: CheckCircle2 });
    if (detail.status === 'resolved') availableActions.push({ status: 'closed', label: 'Confirm closed', icon: CheckCircle2 });
    if (['resolved', 'closed'].includes(detail.status)) availableActions.push({ status: 'assigned', label: 'Reopen', icon: RotateCcw });
  }

  const columns = [
    {
      key: 'subject',
      label: 'Ticket',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-bold text-ink-900">{row.subject}</p>
          <p className="mt-1 line-clamp-2 max-w-md text-xs text-ink-500">{row.body}</p>
          <p className="mt-1 text-xs text-ink-500">#{row.id} · {titleCase(row.category)}</p>
        </div>
      )
    },
    ...(isStaff ? [{
      key: 'requester',
      label: 'Requester',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-800">{row.requester_name || `User #${row.user_id}`}</p>
          <p className="text-xs text-ink-500">{row.membership_no || row.requester_email || '—'}</p>
        </div>
      )
    }] : []),
    {
      key: 'priority',
      label: 'Priority',
      render: (row) => (
        <span className={`badge ${PRIORITY_CLASSES[row.priority] || PRIORITY_CLASSES.normal}`}>
          {titleCase(row.priority)}
        </span>
      )
    },
    { key: 'status', label: 'Status', render: (row) => <StatusPill status={row.status} /> },
    {
      key: 'updated',
      label: 'Updated',
      render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.updated_at)}</span>
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <button
          type="button"
          className="btn-ghost min-h-9 px-2"
          onClick={(event) => { event.stopPropagation(); openDetail(row.id); }}
          aria-label={`Open ticket ${row.id}`}
        >
          View
        </button>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Reader services"
        title={isStaff ? 'Digital librarian helpdesk' : 'Ask the librarian'}
        description={
          isStaff
            ? 'Triage questions, assign tickets, reply to readers, and track resolution.'
            : 'Submit a question and follow replies from the library team.'
        }
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
            {!isStaff && (
              <button type="button" className="btn-primary" onClick={() => { setForm(EMPTY_FORM); setFormErrors({}); setCreateOpen(true); }}>
                <Plus size={16} aria-hidden="true" />
                New ticket
              </button>
            )}
          </>
        }
      />

      <section className="mb-5 grid gap-4 sm:grid-cols-3" aria-label="Ticket summary">
        <StatCard label="Open" value={rows.filter((row) => row.status === 'open').length} icon={Inbox} tone="amber" hint="On this page" />
        <StatCard label="Assigned" value={rows.filter((row) => row.status === 'assigned').length} icon={UserCheck} tone="brand" hint="On this page" />
        <StatCard label="Resolved" value={rows.filter((row) => ['resolved', 'closed'].includes(row.status)).length} icon={CheckCircle2} tone="green" hint="On this page" />
      </section>

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search tickets" className="sm:max-w-xs" />
        <select
          className="field-input sm:w-44"
          value={filters.status}
          onChange={(event) => updateFilter('status', event.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
        </select>
        <select
          className="field-input sm:w-44"
          value={filters.priority}
          onChange={(event) => updateFilter('priority', event.target.value)}
          aria-label="Filter by priority"
        >
          <option value="">All priorities</option>
          {PRIORITIES.map((priority) => <option key={priority} value={priority}>{titleCase(priority)}</option>)}
        </select>
        {(filters.q || filters.status || filters.priority) && (
          <button type="button" className="btn-ghost self-start" onClick={() => { setFilters({ status: '', priority: '', q: '' }); setPage(1); }}>
            Clear filters
          </button>
        )}
        <span className="ml-auto hidden items-center gap-2 text-xs text-ink-500 sm:flex">
          <Search size={14} aria-hidden="true" />
          {pagination.total || 0} ticket(s)
        </span>
      </div>

      <section className="surface-card overflow-hidden" aria-label="Helpdesk tickets">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              onRowClick={(row) => openDetail(row.id)}
              emptyTitle="No tickets found"
              emptyDescription={isStaff ? 'Submitted tickets will appear here.' : 'Submit a ticket to ask the library for help.'}
              emptyIcon={LifeBuoy}
              emptyAction={!isStaff ? (
                <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={16} aria-hidden="true" />
                  New ticket
                </button>
              ) : null}
            />
            {!loading && <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />}
          </>
        )}
      </section>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Ask the librarian"
        description="Tell us what you need. Staff replies appear in the ticket history."
      >
        <form onSubmit={submitTicket} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="helpdesk-category" error={formErrors.category}>
              <select id="helpdesk-category" className="field-input" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                {(categories.length ? categories : [{ key: 'other', label: 'Other' }]).map((item) => (
                  <option key={item.key} value={item.key}>{item.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Priority" htmlFor="helpdesk-priority" error={formErrors.priority}>
              <select id="helpdesk-priority" className="field-input" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                {PRIORITIES.map((priority) => <option key={priority} value={priority}>{titleCase(priority)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Subject" htmlFor="helpdesk-subject" error={formErrors.subject} required>
            <input
              id="helpdesk-subject"
              className="field-input"
              value={form.subject}
              onChange={(event) => setForm({ ...form, subject: event.target.value })}
              placeholder="e.g. Cannot access an e-book"
            />
          </Field>
          <Field label="Details" htmlFor="helpdesk-body" error={formErrors.body} required>
            <textarea
              id="helpdesk-body"
              rows={5}
              className="field-input resize-y"
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
              placeholder="Describe the problem and any steps you already tried"
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              <Send size={16} aria-hidden="true" />
              Submit ticket
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.subject || 'Ticket'}
        description={detail ? `#${detail.id} · ${titleCase(detail.category)} · ${titleCase(detail.priority)}` : ''}
        size="lg"
      >
        {detailLoading ? (
          <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={detail.status} />
              {detail.assignee_name && (
                <span className="badge bg-sky-100 text-sky-700">
                  <UserCheck size={12} aria-hidden="true" /> {detail.assignee_name}
                </span>
              )}
              <span className="text-xs text-ink-500">Opened {formatDateTime(detail.created_at)}</span>
            </div>

            <div className="rounded-xl bg-ink-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-ink-800">
              {detail.body}
            </div>

            {availableActions.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Ticket status actions">
                {availableActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.status}
                      type="button"
                      className="btn-secondary min-h-9"
                      onClick={() => setStatusTarget(action.status)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      {action.label}
                    </button>
                  );
                })}
              </div>
            )}

            {isStaff && (
              <form onSubmit={submitAssignment} className="rounded-xl border border-ink-200 p-4">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink-900">
                  <UserCheck size={16} className="text-brand-700" aria-hidden="true" />
                  Assign ticket
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Staff user ID" htmlFor="helpdesk-assignee" hint="Enter the user ID of the librarian or administrator.">
                    <input
                      id="helpdesk-assignee"
                      type="number"
                      min="1"
                      className="field-input"
                      value={assignee}
                      onChange={(event) => setAssignee(event.target.value)}
                    />
                  </Field>
                  <Field label="Note" htmlFor="helpdesk-assign-note">
                    <input
                      id="helpdesk-assign-note"
                      className="field-input"
                      value={assignNote}
                      onChange={(event) => setAssignNote(event.target.value)}
                      placeholder="Optional assignment note"
                    />
                  </Field>
                </div>
                <button type="submit" className="btn-primary mt-3" disabled={assigning || !assignee}>
                  {assigning && <Spinner size={16} />}
                  Assign
                </button>
              </form>
            )}

            <section aria-labelledby="helpdesk-history-heading">
              <h3 id="helpdesk-history-heading" className="mb-3 flex items-center gap-2 text-sm font-bold text-ink-900">
                <MessageSquare size={16} className="text-brand-700" aria-hidden="true" />
                History and replies ({detail.comments?.length || 0})
              </h3>
              {detail.comments?.length ? (
                <ol className="space-y-3">
                  {detail.comments.map((item) => (
                    <li key={item.id} className="rounded-xl border border-ink-200 p-3.5">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink-900">{item.author_name || `User #${item.author_user_id}`}</span>
                        {item.is_staff && <span className="badge bg-brand-100 text-brand-800">Library staff</span>}
                        <span className="text-xs text-ink-500">{formatDateTime(item.created_at)}</span>
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-700">{item.body}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState icon={MessageSquare} title="No replies yet" description="Staff replies and status notes will appear here." />
              )}
            </section>

            <form onSubmit={submitComment} className="border-t border-ink-200 pt-4">
              <Field label="Add a reply" htmlFor="helpdesk-comment">
                <textarea
                  id="helpdesk-comment"
                  rows={3}
                  className="field-input resize-y"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Write your reply"
                />
              </Field>
              <button type="submit" className="btn-primary mt-3" disabled={commentSaving || !comment.trim()}>
                {commentSaving && <Spinner size={16} />}
                <Send size={16} aria-hidden="true" />
                Send reply
              </button>
            </form>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={changeStatus}
        title={`${statusTarget === 'assigned' ? 'Reopen' : titleCase(statusTarget || '')} this ticket?`}
        message={`Ticket #${detail?.id || ''} will move to ${titleCase(statusTarget || '')}. This change is recorded in the audit trail.`}
        confirmLabel={statusTarget === 'assigned' ? 'Reopen ticket' : titleCase(statusTarget || 'Confirm')}
        destructive={false}
        loading={statusSaving}
      />
    </div>
  );
}
