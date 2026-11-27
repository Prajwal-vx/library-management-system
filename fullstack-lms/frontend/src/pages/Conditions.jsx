import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  Eye,
  Flag,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const GRADES = ['new', 'good', 'worn', 'damaged'];
const STAGES = ['issue', 'return', 'inspection'];
const EMPTY_LOG = { copy_id: '', loan_id: '', stage: 'inspection', condition_grade: 'good', notes: '' };
const EMPTY_FLAG = { needs_repair: false, needs_replacement: false, condition_grade: '', notes: '' };

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.history)) return value.history;
  return [];
}

function extractRows(response) {
  const data = unwrap(response);
  const pagination = response?.pagination || data?.pagination || {};
  if (Array.isArray(data)) return { rows: data, pagination };
  if (Array.isArray(data?.rows)) return { rows: data.rows, pagination };
  if (Array.isArray(data?.items)) return { rows: data.items, pagination };
  if (Array.isArray(data?.copies)) return { rows: data.copies, pagination };
  return { rows: [], pagination };
}

function GradeBadge({ grade }) {
  const key = String(grade || '').toLowerCase();
  const tones = {
    new: 'bg-violet-100 text-violet-800',
    good: 'bg-emerald-100 text-emerald-800',
    worn: 'bg-accent-100 text-accent-700',
    damaged: 'bg-red-100 text-red-700'
  };
  return <span className={`badge ${tones[key] || 'bg-ink-100 text-ink-700'}`}>{key ? titleCase(key) : 'Not graded'}</span>;
}

function FlagBadges({ row }) {
  if (!row.needs_repair && !row.needs_replacement) return <span className="text-xs text-ink-400">None</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {row.needs_repair && <span className="badge bg-accent-100 text-accent-700">Repair</span>}
      {row.needs_replacement && <span className="badge bg-red-100 text-red-700">Replace</span>}
    </div>
  );
}

export default function Conditions() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ status: 'all', q: '', grade: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [detailCopyId, setDetailCopyId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [logOpen, setLogOpen] = useState(false);
  const [logForm, setLogForm] = useState(EMPTY_LOG);
  const [logErrors, setLogErrors] = useState({});
  const [logSaving, setLogSaving] = useState(false);

  const [flagTarget, setFlagTarget] = useState(null);
  const [flagForm, setFlagForm] = useState(EMPTY_FLAG);
  const [flagErrors, setFlagErrors] = useState({});
  const [flagSaving, setFlagSaving] = useState(false);

  const [repairTarget, setRepairTarget] = useState(null);
  const [repairing, setRepairing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/conditions', {
        params: { status: filters.status, q: debouncedQuery, page, limit: 20 }
      });
      const result = extractRows(response);
      setRows(result.rows);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filters.status, debouncedQuery, page]);

  const loadDetail = useCallback(async (copyId) => {
    if (!copyId) return;
    setDetailLoading(true);
    setDetailError('');
    try {
      const response = unwrap(await api(`/conditions/${encodeURIComponent(copyId)}`));
      const data = Array.isArray(response) ? response[0] : response;
      setDetail({
        copy: data?.copy || data || {},
        history: toArray(data?.history || data?.timeline || data?.events)
      });
    } catch (requestError) {
      setDetailError(requestError.message);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleRows = useMemo(
    () => (filters.grade ? rows.filter((row) => String(row.condition_grade || '').toLowerCase() === filters.grade) : rows),
    [rows, filters.grade]
  );
  const counts = useMemo(
    () => ({
      repair: rows.filter((row) => row.needs_repair).length,
      replacement: rows.filter((row) => row.needs_replacement).length,
      damaged: rows.filter((row) => String(row.condition_grade || '').toLowerCase() === 'damaged').length
    }),
    [rows]
  );

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const openDetail = (row) => {
    const copyId = row.copy_id ?? row.id;
    setDetailCopyId(copyId);
    setDetail(null);
    loadDetail(copyId);
  };

  const closeDetail = () => {
    if (repairTarget) return;
    setDetailCopyId(null);
    setDetail(null);
  };

  const openLog = (row) => {
    setLogForm({ ...EMPTY_LOG, copy_id: String(row.copy_id ?? row.id ?? '') });
    setLogErrors({});
    setLogOpen(true);
  };

  const submitLog = async (event) => {
    event.preventDefault();
    const copyId = Number(logForm.copy_id);
    const loanId = logForm.loan_id === '' ? null : Number(logForm.loan_id);
    const errors = {};
    if (!Number.isInteger(copyId) || copyId <= 0) errors.copy_id = 'A valid copy ID is required.';
    if (loanId !== null && (!Number.isInteger(loanId) || loanId <= 0)) errors.loan_id = 'Enter a valid loan ID.';
    if (!STAGES.includes(logForm.stage)) errors.stage = 'Choose a valid stage.';
    if (!GRADES.includes(logForm.condition_grade)) errors.condition_grade = 'Choose a valid condition grade.';
    setLogErrors(errors);
    if (Object.keys(errors).length) return;

    setLogSaving(true);
    setLogErrors({});
    try {
      const payload = {
        copy_id: copyId,
        stage: logForm.stage,
        condition_grade: logForm.condition_grade,
        notes: logForm.notes.trim()
      };
      if (loanId !== null) payload.loan_id = loanId;
      await api('/conditions/log', { method: 'POST', body: payload });
      notify('Condition logged successfully.', 'success');
      setLogOpen(false);
      await load();
      if (detailCopyId) await loadDetail(detailCopyId);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setLogErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setLogSaving(false);
    }
  };

  const openFlag = (row) => {
    setFlagTarget(row);
    setFlagForm({
      needs_repair: Boolean(row.needs_repair),
      needs_replacement: Boolean(row.needs_replacement),
      condition_grade: '',
      notes: ''
    });
    setFlagErrors({});
  };

  const submitFlags = async (event) => {
    event.preventDefault();
    if (!flagTarget) return;
    setFlagSaving(true);
    setFlagErrors({});
    try {
      const payload = {
        needs_repair: flagForm.needs_repair,
        needs_replacement: flagForm.needs_replacement,
        notes: flagForm.notes.trim()
      };
      if (flagForm.condition_grade) payload.condition_grade = flagForm.condition_grade;
      await api(`/conditions/${encodeURIComponent(flagTarget.copy_id ?? flagTarget.id)}/flags`, { method: 'POST', body: payload });
      notify('Condition flags updated.', 'success');
      setFlagTarget(null);
      await load();
      if (detailCopyId) await loadDetail(detailCopyId);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setFlagErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setFlagSaving(false);
    }
  };

  const repair = async () => {
    if (!repairTarget) return;
    const copyId = repairTarget.copy_id ?? repairTarget.id ?? detailCopyId;
    setRepairing(true);
    try {
      await api(`/conditions/${encodeURIComponent(copyId)}/repair`, { method: 'POST', body: {} });
      notify('Copy marked as repaired and ready for use.', 'success');
      setRepairTarget(null);
      await load();
      if (detailCopyId) await loadDetail(detailCopyId);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setRepairing(false);
    }
  };

  const columns = [
    {
      key: 'copy',
      label: 'Copy',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-mono text-xs font-bold text-ink-900">{row.barcode || `Copy #${row.copy_id ?? row.id}`}</p>
          <p className="truncate text-xs text-ink-500">Copy ID {row.copy_id ?? row.id ?? '—'}</p>
        </div>
      )
    },
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title || `Book #${row.book_id ?? '—'}`}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Author not listed'}</p>
        </div>
      )
    },
    { key: 'grade', label: 'Condition', render: (row) => <GradeBadge grade={row.condition_grade} /> },
    { key: 'flags', label: 'Flags', render: (row) => <FlagBadges row={row} /> },
    { key: 'updated', label: 'Updated', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.condition_updated_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openDetail(row)} aria-label={`View condition history for copy ${row.copy_id ?? row.id}`} title="View details">
            <Eye size={16} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openLog(row)} aria-label={`Log a condition for copy ${row.copy_id ?? row.id}`} title="Log condition">
            <ClipboardList size={16} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openFlag(row)} aria-label={`Change flags for copy ${row.copy_id ?? row.id}`} title="Set flags">
            <Flag size={16} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50" onClick={() => setRepairTarget(row)} aria-label={`Mark copy ${row.copy_id ?? row.id} as repaired`} title="Mark repaired">
            <Wrench size={16} aria-hidden="true" />
          </button>
        </div>
      )
    }
  ];

  if (!isStaff) {
    return (
      <div>
        <PageHeader eyebrow="Catalogue" title="Copy conditions" description="Track the physical condition of library copies." />
        <div className="surface-card p-5"><ErrorState message="Copy condition management is available to library staff only." /></div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Catalogue"
        title="Copy conditions"
        description="Inspect copy condition grades, log checks, manage repair flags, and close out repairs."
        actions={
          <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <section className="mb-5 grid gap-4 sm:grid-cols-3" aria-label="Condition summary on this page">
        <button type="button" className="surface-card p-5 text-left" onClick={() => updateFilter('status', 'needs_repair')}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Needs repair</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{counts.repair}</p>
              <p className="mt-1 text-xs text-ink-500">View repair queue →</p>
            </div>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent-100 text-accent-700"><Wrench size={19} aria-hidden="true" /></span>
          </div>
        </button>
        <button type="button" className="surface-card p-5 text-left" onClick={() => updateFilter('status', 'needs_replacement')}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Needs replacement</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{counts.replacement}</p>
              <p className="mt-1 text-xs text-ink-500">View replacement queue →</p>
            </div>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-red-100 text-red-700"><AlertTriangle size={19} aria-hidden="true" /></span>
          </div>
        </button>
        <button type="button" className="surface-card p-5 text-left" onClick={() => { setFilters({ status: 'all', q: filters.q, grade: 'damaged' }); setPage(1); }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Damaged (this page)</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{counts.damaged}</p>
              <p className="mt-1 text-xs text-ink-500">Filter to damaged copies →</p>
            </div>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-100 text-orange-800"><ShieldCheck size={19} aria-hidden="true" /></span>
          </div>
        </button>
      </section>

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-64">
          <label htmlFor="conditions-search" className="sr-only">Search copies</label>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            id="conditions-search"
            type="search"
            className="field-input pl-9"
            value={filters.q}
            onChange={(event) => updateFilter('q', event.target.value)}
            placeholder="Search title, author, or barcode"
          />
        </div>
        <select
          className="field-input sm:w-52"
          aria-label="Filter by status flag"
          value={filters.status}
          onChange={(event) => updateFilter('status', event.target.value)}
        >
          <option value="all">All copies</option>
          <option value="needs_repair">Needs repair</option>
          <option value="needs_replacement">Needs replacement</option>
        </select>
        <select
          className="field-input sm:w-44"
          aria-label="Filter by condition grade on this page"
          value={filters.grade}
          onChange={(event) => updateFilter('grade', event.target.value)}
        >
          <option value="">All grades</option>
          {GRADES.map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
        </select>
        {(filters.q || filters.status !== 'all' || filters.grade) && (
          <button type="button" className="btn-ghost self-start" onClick={() => { setFilters({ status: 'all', q: '', grade: '' }); setPage(1); }}>
            Clear filters
          </button>
        )}
      </div>

      <section className="surface-card overflow-hidden" aria-label="Copy condition list">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={visibleRows}
              loading={loading}
              emptyTitle={filters.grade ? 'No copies with this grade on this page' : 'No copies found'}
              emptyDescription="Try a different search or status filter."
              emptyIcon={ClipboardList}
            />
            {!loading && (
              <>
                {filters.grade && <p className="border-t border-ink-200 px-5 py-2 text-xs text-ink-500">Grade filtering applies to the current page only.</p>}
                <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
              </>
            )}
          </>
        )}
      </section>

      <Modal
        open={Boolean(detailCopyId)}
        onClose={closeDetail}
        title={detail?.copy?.barcode ? `Copy ${detail.copy.barcode}` : 'Copy condition'}
        description={detail?.copy?.title ? `${detail.copy.title}${detail.copy.author ? ` · ${detail.copy.author}` : ''}` : 'Condition history for this copy'}
        size="lg"
      >
        {detailLoading ? (
          <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => loadDetail(detailCopyId)} />
        ) : !detail ? (
          <EmptyState icon={ClipboardList} title="No condition record" description="This copy has no condition history yet." />
        ) : (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Current grade</p>
                <div className="mt-1.5"><GradeBadge grade={detail.copy.condition_grade} /></div>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Flags</p>
                <div className="mt-1.5"><FlagBadges row={detail.copy} /></div>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Last updated</p>
                <p className="mt-1.5 text-sm font-semibold text-ink-800">{formatDateTime(detail.copy.condition_updated_at)}</p>
              </div>
            </div>

            {detail.copy.condition_notes && (
              <div className="rounded-xl border border-ink-200 p-4 text-sm text-ink-700">
                <p className="mb-1 font-bold text-ink-900">Condition notes</p>
                {detail.copy.condition_notes}
              </div>
            )}

            <section aria-labelledby="condition-history-heading">
              <h3 id="condition-history-heading" className="mb-4 text-sm font-bold text-ink-900">Condition timeline</h3>
              {detail.history.length === 0 ? (
                <EmptyState icon={ClipboardList} title="No logged checks" description="Log a condition check to start this copy's history." />
              ) : (
                <ol className="ml-3 space-y-5 border-l border-ink-200 pl-6">
                  {detail.history.map((entry, index) => (
                    <li key={entry.id ?? index} className="relative">
                      <span className="absolute -left-8 grid h-4 w-4 place-items-center rounded-full border-2 border-brand-600 bg-brand-600" aria-hidden="true" />
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink-900">{titleCase(entry.stage || 'inspection')}</p>
                        <GradeBadge grade={entry.condition_grade} />
                      </div>
                      <p className="text-xs text-ink-500">{formatDateTime(entry.created_at || entry.logged_at)}</p>
                      {entry.notes && <p className="mt-1 text-sm text-ink-700">{entry.notes}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
              <button type="button" className="btn-secondary" onClick={() => openLog({ copy_id: detailCopyId })}>
                <ClipboardList size={16} aria-hidden="true" />
                Log condition
              </button>
              <button type="button" className="btn-secondary" onClick={() => openFlag(detail.copy)}>
                <Flag size={16} aria-hidden="true" />
                Edit flags
              </button>
              {(detail.copy.needs_repair || detail.copy.needs_replacement) && (
                <button type="button" className="btn-primary" onClick={() => setRepairTarget({ copy_id: detailCopyId })} disabled={repairing}>
                  <Wrench size={16} aria-hidden="true" />
                  Mark repaired
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={logOpen} onClose={() => setLogOpen(false)} title="Log a condition check" description="Record the grade observed at issue, return, or inspection." size="md">
        <form onSubmit={submitLog} noValidate className="space-y-4">
          {logErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{logErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Copy ID" htmlFor="condition-copy-id" error={logErrors.copy_id} required>
              <input id="condition-copy-id" type="number" min="1" className="field-input" value={logForm.copy_id} onChange={(event) => setLogForm({ ...logForm, copy_id: event.target.value })} />
            </Field>
            <Field label="Loan ID" htmlFor="condition-loan-id" error={logErrors.loan_id} hint="Optional — link this check to a loan.">
              <input id="condition-loan-id" type="number" min="1" className="field-input" value={logForm.loan_id} onChange={(event) => setLogForm({ ...logForm, loan_id: event.target.value })} placeholder="Optional" />
            </Field>
            <Field label="Stage" htmlFor="condition-stage" error={logErrors.stage} required>
              <select id="condition-stage" className="field-input" value={logForm.stage} onChange={(event) => setLogForm({ ...logForm, stage: event.target.value })}>
                {STAGES.map((stage) => <option key={stage} value={stage}>{titleCase(stage)}</option>)}
              </select>
            </Field>
            <Field label="Condition grade" htmlFor="condition-grade" error={logErrors.condition_grade} required>
              <select id="condition-grade" className="field-input" value={logForm.condition_grade} onChange={(event) => setLogForm({ ...logForm, condition_grade: event.target.value })}>
                {GRADES.map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Notes" htmlFor="condition-notes">
            <textarea id="condition-notes" rows={3} className="field-input resize-y" value={logForm.notes} onChange={(event) => setLogForm({ ...logForm, notes: event.target.value })} placeholder="Describe any wear or damage observed" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setLogOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={logSaving}>
              {logSaving && <Spinner size={16} />}
              Save condition
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(flagTarget)} onClose={() => setFlagTarget(null)} title="Set condition flags" description={flagTarget ? `Copy ${flagTarget.copy_id ?? flagTarget.id ?? ''} · ${flagTarget.title || ''}` : ''} size="sm">
        <form onSubmit={submitFlags} noValidate className="space-y-4">
          {flagErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{flagErrors.form}</div>}
          <label className="flex items-start gap-3 rounded-xl border border-ink-200 p-3">
            <input type="checkbox" className="mt-1" checked={flagForm.needs_repair} onChange={(event) => setFlagForm({ ...flagForm, needs_repair: event.target.checked })} />
            <span><span className="block text-sm font-semibold text-ink-800">Needs repair</span><span className="block text-xs text-ink-500">Flag the copy for maintenance.</span></span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-ink-200 p-3">
            <input type="checkbox" className="mt-1" checked={flagForm.needs_replacement} onChange={(event) => setFlagForm({ ...flagForm, needs_replacement: event.target.checked })} />
            <span><span className="block text-sm font-semibold text-ink-800">Needs replacement</span><span className="block text-xs text-ink-500">Flag the copy for replacement.</span></span>
          </label>
          <Field label="Update grade" htmlFor="flag-grade" hint="Optional — leave blank to keep the current grade.">
            <select id="flag-grade" className="field-input" value={flagForm.condition_grade} onChange={(event) => setFlagForm({ ...flagForm, condition_grade: event.target.value })}>
              <option value="">Keep current grade</option>
              {GRADES.map((grade) => <option key={grade} value={grade}>{titleCase(grade)}</option>)}
            </select>
          </Field>
          <Field label="Notes" htmlFor="flag-notes">
            <textarea id="flag-notes" rows={3} className="field-input resize-y" value={flagForm.notes} onChange={(event) => setFlagForm({ ...flagForm, notes: event.target.value })} placeholder="Why are these flags needed?" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setFlagTarget(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={flagSaving}>
              {flagSaving && <Spinner size={16} />}
              Save flags
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(repairTarget)}
        onClose={() => setRepairTarget(null)}
        onConfirm={repair}
        title="Mark this copy as repaired?"
        message="Repair and replacement flags will be cleared and the copy will be returned to good condition."
        confirmLabel="Mark repaired"
        destructive={false}
        loading={repairing}
      />
    </div>
  );
}
