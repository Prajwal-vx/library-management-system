import { useCallback, useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, Gift, Handshake, PackageOpen, Plus, ShieldCheck, Tag, XCircle } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const EMPTY_FORM = { title: '', author: '', isbn: '', condition_grade: '', listing_type: 'donation', description: '' };
const PAGE_SIZE = 12;
const LISTING_TYPES = ['donation', 'swap'];
const STATUSES = ['pending', 'approved', 'declined', 'added_to_catalog'];

const LISTING_TONES = {
  donation: 'bg-emerald-100 text-emerald-700',
  swap: 'bg-violet-100 text-violet-800'
};

function listingId(row) {
  return row?.id ?? row?.listing_id;
}

function ListingBadge({ type }) {
  const key = String(type || 'donation').toLowerCase();
  const Icon = key === 'swap' ? Handshake : Gift;
  return (
    <span className={`badge ${LISTING_TONES[key] || 'bg-ink-100 text-ink-700'}`}>
      <Icon size={12} aria-hidden="true" />
      {titleCase(key)}
    </span>
  );
}

function listingRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.listings || payload.items || payload.rows || payload.books || [];
}

export default function Community() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('browse');

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '', listing_type: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [mine, setMine] = useState([]);
  const [mineLoading, setMineLoading] = useState(false);
  const [mineError, setMineError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decision, setDecision] = useState({ status: 'approved', decision_notes: '', shelf_id: '', tags: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const loadBrowse = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { q: debouncedQuery, status: filters.status, listing_type: filters.listing_type, page, limit: PAGE_SIZE };
      if (tab === 'moderation' && !filters.status) params.status = 'pending';
      const response = await api('/community-books', { params });
      setRows(listingRows(unwrap(response)));
      setPagination(response.pagination || { page, limit: PAGE_SIZE, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedQuery, filters.status, filters.listing_type, page]);

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError('');
    try {
      setMine(listingRows(unwrap(await api('/community-books/mine'))));
    } catch (requestError) {
      setMineError(requestError.message);
      setMine([]);
    } finally {
      setMineLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'browse' || tab === 'moderation') loadBrowse();
    if (tab === 'mine') loadMine();
  }, [tab, loadBrowse, loadMine]);

  const changeTab = (nextTab) => {
    setTab(nextTab);
    setPage(1);
    if (nextTab === 'moderation' && !filters.status) setFilters((current) => ({ ...current, status: 'pending' }));
  };

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
  };

  const createListing = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = 'Title is required.';
    if (!form.author.trim()) nextErrors.author = 'Author is required.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      await api('/community-books', {
        method: 'POST',
        body: {
          title: form.title.trim(),
          author: form.author.trim(),
          isbn: form.isbn.trim() || undefined,
          condition_grade: form.condition_grade.trim() || undefined,
          listing_type: form.listing_type,
          description: form.description.trim() || undefined
        }
      });
      notify('Your listing was submitted for review.', 'success');
      setFormOpen(false);
      await Promise.all([loadMine(), tab === 'browse' ? loadBrowse() : Promise.resolve()]);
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

  const openDecision = (row, status) => {
    setDecisionTarget(row);
    setDecision({
      status,
      decision_notes: row.decision_notes || row.notes || '',
      shelf_id: row.shelf_id ? String(row.shelf_id) : '',
      tags: Array.isArray(row.tags) ? row.tags.join(', ') : row.tags || ''
    });
  };

  const saveDecision = async (event) => {
    event.preventDefault();
    if (!decisionTarget) return;
    setBusy(true);
    try {
      const body = {
        status: decision.status,
        decision_notes: decision.decision_notes.trim() || undefined
      };
      if (decision.status === 'added_to_catalog') {
        if (decision.shelf_id && Number.isInteger(Number(decision.shelf_id))) body.shelf_id = Number(decision.shelf_id);
        const tags = decision.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
        body.tags = tags;
      }
      await api(`/community-books/${listingId(decisionTarget)}/status`, { method: 'PATCH', body });
      notify(`Listing ${titleCase(decision.status).toLowerCase()}.`, 'success');
      setDecisionTarget(null);
      await Promise.all([loadBrowse(), loadMine()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const listingCard = (row) => (
    <article key={listingId(row) ?? row.title} className="surface-card flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
          {String(row.listing_type || 'donation').toLowerCase() === 'swap' ? <Handshake size={20} aria-hidden="true" /> : <Gift size={20} aria-hidden="true" />}
        </span>
        <div className="flex flex-wrap justify-end gap-1.5">
          <ListingBadge type={row.listing_type} />
          <StatusBadge status={String(row.status || 'pending').toLowerCase()} label={titleCase(row.status || 'pending')} />
        </div>
      </div>
      <h2 className="mt-4 font-display text-lg font-bold leading-snug text-ink-900">{row.title || 'Untitled listing'}</h2>
      <p className="mt-1 text-sm text-ink-600">{row.author || 'Unknown author'}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-ink-50 p-3 text-xs">
        <div>
          <dt className="text-ink-500">Condition</dt>
          <dd className="mt-0.5 font-bold text-ink-800">{row.condition_grade || 'Not stated'}</dd>
        </div>
        <div>
          <dt className="text-ink-500">ISBN</dt>
          <dd className="mt-0.5 truncate font-mono font-bold text-ink-800">{row.isbn || '—'}</dd>
        </div>
      </dl>
      <p className="mt-3 line-clamp-3 flex-1 text-sm leading-relaxed text-ink-600">{row.description || 'No description provided.'}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
        <span className="mr-auto text-xs text-ink-500">Listed {formatDate(row.created_at)}</span>
        {isStaff && tab !== 'mine' && (
          <>
            <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openDecision(row, 'approved')} disabled={busy}>
              <CheckCircle2 size={15} aria-hidden="true" /> Approve
            </button>
            <button type="button" className="btn-primary min-h-9 px-3" onClick={() => openDecision(row, 'added_to_catalog')} disabled={busy}>
              <BookMarked size={15} aria-hidden="true" /> Add to catalog
            </button>
            <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => openDecision(row, 'declined')} disabled={busy} aria-label={`Decline ${row.title}`} title="Decline">
              <XCircle size={17} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </article>
  );

  const moderationColumns = [
    {
      key: 'book',
      label: 'Listing',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Unknown author'}</p>
        </div>
      )
    },
    { key: 'type', label: 'Type', render: (row) => <ListingBadge type={row.listing_type} /> },
    { key: 'condition', label: 'Condition', render: (row) => <span className="text-xs text-ink-700">{row.condition_grade || '—'}</span> },
    {
      key: 'member',
      label: 'Offered by',
      render: (row) => <span className="text-xs font-semibold text-ink-700">{row.member_name || row.user_name || 'Member'}</span>
    },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={String(row.status || 'pending').toLowerCase()} label={titleCase(row.status || 'pending')} /> },
    { key: 'created', label: 'Listed', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Decision',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openDecision(row, 'approved')} aria-label={`Approve ${row.title}`} title="Approve">
            <CheckCircle2 size={17} className="text-emerald-700" aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openDecision(row, 'added_to_catalog')} aria-label={`Add ${row.title} to catalog`} title="Add to catalog">
            <BookMarked size={17} className="text-brand-700" aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openDecision(row, 'declined')} aria-label={`Decline ${row.title}`} title="Decline">
            <XCircle size={17} className="text-red-600" aria-hidden="true" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Swap & donate corner"
        description="Offer books you no longer need, find a swap, or help the library grow its shelves."
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            List a book
          </button>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Community listings">
        {[
          { id: 'browse', label: 'Browse' },
          { id: 'mine', label: 'My listings' },
          ...(isStaff ? [{ id: 'moderation', label: 'Staff moderation' }] : [])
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

      {(tab === 'browse' || tab === 'moderation') && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search title, author, or ISBN" className="sm:max-w-xs" />
          <select className="field-input sm:w-44" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)} aria-label="Filter by listing status">
            <option value="">All statuses</option>
            {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
          </select>
          <select className="field-input sm:w-40" value={filters.listing_type} onChange={(event) => updateFilter('listing_type', event.target.value)} aria-label="Filter by listing type">
            <option value="">All types</option>
            {LISTING_TYPES.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
          </select>
          {(filters.q || filters.status || filters.listing_type) && (
            <button type="button" className="btn-ghost self-start" onClick={() => setFilters({ q: '', status: '', listing_type: '' })}>Clear filters</button>
          )}
        </div>
      )}

      {(tab === 'browse' || tab === 'moderation') && (
        <div className="space-y-5">
          {error ? (
            <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={loadBrowse} /></div>
          ) : loading ? (
            tab === 'moderation' ? (
              <div className="surface-card overflow-hidden"><DataTable columns={moderationColumns} rows={[]} loading /></div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
                {[0, 1, 2].map((index) => <div key={index} className="surface-card h-72 animate-pulse bg-ink-50" />)}
              </div>
            )
          ) : rows.length ? (
            tab === 'moderation' ? (
              <section className="surface-card overflow-hidden" aria-label="Listings awaiting review">
                <DataTable
                  columns={moderationColumns}
                  rows={rows}
                  emptyTitle="Nothing to moderate"
                  emptyDescription="New donation and swap listings will show up here."
                  emptyIcon={ShieldCheck}
                />
                <Pagination page={pagination.page || page} limit={pagination.limit || PAGE_SIZE} total={pagination.total || 0} onPageChange={setPage} />
              </section>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rows.map(listingCard)}</div>
            )
          ) : (
            <div className="surface-card overflow-hidden">
              <EmptyState
                icon={PackageOpen}
                title="No listings found"
                description="Try another filter, or list a book to start swapping and donating."
                action={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" /> List a book</button>}
              />
            </div>
          )}
          {!loading && !error && tab === 'browse' && rows.length > 0 && (
            <div className="surface-card">
              <Pagination page={pagination.page || page} limit={pagination.limit || PAGE_SIZE} total={pagination.total || 0} onPageChange={setPage} />
            </div>
          )}
        </div>
      )}

      {tab === 'mine' && (
        <div className="space-y-5">
          {mineError ? (
            <div className="surface-card overflow-hidden"><ErrorState message={mineError} onRetry={loadMine} /></div>
          ) : mineLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((index) => <div key={index} className="surface-card h-72 animate-pulse bg-ink-50" />)}
            </div>
          ) : mine.length ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{mine.map(listingCard)}</div>
          ) : (
            <div className="surface-card overflow-hidden">
              <EmptyState
                icon={PackageOpen}
                title="You have not listed a book yet"
                description="Donate a book to the library or offer it as a swap with another reader."
                action={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" /> List a book</button>}
              />
            </div>
          )}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="List a book"
        description="Offer a book as a donation or a swap. Staff will review it before it goes live."
        size="lg"
      >
        <form onSubmit={createListing} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="community-title" error={formErrors.title} required>
              <input id="community-title" className="field-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </Field>
            <Field label="Author" htmlFor="community-author" error={formErrors.author} required>
              <input id="community-author" className="field-input" value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })} />
            </Field>
            <Field label="ISBN" htmlFor="community-isbn" error={formErrors.isbn}>
              <input id="community-isbn" className="field-input" value={form.isbn} onChange={(event) => setForm({ ...form, isbn: event.target.value })} placeholder="9780132350884" />
            </Field>
            <Field label="Condition" htmlFor="community-condition" error={formErrors.condition_grade} hint="e.g. Like new, Good, Fair">
              <input id="community-condition" className="field-input" value={form.condition_grade} onChange={(event) => setForm({ ...form, condition_grade: event.target.value })} placeholder="Good" />
            </Field>
            <Field label="Listing type" htmlFor="community-type" error={formErrors.listing_type} required>
              <select id="community-type" className="field-input" value={form.listing_type} onChange={(event) => setForm({ ...form, listing_type: event.target.value })}>
                {LISTING_TYPES.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Description" htmlFor="community-description" error={formErrors.description}>
            <textarea
              id="community-description"
              rows={4}
              className="field-input resize-y"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="Tell other readers about the condition or why you are offering it."
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Submit listing
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title="Review listing"
        description={decisionTarget ? `“${decisionTarget.title}” by ${decisionTarget.author || 'unknown author'}` : undefined}
        size="md"
      >
        <form onSubmit={saveDecision} className="space-y-4">
          <Field label="Decision" htmlFor="community-decision-status" required>
            <select
              id="community-decision-status"
              className="field-input"
              value={decision.status}
              onChange={(event) => setDecision({ ...decision, status: event.target.value })}
            >
              <option value="approved">Approve listing</option>
              <option value="declined">Decline listing</option>
              <option value="added_to_catalog">Approve & add to catalog</option>
            </select>
          </Field>
          {decision.status === 'added_to_catalog' && (
            <div className="grid gap-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4 sm:grid-cols-2">
              <Field label="Shelf ID" htmlFor="community-decision-shelf" hint="Optional shelf identifier for the new copy.">
                <input
                  id="community-decision-shelf"
                  type="number"
                  min="1"
                  className="field-input"
                  value={decision.shelf_id}
                  onChange={(event) => setDecision({ ...decision, shelf_id: event.target.value })}
                  placeholder="e.g. 7"
                />
              </Field>
              <Field label="Tags" htmlFor="community-decision-tags" hint="Comma-separated, e.g. fiction, donated">
                <input
                  id="community-decision-tags"
                  className="field-input"
                  value={decision.tags}
                  onChange={(event) => setDecision({ ...decision, tags: event.target.value })}
                  placeholder="fiction, donated"
                />
              </Field>
            </div>
          )}
          <Field label="Decision notes" htmlFor="community-decision-notes" hint="Optional message recorded with the decision.">
            <textarea
              id="community-decision-notes"
              rows={3}
              className="field-input resize-y"
              value={decision.decision_notes}
              onChange={(event) => setDecision({ ...decision, decision_notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setDecisionTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              {decision.status === 'added_to_catalog' ? <Tag size={16} aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
              Save decision
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
