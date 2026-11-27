import { useCallback, useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, ClipboardCheck, Gift, Handshake, Package, Plus, RefreshCw, Wrench } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const PAGE_SIZE = 12;
const EMPTY_OFFER = { title: '', author: '', isbn: '', condition_grade: 'good', description: '', community_book_id: '' };
const EMPTY_INSPECTION = { condition_grade: 'good', recommendation: 'accepted', notes: '' };
const EMPTY_DECISION = { decision: 'accepted', notes: '' };
const EMPTY_INVENTORY = { barcode: '', shelf_id: '', condition_grade: 'good', notes: '' };
const EMPTY_EXCHANGE = { offer_id: '', notes: '' };

function rowsOf(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.rows || payload.offers || payload.inspections || payload.inventory || payload.items || [];
}

export default function Donations() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('offers');
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', status: '', source: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [action, setAction] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const path = tab === 'offers' ? '/donations/offers' : tab === 'inspections' ? '/donations/inspections' : '/donations/inventory';
      const params = { q: filters.q, status: filters.status, source: filters.source, page, limit: PAGE_SIZE };
      if (tab === 'inspections') params.recommendation = filters.status || undefined;
      const response = await api(path, { params });
      setRows(rowsOf(unwrap(response)));
      setPagination(response.pagination || { page, limit: PAGE_SIZE, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, filters.q, filters.status, filters.source, page]);

  useEffect(() => { load(); }, [load]);

  const changeTab = (next) => { setTab(next); setPage(1); setFilters({ q: '', status: '', source: '' }); };
  const updateFilter = (field, value) => { setFilters((current) => ({ ...current, [field]: value })); setPage(1); };
  const open = (type, row = null) => {
    setAction({ type, row });
    if (type === 'offer') setForm(EMPTY_OFFER);
    if (type === 'inspect') setForm(EMPTY_INSPECTION);
    if (type === 'decide') setForm({ ...EMPTY_DECISION, decision: row?.status === 'needs_repair' ? 'needs_repair' : 'accepted' });
    if (type === 'inventory') setForm(EMPTY_INVENTORY);
    if (type === 'exchange') setForm({ ...EMPTY_EXCHANGE, offer_id: row?.id ? String(row.id) : '' });
  };
  const close = () => { setAction(null); setForm({}); };
  const setField = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!action) return;
    setBusy(true);
    try {
      if (action.type === 'offer') {
        await api('/donations/offers', {
          method: 'POST',
          body: {
            title: form.title.trim(),
            author: form.author.trim(),
            isbn: form.isbn.trim() || undefined,
            condition_grade: form.condition_grade,
            description: form.description.trim() || undefined,
            community_book_id: form.community_book_id ? Number(form.community_book_id) : undefined
          }
        });
        notify('Donation offer submitted for inspection.', 'success');
      } else if (action.type === 'inspect') {
        await api(`/donations/offers/${action.row.id}/inspect`, {
          method: 'POST',
          body: { condition_grade: form.condition_grade, recommendation: form.recommendation, notes: form.notes.trim() || undefined }
        });
        notify('Inspection recorded.', 'success');
      } else if (action.type === 'decide') {
        await api(`/donations/offers/${action.row.id}/decide`, {
          method: 'POST',
          body: { decision: form.decision, notes: form.notes.trim() || undefined }
        });
        notify('Decision saved. No waiver credits are awarded in this module.', 'success');
      } else if (action.type === 'inventory') {
        await api(`/donations/offers/${action.row.id}/add-inventory`, {
          method: 'POST',
          body: {
            barcode: form.barcode.trim() || undefined,
            shelf_id: form.shelf_id ? Number(form.shelf_id) : undefined,
            condition_grade: form.condition_grade,
            notes: form.notes.trim() || undefined
          }
        });
        notify('Book added to separate donated inventory.', 'success');
      } else if (action.type === 'exchange') {
        await api('/donations/exchange', {
          method: 'POST',
          body: { offer_id: Number(form.offer_id), notes: form.notes.trim() || undefined }
        });
        notify('Exchange recorded.', 'success');
      }
      close();
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const offerColumns = [
    {
      key: 'book', label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Unknown author'} · {row.isbn || 'No ISBN'}</p>
        </div>
      )
    },
    { key: 'condition', label: 'Condition', render: (row) => <span className="text-xs text-ink-700">{titleCase(row.condition_grade)}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} label={titleCase(row.status)} /> },
    { key: 'created', label: 'Submitted', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions', label: 'Actions',
      render: (row) => isStaff ? (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => open('inspect', row)}><ClipboardCheck size={14} aria-hidden="true" /> Inspect</button>
          <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => open('decide', row)}><CheckCircle2 size={14} aria-hidden="true" /> Decide</button>
          {row.status === 'accepted' && (
            <>
              <button type="button" className="btn-primary min-h-9 px-3" onClick={() => open('inventory', row)}><Package size={14} aria-hidden="true" /> Inventory</button>
              <button type="button" className="btn-ghost min-h-9 px-3" onClick={() => open('exchange', row)}><Handshake size={14} aria-hidden="true" /> Exchange</button>
            </>
          )}
        </div>
      ) : <span className="text-xs text-ink-500">Awaiting staff review</span>
    }
  ];

  const inspectionColumns = [
    { key: 'book', label: 'Offer', render: (row) => <span className="font-bold text-ink-900">{row.offer_title || `Offer #${row.offer_id}`}</span> },
    { key: 'grade', label: 'Condition', render: (row) => <span className="text-xs text-ink-700">{titleCase(row.condition_grade)}</span> },
    { key: 'recommendation', label: 'Recommendation', render: (row) => <StatusBadge status={row.recommendation} label={titleCase(row.recommendation)} /> },
    { key: 'inspector', label: 'Inspected by', render: (row) => <span className="text-xs text-ink-700">{row.inspected_by_name || 'Staff'}</span> },
    { key: 'at', label: 'When', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.inspected_at)}</span> }
  ];

  const inventoryColumns = [
    {
      key: 'book', label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title || `Book #${row.book_id}`}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Unknown author'} · {row.barcode}</p>
        </div>
      )
    },
    {
      key: 'source', label: 'Source',
      render: (row) => (
        <span className={`badge ${row.source === 'exchange' ? 'bg-violet-100 text-violet-800' : 'bg-emerald-100 text-emerald-700'}`}>
          {titleCase(row.source || 'donation')}
        </span>
      )
    },
    { key: 'condition', label: 'Condition', render: (row) => <span className="text-xs text-ink-700">{titleCase(row.condition_grade)}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} label={titleCase(row.status)} /> }
  ];

  const columns = tab === 'offers' ? offerColumns : tab === 'inspections' ? inspectionColumns : inventoryColumns;
  const tabs = [
    { id: 'offers', label: 'Offers', icon: Gift },
    { id: 'inspections', label: 'Inspections', icon: ClipboardCheck, staffOnly: true },
    { id: 'inventory', label: 'Inventory', icon: Package }
  ].filter((item) => !item.staffOnly || isStaff);

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Donations and book exchange"
        description="Members offer books, staff inspect and approve them, and accepted copies enter a separately tagged donation/exchange inventory. No waiver credits are awarded here."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={load} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
            <button type="button" className="btn-primary" onClick={() => open('offer')}><Plus size={16} aria-hidden="true" /> Offer a book</button>
          </>
        }
      />

      <div className="surface-card mb-5 grid gap-4 p-4 sm:grid-cols-3">
        <StatCard label="Offers" value={pagination.total} icon={Gift} tone="brand" />
        <StatCard label="Moderation" value={isStaff ? 'Staff' : 'Review queue'} icon={ClipboardCheck} tone="amber" hint="Inspection required" />
        <StatCard label="Inventory stream" value="Separate" icon={BookMarked} tone="green" hint="source = donation / exchange" />
      </div>

      <div className="surface-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Donation sections">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => changeTab(item.id)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${tab === item.id ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'}`}
              >
                <item.icon size={16} aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search title or author…" />
            {tab !== 'inspections' && (
              <select className="field-input sm:w-40" aria-label="Filter by status or source" value={tab === 'offers' ? filters.status : filters.source} onChange={(event) => updateFilter(tab === 'offers' ? 'status' : 'source', event.target.value)}>
                <option value="">All</option>
                {(tab === 'offers'
                  ? ['submitted', 'inspected', 'accepted', 'rejected', 'needs_repair', 'converted', 'exchanged']
                  : ['donation', 'exchange']
                ).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            )}
          </div>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              rowKey={(row, index) => row.id ?? index}
              emptyTitle={tab === 'offers' ? 'No donation offers' : tab === 'inspections' ? 'No inspections yet' : 'No donated inventory yet'}
              emptyDescription={tab === 'offers' ? 'Offer a book to start the donation workflow.' : 'Records appear here as staff review offers.'}
            />
            <Pagination page={pagination.page} limit={pagination.limit} total={pagination.total} onPageChange={setPage} />
          </>
        )}
      </div>

      <Modal open={action?.type === 'offer'} onClose={close} title="Offer a book" description="Staff will inspect the copy and decide whether it can enter the catalogue.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Title" htmlFor="offer-title" required><input id="offer-title" className="field-input" value={form.title || ''} onChange={(event) => setField('title', event.target.value)} required maxLength={200} /></Field>
          <Field label="Author" htmlFor="offer-author" required><input id="offer-author" className="field-input" value={form.author || ''} onChange={(event) => setField('author', event.target.value)} required maxLength={190} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ISBN" htmlFor="offer-isbn"><input id="offer-isbn" className="field-input" value={form.isbn || ''} onChange={(event) => setField('isbn', event.target.value)} maxLength={32} /></Field>
            <Field label="Condition" htmlFor="offer-condition">
              <select id="offer-condition" className="field-input" value={form.condition_grade || 'good'} onChange={(event) => setField('condition_grade', event.target.value)}>
                {['new', 'good', 'worn', 'damaged'].map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Community listing ID" htmlFor="offer-community" hint="Optional link to an existing community_books listing.">
            <input id="offer-community" type="number" min="1" className="field-input" value={form.community_book_id || ''} onChange={(event) => setField('community_book_id', event.target.value)} />
          </Field>
          <Field label="Description" htmlFor="offer-description"><textarea id="offer-description" className="field-input" rows="3" value={form.description || ''} onChange={(event) => setField('description', event.target.value)} maxLength={1000} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Submit offer</button>
          </div>
        </form>
      </Modal>

      <Modal open={action?.type === 'inspect'} onClose={close} title="Inspect donation" description={action?.row ? `${action.row.title} by ${action.row.author}` : ''}>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Condition" htmlFor="inspect-grade">
              <select id="inspect-grade" className="field-input" value={form.condition_grade || 'good'} onChange={(event) => setField('condition_grade', event.target.value)}>
                {['new', 'good', 'worn', 'damaged'].map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
              </select>
            </Field>
            <Field label="Recommendation" htmlFor="inspect-recommendation">
              <select id="inspect-recommendation" className="field-input" value={form.recommendation || 'accepted'} onChange={(event) => setField('recommendation', event.target.value)}>
                {['accepted', 'rejected', 'needs_repair'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Inspection notes" htmlFor="inspect-notes"><textarea id="inspect-notes" className="field-input" rows="3" value={form.notes || ''} onChange={(event) => setField('notes', event.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Record inspection</button>
          </div>
        </form>
      </Modal>

      <Modal open={action?.type === 'decide'} onClose={close} title="Decide on donation" description="The decision helper suggests an outcome from the latest inspection.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Decision" htmlFor="decide-status">
            <select id="decide-status" className="field-input" value={form.decision || 'accepted'} onChange={(event) => setField('decision', event.target.value)}>
              {['accepted', 'rejected', 'needs_repair'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
            </select>
          </Field>
          <Field label="Notes" htmlFor="decide-notes"><textarea id="decide-notes" className="field-input" rows="3" value={form.notes || ''} onChange={(event) => setField('notes', event.target.value)} maxLength={500} /></Field>
          <p className="rounded-xl bg-ink-50 p-3 text-xs text-ink-600">No waiver credits are created here. Credits remain part of the community module.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Save decision</button>
          </div>
        </form>
      </Modal>

      <Modal open={action?.type === 'inventory'} onClose={close} title="Add to donated inventory" description="Creates a separate book copy tagged with the donation source.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Barcode" htmlFor="inventory-barcode" hint="Leave blank to generate one."><input id="inventory-barcode" className="field-input" value={form.barcode || ''} onChange={(event) => setField('barcode', event.target.value)} maxLength={80} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shelf ID" htmlFor="inventory-shelf"><input id="inventory-shelf" type="number" min="1" className="field-input" value={form.shelf_id || ''} onChange={(event) => setField('shelf_id', event.target.value)} /></Field>
            <Field label="Condition" htmlFor="inventory-grade">
              <select id="inventory-grade" className="field-input" value={form.condition_grade || 'good'} onChange={(event) => setField('condition_grade', event.target.value)}>
                {['new', 'good', 'worn', 'damaged'].map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Notes" htmlFor="inventory-notes"><textarea id="inventory-notes" className="field-input" rows="3" value={form.notes || ''} onChange={(event) => setField('notes', event.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}><Wrench size={15} aria-hidden="true" /> Add copy</button>
          </div>
        </form>
      </Modal>

      <Modal open={action?.type === 'exchange'} onClose={close} title="Record exchange" description="Staff-mediated exchange of an accepted donation offer.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Offer ID" htmlFor="exchange-offer" required><input id="exchange-offer" type="number" min="1" className="field-input" value={form.offer_id || ''} onChange={(event) => setField('offer_id', event.target.value)} required /></Field>
          <Field label="Notes" htmlFor="exchange-notes"><textarea id="exchange-notes" className="field-input" rows="3" value={form.notes || ''} onChange={(event) => setField('notes', event.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}><Handshake size={15} aria-hidden="true" /> Record exchange</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
