import { useCallback, useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Download,
  FileSearch,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Spinner,
  StatCard
} from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const MAX_BATCH = 500;
const EMPTY_AUDIT = { title: '', shelf_id: '', notes: '' };
const FINDING_TYPES = ['missing', 'misplaced', 'duplicate', 'wrong_category', 'unrecognized'];

function extractRows(response) {
  const data = unwrap(response);
  const pagination = response?.pagination || data?.pagination || {};
  if (Array.isArray(data)) return { rows: data, pagination };
  if (Array.isArray(data?.rows)) return { rows: data.rows, pagination };
  return { rows: [], pagination };
}

function statusBadge(status) {
  const key = String(status || '').toLowerCase();
  const tones = {
    draft: 'bg-ink-100 text-ink-700',
    in_progress: 'bg-sky-100 text-sky-800',
    analyzed: 'bg-violet-100 text-violet-800',
    verified: 'bg-emerald-100 text-emerald-800',
    closed: 'bg-ink-100 text-ink-700'
  };
  return <span className={`badge ${tones[key] || tones.draft}`}>{titleCase(key) || '—'}</span>;
}

function findingBadge(type) {
  const key = String(type || '').toLowerCase();
  const tones = {
    missing: 'bg-red-100 text-red-700',
    misplaced: 'bg-accent-100 text-accent-700',
    duplicate: 'bg-violet-100 text-violet-800',
    wrong_category: 'bg-orange-100 text-orange-800',
    unrecognized: 'bg-ink-100 text-ink-700'
  };
  return <span className={`badge ${tones[key] || tones.unrecognized}`}>{titleCase(key)}</span>;
}

export default function InventoryAudit() {
  const { notify } = useToast();

  const [audits, setAudits] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ status: 'all', q: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_AUDIT);
  const [createErrors, setCreateErrors] = useState({});
  const [creating, setCreating] = useState(false);

  const [selectedId, setSelectedId] = useState(null);
  const [audit, setAudit] = useState(null);
  const [scanText, setScanText] = useState('');
  const [scanShelf, setScanShelf] = useState('');
  const [scanCategory, setScanCategory] = useState('');
  const [scanning, setScanning] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [scanError, setScanError] = useState('');

  const [findings, setFindings] = useState([]);
  const [findingPagination, setFindingPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [findingPage, setFindingPage] = useState(1);
  const [findingFilter, setFindingFilter] = useState('all');
  const [findingsLoading, setFindingsLoading] = useState(false);

  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/inventory-audits', {
        params: {
          status: filters.status === 'all' ? undefined : filters.status,
          q: filters.q || undefined,
          page,
          limit: 20
        }
      });
      const result = extractRows(response);
      setAudits(result.rows);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
      setAudits([]);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  const loadDetail = useCallback(async (id) => {
    try {
      setAudit(unwrap(await api(`/inventory-audits/${id}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  }, [notify]);

  const loadFindings = useCallback(async (id) => {
    setFindingsLoading(true);
    try {
      const response = await api(`/inventory-audits/${id}/findings`, {
        params: {
          status: 'open',
          finding_type: findingFilter === 'all' ? undefined : findingFilter,
          page: findingPage,
          limit: 20
        }
      });
      const result = extractRows(response);
      setFindings(result.rows);
      setFindingPagination(result.pagination);
    } catch (requestError) {
      notify(requestError.message, 'error');
      setFindings([]);
    } finally {
      setFindingsLoading(false);
    }
  }, [findingFilter, findingPage, notify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
      loadFindings(selectedId);
    }
  }, [selectedId, loadDetail, loadFindings]);

  const openAudit = (row) => {
    setSelectedId(row.id);
    setScanText('');
    setScanError('');
    setAnalysis(null);
    setFindingPage(1);
  };

  const closeAudit = () => {
    setSelectedId(null);
    setAudit(null);
    setFindings([]);
    setAnalysis(null);
  };

  const submitCreate = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!createForm.title.trim()) errors.title = 'Give this audit a title.';
    if (createForm.shelf_id && !Number.isInteger(Number(createForm.shelf_id))) errors.shelf_id = 'Enter a numeric shelf ID.';
    setCreateErrors(errors);
    if (Object.keys(errors).length) return;

    setCreating(true);
    try {
      const created = unwrap(await api('/inventory-audits', {
        method: 'POST',
        body: {
          title: createForm.title.trim(),
          shelf_id: createForm.shelf_id ? Number(createForm.shelf_id) : null,
          notes: createForm.notes.trim() || null
        }
      }));
      setCreateOpen(false);
      setCreateForm(EMPTY_AUDIT);
      notify(`Audit #${created?.id ?? ''} created.`, 'success');
      await load();
      openAudit(created);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setCreateErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setCreating(false);
    }
  };

  const submitScans = async (event) => {
    event.preventDefault();
    const barcodes = scanText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!barcodes.length) {
      setScanError('Paste or type at least one barcode.');
      return;
    }
    if (barcodes.length > MAX_BATCH) {
      setScanError(`A batch may contain at most ${MAX_BATCH} scans.`);
      return;
    }
    setScanError('');
    setScanning(true);
    try {
      const result = unwrap(await api(`/inventory-audits/${selectedId}/scans`, {
        method: 'POST',
        body: {
          scans: barcodes.map((barcode) => ({
            barcode,
            shelf_id: scanShelf ? Number(scanShelf) : null,
            category_id: scanCategory ? Number(scanCategory) : null
          }))
        }
      }));
      setScanText('');
      notify(`${result?.added ?? barcodes.length} scans added.`, 'success');
      await Promise.all([loadDetail(selectedId), load(), loadFindings(selectedId)]);
    } catch (requestError) {
      setScanError(requestError.message);
    } finally {
      setScanning(false);
    }
  };

  const runAnalysis = async () => {
    if (!selectedId) return;
    setAnalyzing(true);
    try {
      const result = unwrap(await api(`/inventory-audits/${selectedId}/analyze`, { method: 'POST' }));
      setAnalysis(result?.summary || null);
      notify('Scan analysis complete.', 'success');
      await Promise.all([loadDetail(selectedId), loadFindings(selectedId), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const submitVerification = async (decision) => {
    if (!verifyTarget) return;
    setVerifying(true);
    try {
      await api(`/inventory-audits/findings/${verifyTarget.id}/verify`, {
        method: 'POST',
        body: { decision, notes: verifyNotes.trim() || null }
      });
      notify(`Finding marked ${decision}.`, 'success');
      setVerifyTarget(null);
      setVerifyNotes('');
      await Promise.all([loadFindings(selectedId), loadDetail(selectedId), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setVerifying(false);
    }
  };

  const downloadReport = async () => {
    if (!selectedId) return;
    try {
      await downloadCsv(`/inventory-audits/${selectedId}/report.csv`, {}, `inventory-audit-${selectedId}.csv`);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Smart inventory"
        title="Shelf audit"
        description="Scan barcodes from a phone, compare them with the catalogue, and verify findings before closing an audit. Missing, misplaced, duplicate and wrongly categorised copies are detected server-side."
        actions={
          <button type="button" className="btn-primary min-h-11" onClick={() => { setCreateForm(EMPTY_AUDIT); setCreateErrors({}); setCreateOpen(true); }}>
            <ClipboardCheck size={16} aria-hidden="true" /> New audit
          </button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Audits" value={pagination.total || 0} icon={ClipboardCheck} />
        <StatCard label="In progress" value={audits.filter((row) => row.status === 'in_progress').length} icon={ScanLine} tone="blue" hint="On this page" />
        <StatCard label="Open findings" value={audits.reduce((sum, row) => sum + Number(row.open_finding_count || 0), 0)} icon={FileSearch} tone="amber" hint="On this page" />
      </div>

      <section className="surface-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-ink-900">Audit history</h2>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search audits</span>
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                type="search"
                className="field-input min-h-10 pl-9"
                placeholder="Search title or shelf"
                value={filters.q}
                onChange={(event) => { setFilters((current) => ({ ...current, q: event.target.value })); setPage(1); }}
              />
            </label>
            <select
              aria-label="Filter by status"
              className="field-input min-h-10 w-auto"
              value={filters.status}
              onChange={(event) => { setFilters((current) => ({ ...current, status: event.target.value })); setPage(1); }}
            >
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="in_progress">In progress</option>
              <option value="analyzed">Analyzed</option>
              <option value="verified">Verified</option>
            </select>
          </div>
        </div>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <DataTable
            loading={loading}
            rows={audits}
            onRowClick={openAudit}
            columns={[
              { label: 'Title', key: 'title', render: (row) => <span className="font-semibold text-ink-900">{row.title}</span> },
              { label: 'Shelf', key: 'shelf_name', render: (row) => row.shelf_name || row.shelf_code || 'All shelves' },
              { label: 'Status', key: 'status', render: (row) => statusBadge(row.status) },
              { label: 'Scans', key: 'scan_count', render: (row) => row.scan_count ?? 0 },
              { label: 'Open findings', key: 'open_finding_count', render: (row) => row.open_finding_count ?? 0 },
              { label: 'Created', key: 'created_at', render: (row) => formatDateTime(row.created_at) }
            ]}
            emptyTitle="No audits yet"
            emptyDescription="Create an audit to start scanning a shelf."
            emptyIcon={ClipboardCheck}
          />
        )}
        <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
      </section>

      {selectedId && (
        <section className="surface-card mt-6 p-5">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-ink-900">{audit?.title || `Audit #${selectedId}`}</h2>
                {statusBadge(audit?.status)}
              </div>
              <p className="mt-1 text-xs text-ink-500">
                {audit?.shelf_name ? `Shelf ${audit.shelf_name} · ` : ''}Created {formatDateTime(audit?.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary min-h-10" onClick={downloadReport}>
                <Download size={16} aria-hidden="true" /> CSV report
              </button>
              <button type="button" className="btn-secondary min-h-10" onClick={closeAudit}>
                <X size={16} aria-hidden="true" /> Close view
              </button>
            </div>
          </div>

          {analysis && (
            <div className="mb-5 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2 lg:grid-cols-5">
              {FINDING_TYPES.map((type) => (
                <div key={type}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{titleCase(type)}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-ink-900">{analysis[type] || 0}</p>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={submitScans} className="space-y-4">
              <div className="flex items-center gap-2">
                <ScanLine size={18} className="text-brand-700" aria-hidden="true" />
                <h3 className="text-base font-bold text-ink-900">Scan shelves</h3>
              </div>
              <Field
                label="Barcodes (one per line)"
                htmlFor="scan-lines"
                hint={`Paste up to ${MAX_BATCH} barcodes from a phone scanner or keyboard wedge.`}
              >
                <textarea
                  id="scan-lines"
                  className="field-input min-h-40 font-mono text-sm"
                  value={scanText}
                  onChange={(event) => { setScanText(event.target.value); setScanError(''); }}
                  placeholder={'COPY-1001\nCOPY-1002\nCOPY-1003'}
                  spellCheck="false"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Shelf ID (optional)" htmlFor="scan-shelf">
                  <input
                    id="scan-shelf"
                    type="number"
                    min="1"
                    className="field-input min-h-11"
                    value={scanShelf}
                    onChange={(event) => setScanShelf(event.target.value)}
                  />
                </Field>
                <Field label="Category ID (optional)" htmlFor="scan-category">
                  <input
                    id="scan-category"
                    type="number"
                    min="1"
                    className="field-input min-h-11"
                    value={scanCategory}
                    onChange={(event) => setScanCategory(event.target.value)}
                  />
                </Field>
              </div>
              {scanError && <p className="text-sm font-medium text-red-600" role="alert">{scanError}</p>}
              <div className="flex flex-col gap-2 sm:flex-row">
                <button type="submit" className="btn-primary min-h-11 flex-1" disabled={scanning || ['verified', 'closed'].includes(audit?.status)}>
                  {scanning ? <Spinner size={16} /> : <ScanLine size={16} aria-hidden="true" />} Add scans
                </button>
                <button type="button" className="btn-secondary min-h-11 flex-1" onClick={runAnalysis} disabled={analyzing || scanning}>
                  {analyzing ? <Spinner size={16} /> : <Sparkles size={16} aria-hidden="true" />} Analyze
                </button>
              </div>
              <p className="text-xs text-ink-500">
                Analysis compares scans against active catalogued copies. Issued and lost copies are not treated as missing.
              </p>
            </form>

            <div>
              <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="flex items-center gap-2 text-base font-bold text-ink-900">
                  <FileSearch size={18} className="text-brand-700" aria-hidden="true" /> Findings
                </h3>
                <select
                  aria-label="Filter findings"
                  className="field-input min-h-10 w-auto"
                  value={findingFilter}
                  onChange={(event) => { setFindingFilter(event.target.value); setFindingPage(1); }}
                >
                  <option value="all">All types</option>
                  {FINDING_TYPES.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
                </select>
              </div>
              <div className="rounded-xl border border-ink-200">
                {findingsLoading ? (
                  <div className="p-5"><Spinner /></div>
                ) : findings.length ? (
                  <ul className="divide-y divide-ink-100">
                    {findings.map((finding) => (
                      <li key={finding.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {findingBadge(finding.finding_type)}
                            <span className="font-mono text-xs text-ink-600">{finding.barcode}</span>
                          </div>
                          <p className="mt-1.5 text-sm text-ink-700">{finding.details || 'No details recorded.'}</p>
                        </div>
                        <button
                          type="button"
                          className="btn-secondary min-h-10 shrink-0"
                          onClick={() => { setVerifyTarget(finding); setVerifyNotes(''); }}
                        >
                          <ShieldCheck size={15} aria-hidden="true" /> Review
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={ShieldCheck} title="No open findings" description="Run an analysis to compare your scans with the catalogue." />
                )}
              </div>
              <Pagination
                page={findingPagination.page || findingPage}
                limit={findingPagination.limit || 20}
                total={findingPagination.total || 0}
                onPageChange={setFindingPage}
              />
            </div>
          </div>
        </section>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create inventory audit"
        description="Optionally scope the audit to one shelf; leave shelf blank to audit the whole catalogue."
      >
        <form onSubmit={submitCreate} className="space-y-4">
          <Field label="Title" htmlFor="audit-title" error={createErrors.title} required>
            <input
              id="audit-title"
              className="field-input min-h-11"
              value={createForm.title}
              onChange={(event) => setCreateForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="e.g. Level 2 — section A"
            />
          </Field>
          <Field label="Shelf ID" htmlFor="audit-shelf" error={createErrors.shelf_id}>
            <input
              id="audit-shelf"
              type="number"
              min="1"
              className="field-input min-h-11"
              value={createForm.shelf_id}
              onChange={(event) => setCreateForm((current) => ({ ...current, shelf_id: event.target.value }))}
            />
          </Field>
          <Field label="Notes" htmlFor="audit-notes">
            <textarea
              id="audit-notes"
              className="field-input min-h-24"
              value={createForm.notes}
              onChange={(event) => setCreateForm((current) => ({ ...current, notes: event.target.value }))}
            />
          </Field>
          {createErrors.form && <p className="text-sm font-medium text-red-600" role="alert">{createErrors.form}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary min-h-11" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary min-h-11" disabled={creating}>
              {creating ? <Spinner size={16} /> : <ClipboardCheck size={16} aria-hidden="true" />} Create audit
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Verify finding"
        description={verifyTarget?.details || ''}
        size="sm"
      >
        <div className="space-y-4">
          <Field label="Verification notes" htmlFor="verify-notes">
            <textarea
              id="verify-notes"
              className="field-input min-h-24"
              value={verifyNotes}
              onChange={(event) => setVerifyNotes(event.target.value)}
              placeholder="Optional note for the audit trail"
            />
          </Field>
          <div className="flex flex-col gap-2 sm:flex-row">
            {[
              { decision: 'confirm', label: 'Confirm', style: 'btn-primary' },
              { decision: 'resolve', label: 'Resolve', style: 'btn-secondary' },
              { decision: 'dismiss', label: 'Dismiss', style: 'btn-secondary' }
            ].map((option) => (
              <button
                key={option.decision}
                type="button"
                className={`${option.style} min-h-11 flex-1`}
                disabled={verifying}
                onClick={() => submitVerification(option.decision)}
              >
                {verifying ? <Spinner size={16} /> : null} {option.label}
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
