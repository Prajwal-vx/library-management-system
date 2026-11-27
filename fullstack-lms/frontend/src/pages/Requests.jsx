import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Pencil, Plus, ShoppingCart, ThumbsUp, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { title: '', author: '', isbn: '', reason: '' };
const STATUSES = ['pending', 'shortlisted', 'approved', 'declined', 'purchased'];

const REQUEST_TONES = {
  pending: 'bg-accent-100 text-accent-700',
  shortlisted: 'bg-violet-100 text-violet-800',
  approved: 'bg-emerald-100 text-emerald-700',
  declined: 'bg-red-100 text-red-700',
  purchased: 'bg-emerald-100 text-emerald-800'
};

function RequestBadge({ status }) {
  const key = String(status || 'pending').toLowerCase();
  return <span className={`badge ${REQUEST_TONES[key] || 'bg-ink-100 text-ink-700'}`}>{titleCase(key)}</span>;
}

export default function Requests() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [requests, setRequests] = useState([]);
  const [toBuy, setToBuy] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ status: '', q: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [statusTarget, setStatusTarget] = useState(null);
  const [statusForm, setStatusForm] = useState({ status: 'pending', notes: '' });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/book-requests', {
        params: { status: filters.status, q: debouncedQuery, page, limit: 20 }
      });
      setRequests(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [filters.status, debouncedQuery, page]);

  const loadToBuy = useCallback(async () => {
    try {
      setToBuy(unwrap(await api('/book-requests/to-buy')) || []);
    } catch {
      setToBuy([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (isStaff) loadToBuy();
  }, [isStaff, loadToBuy]);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const createRequest = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = 'Title is required.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    setFormErrors({});
    try {
      await api('/book-requests', {
        method: 'POST',
        body: {
          title: form.title.trim(),
          author: form.author.trim(),
          isbn: form.isbn.trim() || null,
          reason: form.reason.trim() || null
        }
      });
      notify('Your book request was submitted.', 'success');
      setModalOpen(false);
      await load();
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setFormErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const vote = async (row) => {
    try {
      const result = unwrap(await api(`/book-requests/${row.id}/vote`, { method: 'POST', body: {} })) || {};
      const voted = result.voted ?? !row.voted_by_me;
      setRequests((current) =>
        current.map((item) =>
          item.id === row.id ? { ...item, voted_by_me: voted, vote_count: result.vote_count ?? item.vote_count } : item
        )
      );
      setToBuy((current) =>
        current.map((item) =>
          item.id === row.id ? { ...item, vote_count: result.vote_count ?? item.vote_count } : item
        )
      );
      notify(voted ? 'Vote added.' : 'Vote removed.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const openStatus = (row) => {
    setStatusTarget(row);
    setStatusForm({ status: row.status || 'pending', notes: row.decision_notes || row.notes || '' });
  };

  const saveStatus = async (event) => {
    event.preventDefault();
    if (!statusTarget) return;
    setBusy(true);
    try {
      await api(`/book-requests/${statusTarget.id}/status`, {
        method: 'PATCH',
        body: { status: statusForm.status, notes: statusForm.notes.trim() || null }
      });
      notify('Request status updated.', 'success');
      setStatusTarget(null);
      await Promise.all([load(), loadToBuy()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const quickStatus = async (row, status) => {
    setBusy(true);
    try {
      await api(`/book-requests/${row.id}/status`, { method: 'PATCH', body: { status, notes: '' } });
      notify(`Request ${titleCase(status)}.`, 'success');
      await Promise.all([load(), loadToBuy()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteRequest = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api(`/book-requests/${deleteTarget.id}`, { method: 'DELETE' });
      notify('Request deleted.', 'success');
      setDeleteTarget(null);
      await Promise.all([load(), isStaff ? loadToBuy() : Promise.resolve()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Unknown author'}</p>
          {row.isbn && <p className="truncate font-mono text-xs text-ink-400">{row.isbn}</p>}
        </div>
      )
    },
    {
      key: 'reason',
      label: 'Reason',
      render: (row) => <span className="line-clamp-2 max-w-xs text-xs text-ink-600">{row.reason || '—'}</span>
    },
    ...(isStaff
      ? [
          {
            key: 'requester',
            label: 'Requested by',
            render: (row) => (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-800">{row.member_name || row.requested_by || '—'}</p>
                {row.membership_no && <p className="truncate font-mono text-xs text-ink-500">{row.membership_no}</p>}
              </div>
            )
          }
        ]
      : []),
    {
      key: 'votes',
      label: 'Votes',
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 font-bold tabular-nums text-ink-700">
          <ThumbsUp size={14} aria-hidden="true" />
          {row.vote_count ?? 0}
        </span>
      )
    },
    { key: 'status', label: 'Status', render: (row) => <RequestBadge status={row.status} /> },
    { key: 'created_at', label: 'Requested', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {!isStaff && (
            <button
              type="button"
              onClick={() => vote(row)}
              className={`btn-ghost min-h-9 px-2 ${row.voted_by_me ? 'text-brand-700 hover:bg-brand-50' : ''}`}
              aria-label={`${row.voted_by_me ? 'Remove vote from' : 'Upvote'} ${row.title}`}
              aria-pressed={Boolean(row.voted_by_me)}
              title={row.voted_by_me ? 'Remove vote' : 'Upvote'}
            >
              <ThumbsUp size={17} aria-hidden="true" />
            </button>
          )}
          {isStaff && (
            <button
              type="button"
              onClick={() => openStatus(row)}
              className="btn-ghost min-h-9 px-2"
              aria-label={`Change status for ${row.title}`}
              title="Change status"
            >
              <Pencil size={17} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteTarget(row)}
            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
            aria-label={`Delete request for ${row.title}`}
            title="Delete request"
          >
            <Trash2 size={17} aria-hidden="true" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Book requests"
        description={
          isStaff
            ? 'Review suggested titles, track votes, and decide what to add to the collection.'
            : 'Suggest a title for the library and support requests you would like to see purchased.'
        }
        actions={
          !isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              Request a book
            </button>
          )
        }
      />

      {isStaff && (
        <section className="surface-card mb-5 overflow-hidden" aria-labelledby="to-buy-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
            <div>
              <h2 id="to-buy-heading" className="text-base font-bold text-ink-900">To buy · most requested</h2>
              <p className="mt-0.5 text-xs text-ink-500">Top voted pending and shortlisted requests.</p>
            </div>
            <span className="badge bg-brand-100 text-brand-800">{toBuy.length} title(s)</span>
          </div>
          {toBuy.length ? (
            <ul className="divide-y divide-ink-100">
              {toBuy.map((row, index) => (
                <li key={row.id ?? index} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-800">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-ink-900">{row.title}</p>
                      <p className="truncate text-xs text-ink-500">
                        {row.author || 'Unknown author'} · {row.vote_count ?? 0} vote(s)
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <RequestBadge status={row.status} />
                        {row.member_name && <span className="text-xs text-ink-500">Requested by {row.member_name}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    <button
                      type="button"
                      className="btn-secondary min-h-9 px-3"
                      onClick={() => quickStatus(row, 'shortlisted')}
                      disabled={busy}
                    >
                      Shortlist
                    </button>
                    <button
                      type="button"
                      className="btn-primary min-h-9 px-3"
                      onClick={() => quickStatus(row, 'approved')}
                      disabled={busy}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn-secondary min-h-9 px-3 text-red-600 hover:bg-red-50"
                      onClick={() => quickStatus(row, 'declined')}
                      disabled={busy}
                    >
                      Decline
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={ShoppingCart} title="Nothing to buy yet" description="Top voted requests will appear here." />
          )}
        </section>
      )}

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField
          value={filters.q}
          onChange={(value) => updateFilter('q', value)}
          placeholder="Search title, author, or ISBN"
          className="sm:max-w-xs"
        />
        <select
          value={filters.status}
          onChange={(event) => updateFilter('status', event.target.value)}
          className="field-input sm:w-48"
          aria-label="Filter by request status"
        >
          <option value="">All statuses</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>{titleCase(status)}</option>
          ))}
        </select>
        {(filters.q || filters.status) && (
          <button
            type="button"
            className="btn-ghost self-start"
            onClick={() => {
              setFilters({ status: '', q: '' });
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={requests}
              loading={loading}
              emptyTitle="No book requests found"
              emptyDescription={isStaff ? 'Requests from members will appear here.' : 'Suggest a title and it will show up here.'}
              emptyIcon={ClipboardList}
              emptyAction={
                !isStaff ? (
                  <button type="button" className="btn-primary" onClick={openCreate}>
                    <Plus size={16} aria-hidden="true" />
                    Request a book
                  </button>
                ) : null
              }
            />
            {!loading && (
              <Pagination
                page={pagination.page || page}
                limit={pagination.limit || 20}
                total={pagination.total || 0}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Request a book"
        description="Tell us what you would like to see on the shelf."
        size="md"
      >
        <form onSubmit={createRequest} noValidate className="space-y-4">
          {formErrors.form && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {formErrors.form}
            </div>
          )}
          <Field label="Title" htmlFor="request-title" error={formErrors.title} required>
            <input
              id="request-title"
              className="field-input"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </Field>
          <Field label="Author" htmlFor="request-author" error={formErrors.author}>
            <input
              id="request-author"
              className="field-input"
              value={form.author}
              onChange={(event) => setForm({ ...form, author: event.target.value })}
            />
          </Field>
          <Field label="ISBN" htmlFor="request-isbn" error={formErrors.isbn}>
            <input
              id="request-isbn"
              className="field-input"
              value={form.isbn}
              onChange={(event) => setForm({ ...form, isbn: event.target.value })}
              placeholder="9780132350884"
            />
          </Field>
          <Field label="Why would you like this book?" htmlFor="request-reason" error={formErrors.reason}>
            <textarea
              id="request-reason"
              rows={3}
              className="field-input resize-y"
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
              placeholder="A short reason helps the library prioritise purchases."
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Submit request
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title="Update request status"
        description={statusTarget ? `“${statusTarget.title}”` : undefined}
        size="sm"
      >
        <form onSubmit={saveStatus} className="space-y-4">
          <Field label="Status" htmlFor="request-status" required>
            <select
              id="request-status"
              className="field-input"
              value={statusForm.status}
              onChange={(event) => setStatusForm({ ...statusForm, status: event.target.value })}
            >
              {STATUSES.map((status) => (
                <option key={status} value={status}>{titleCase(status)}</option>
              ))}
            </select>
          </Field>
          <Field label="Notes" htmlFor="request-notes" hint="Visible to staff when reviewing purchase decisions.">
            <textarea
              id="request-notes"
              rows={3}
              className="field-input resize-y"
              value={statusForm.notes}
              onChange={(event) => setStatusForm({ ...statusForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setStatusTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Save status
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={deleteRequest}
        title="Delete this request?"
        message={`The request for “${deleteTarget?.title || ''}” and its votes will be removed.`}
        confirmLabel="Delete request"
        loading={busy}
      />
    </div>
  );
}
