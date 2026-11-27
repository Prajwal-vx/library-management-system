import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Megaphone, Pencil, Pin, Plus, Trash2, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner } from '../components/ui.jsx';
import { formatDate, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { title: '', body: '', type: 'announcement', pinned: false, published_at: '', expires_at: '' };
const TYPES = ['announcement', 'new_arrival', 'book_club', 'author_talk', 'other'];
const RSVP_STATUSES = ['going', 'maybe', 'declined'];

const TYPE_TONES = {
  announcement: 'bg-ink-100 text-ink-700',
  new_arrival: 'bg-sky-100 text-sky-700',
  book_club: 'bg-violet-100 text-violet-800',
  author_talk: 'bg-accent-100 text-accent-700',
  other: 'bg-brand-100 text-brand-800'
};

function NoticeTypeBadge({ type }) {
  const key = String(type || 'announcement').toLowerCase();
  return <span className={`badge ${TYPE_TONES[key] || 'bg-ink-100 text-ink-700'}`}>{titleCase(key)}</span>;
}

function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function rsvpStatus(row) {
  const value = row?.my_rsvp;
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.status || '';
}

function rsvpCount(row, key) {
  const counts = row?.rsvp_counts;
  if (counts && typeof counts === 'object') return counts[key] ?? 0;
  return key === 'going' ? Number(counts || 0) : 0;
}

export default function Notices() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('notices');
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ type: '', pinned: '', q: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'events') {
        const events = unwrap(await api('/notices/events')) || [];
        setRows(events);
        setPagination({ page: 1, limit: events.length || 20, total: events.length });
      } else {
        const response = await api('/notices', {
          params: { type: filters.type, pinned: filters.pinned, q: debouncedQuery, page, limit: 20 }
        });
        setRows(unwrap(response) || []);
        setPagination(response.pagination || { page, limit: 20, total: 0 });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [tab, filters.type, filters.pinned, debouncedQuery, page]);

  useEffect(() => {
    load();
  }, [load]);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const changeTab = (nextTab) => {
    setTab(nextTab);
    setPage(1);
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (notice) => {
    setEditing(notice);
    setForm({
      title: notice.title || '',
      body: notice.body || '',
      type: notice.type || 'announcement',
      pinned: Boolean(notice.pinned),
      published_at: toLocalInput(notice.published_at),
      expires_at: toLocalInput(notice.expires_at)
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const saveNotice = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = 'Title is required.';
    if (!form.body.trim()) nextErrors.body = 'Message is required.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      title: form.title.trim(),
      body: form.body.trim(),
      type: form.type,
      pinned: form.pinned,
      published_at: form.published_at || null,
      expires_at: form.expires_at || null
    };

    setSaving(true);
    try {
      if (editing) {
        await api(`/notices/${editing.id}`, { method: 'PATCH', body: payload });
        notify('Notice updated.', 'success');
      } else {
        await api('/notices', { method: 'POST', body: payload });
        notify('Notice published.', 'success');
      }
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

  const archive = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await api(`/notices/${deleteTarget.id}`, { method: 'DELETE' });
      notify('Notice archived.', 'success');
      setDeleteTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const rsvp = async (row, status) => {
    setBusyId(row.id);
    try {
      const result = unwrap(await api(`/notices/${row.id}/rsvp`, { method: 'POST', body: { status } })) || {};
      setRows((current) =>
        current.map((item) => {
          if (item.id !== row.id) return item;
          const previous = rsvpStatus(item);
          const counts = { going: 0, maybe: 0, declined: 0, ...(item.rsvp_counts || {}) };
          if (previous && counts[previous] > 0) counts[previous] -= 1;
          counts[status] = (counts[status] || 0) + 1;
          return {
            ...item,
            my_rsvp: result.status ?? result.my_rsvp ?? status,
            rsvp_counts: result.rsvp_counts ?? counts
          };
        })
      );
      notify(`RSVP set to ${titleCase(status)}.`, 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    {
      key: 'notice',
      label: 'Notice',
      render: (row) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {row.pinned && (
              <span className="badge bg-accent-100 text-accent-700">
                <Pin size={12} aria-hidden="true" /> Pinned
              </span>
            )}
            <p className="font-bold text-ink-900">{row.title}</p>
          </div>
          <p className="mt-1 line-clamp-2 max-w-lg text-xs text-ink-500">{row.body || ''}</p>
        </div>
      )
    },
    { key: 'type', label: 'Type', render: (row) => <NoticeTypeBadge type={row.type} /> },
    {
      key: 'published_at',
      label: 'Published',
      render: (row) => (
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-xs text-ink-700">
            <CalendarDays size={13} aria-hidden="true" />
            {formatDateTime(row.published_at)}
          </p>
          {row.expires_at && <p className="mt-0.5 text-xs text-ink-500">Expires {formatDate(row.expires_at)}</p>}
        </div>
      )
    },
    {
      key: 'rsvp',
      label: 'RSVP',
      render: (row) => (
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700">
            <Users size={14} aria-hidden="true" />
            {rsvpCount(row, 'going')} going
          </span>
          {!isStaff && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {RSVP_STATUSES.map((status) => {
                const current = rsvpStatus(row) === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={current}
                    disabled={busyId === row.id}
                    onClick={() => rsvp(row, status)}
                    className={`min-h-8 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                      current ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-600 hover:bg-ink-100'
                    }`}
                  >
                    {titleCase(status)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) =>
        isStaff ? (
          <div className="flex justify-end gap-1">
            <button
              type="button"
              className="btn-ghost min-h-9 px-2"
              onClick={() => openEdit(row)}
              aria-label={`Edit ${row.title}`}
              title="Edit notice"
            >
              <Pencil size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
              onClick={() => setDeleteTarget(row)}
              aria-label={`Archive ${row.title}`}
              title="Archive notice"
            >
              <Trash2 size={17} aria-hidden="true" />
            </button>
          </div>
        ) : null
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Notice board"
        description="Library announcements, upcoming events, book clubs, and author talks."
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              New notice
            </button>
          )
        }
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Notice types">
        {[
          { id: 'notices', label: 'All notices' },
          { id: 'events', label: 'Events' }
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => changeTab(item.id)}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === item.id ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'notices' && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <SearchField
            value={filters.q}
            onChange={(value) => updateFilter('q', value)}
            placeholder="Search notices"
            className="sm:max-w-xs"
          />
          <select
            value={filters.type}
            onChange={(event) => updateFilter('type', event.target.value)}
            className="field-input sm:w-44"
            aria-label="Filter by notice type"
          >
            <option value="">All types</option>
            {TYPES.map((type) => (
              <option key={type} value={type}>{titleCase(type)}</option>
            ))}
          </select>
          <select
            value={filters.pinned}
            onChange={(event) => updateFilter('pinned', event.target.value)}
            className="field-input sm:w-40"
            aria-label="Filter by pinned status"
          >
            <option value="">Any notice</option>
            <option value="true">Pinned only</option>
            <option value="false">Not pinned</option>
          </select>
          {(filters.q || filters.type || filters.pinned) && (
            <button
              type="button"
              className="btn-ghost self-start"
              onClick={() => {
                setFilters({ type: '', pinned: '', q: '' });
                setPage(1);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              emptyTitle={tab === 'events' ? 'No upcoming events' : 'No notices found'}
              emptyDescription={
                tab === 'events'
                  ? 'Book clubs and author talks will appear here when they are announced.'
                  : 'Try a different search or check back for new announcements.'
              }
              emptyIcon={Megaphone}
              emptyAction={
                isStaff && tab === 'notices' ? (
                  <button type="button" className="btn-primary" onClick={openCreate}>
                    <Plus size={16} aria-hidden="true" />
                    New notice
                  </button>
                ) : null
              }
            />
            {!loading && tab === 'notices' && (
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
        title={editing ? 'Edit notice' : 'Publish a notice'}
        description={editing ? 'Update the message or its visibility.' : 'Share an announcement or event with the library.'}
        size="lg"
      >
        <form onSubmit={saveNotice} noValidate className="space-y-4">
          {formErrors.form && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {formErrors.form}
            </div>
          )}
          <Field label="Title" htmlFor="notice-title" error={formErrors.title} required>
            <input
              id="notice-title"
              className="field-input"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </Field>
          <Field label="Message" htmlFor="notice-body" error={formErrors.body} required>
            <textarea
              id="notice-body"
              rows={5}
              className="field-input resize-y"
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="notice-type" error={formErrors.type}>
              <select
                id="notice-type"
                className="field-input"
                value={form.type}
                onChange={(event) => setForm({ ...form, type: event.target.value })}
              >
                {TYPES.map((type) => (
                  <option key={type} value={type}>{titleCase(type)}</option>
                ))}
              </select>
            </Field>
            <Field label="Publish at" htmlFor="notice-published" error={formErrors.published_at} hint="Leave blank to publish now.">
              <input
                id="notice-published"
                type="datetime-local"
                className="field-input"
                value={form.published_at}
                onChange={(event) => setForm({ ...form, published_at: event.target.value })}
              />
            </Field>
            <Field label="Expires at" htmlFor="notice-expires" error={formErrors.expires_at}>
              <input
                id="notice-expires"
                type="datetime-local"
                className="field-input"
                value={form.expires_at}
                onChange={(event) => setForm({ ...form, expires_at: event.target.value })}
              />
            </Field>
            <div className="flex items-end pb-2.5">
              <label htmlFor="notice-pinned" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-800">
                <input
                  id="notice-pinned"
                  type="checkbox"
                  className="h-4 w-4 accent-brand-700"
                  checked={form.pinned}
                  onChange={(event) => setForm({ ...form, pinned: event.target.checked })}
                />
                Pin to the top of the board
              </label>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Publish notice'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={archive}
        title="Archive this notice?"
        message={`“${deleteTarget?.title || ''}” will be hidden from the board. Its RSVP history will be preserved.`}
        confirmLabel="Archive notice"
        loading={Boolean(busyId)}
      />
    </div>
  );
}
