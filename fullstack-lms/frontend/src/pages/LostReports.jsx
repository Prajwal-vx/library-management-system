import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, CircleDollarSign, ClipboardCheck, Eye, Plus } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDate, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { loan_id: '', copy_id: '', reason: 'lost', details: '' };
const EMPTY_RESOLVE = { resolution: 'replace', notes: '', amount: '' };

const STATUSES = ['reported', 'awaiting_replacement', 'awaiting_payment', 'resolved', 'waived'];

export default function LostReports() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [reports, setReports] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '', reason: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [loans, setLoans] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [detailId, setDetailId] = useState(null);
  const [detail, setDetail] = useState(null);

  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveForm, setResolveForm] = useState(EMPTY_RESOLVE);
  const [resolveErrors, setResolveErrors] = useState({});
  const [completeTarget, setCompleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isStaff) {
        const response = await api('/lost-reports', {
          params: { q: debouncedQuery, status: filters.status, reason: filters.reason, page, limit: 20 }
        });
        setReports(unwrap(response));
        setPagination(response.pagination || { page, limit: 20, total: 0 });
      } else {
        const response = await api('/lost-reports/mine');
        const rows = unwrap(response);
        setReports(Array.isArray(rows) ? rows : []);
        setPagination(response.pagination || { page: 1, limit: rows.length || 20, total: rows.length });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [isStaff, debouncedQuery, filters.status, filters.reason, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!createOpen) return;
    api(isStaff ? '/loans' : '/loans/mine', { params: isStaff ? { status: 'active', limit: 100 } : undefined })
      .then((response) => setLoans(unwrap(response)))
      .catch(() => setLoans([]));
  }, [createOpen, isStaff]);

  const reloadDetail = useCallback(async () => {
    if (!detailId) return;
    try {
      setDetail(unwrap(await api(`/lost-reports/${detailId}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  }, [detailId, notify]);

  const openDetail = async (report) => {
    setDetailId(report.id);
    setDetail(null);
    try {
      setDetail(unwrap(await api(`/lost-reports/${report.id}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const closeDetail = () => {
    if (resolveTarget || completeTarget) return;
    setDetailId(null);
    setDetail(null);
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setCreateOpen(true);
  };

  const selectLoan = (loanId) => {
    const loan = loans.find((item) => String(item.id) === String(loanId));
    setForm((current) => ({
      ...current,
      loan_id: loanId,
      copy_id: loan ? String(loan.copy_id ?? loan.copyId ?? loan.copy?.id ?? '') : ''
    }));
  };

  const createReport = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.copy_id) nextErrors.copy_id = 'Choose a loan or enter a copy ID.';
    if (!form.details.trim()) nextErrors.details = 'Describe what happened.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      loan_id: form.loan_id ? Number(form.loan_id) : undefined,
      copy_id: Number(form.copy_id),
      reason: form.reason,
      details: form.details.trim()
    };
    setSaving(true);
    setFormErrors({});
    try {
      await api('/lost-reports', { method: 'POST', body: payload });
      notify('Report submitted. Library staff will follow up.', 'success');
      setCreateOpen(false);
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

  const openResolve = (report) => {
    setResolveTarget(report);
    setResolveForm({ ...EMPTY_RESOLVE, amount: report.replacement_cost != null ? String(report.replacement_cost) : '' });
    setResolveErrors({});
  };

  const resolve = async (event) => {
    event.preventDefault();
    if (!resolveTarget) return;
    const payload = { resolution: resolveForm.resolution, notes: resolveForm.notes.trim() };
    if (resolveForm.resolution === 'pay_price') {
      if (resolveForm.amount === '' || Number(resolveForm.amount) <= 0) {
        setResolveErrors({ amount: 'Enter a valid amount to charge.' });
        return;
      }
      payload.amount = Number(resolveForm.amount);
    }
    setBusy(true);
    setResolveErrors({});
    try {
      await api(`/lost-reports/${resolveTarget.id}/resolve`, { method: 'PATCH', body: payload });
      notify('Resolution recorded.', 'success');
      setResolveTarget(null);
      await Promise.all([load(), reloadDetail()]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setResolveErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setBusy(false);
    }
  };

  const complete = async () => {
    if (!completeTarget) return;
    setBusy(true);
    try {
      await api(`/lost-reports/${completeTarget.id}/complete`, { method: 'POST', body: {} });
      notify('Report marked as complete.', 'success');
      setCompleteTarget(null);
      await Promise.all([load(), reloadDetail()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderFine = (row) => {
    if (row?.fine_status) return <StatusBadge status={row.fine_status} />;
    if (row?.fine_id) return <span className="badge bg-accent-100 text-accent-700">Fine raised</span>;
    return <span className="text-xs text-ink-400">None</span>;
  };

  const columns = [
    { key: 'id', label: 'Report', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
    {
      key: 'book',
      label: 'Book / copy',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.book_title || `Book #${row.book_id}`}</p>
          <p className="truncate text-xs text-ink-500">{row.barcode ? `Copy ${row.barcode}` : row.copy_id ? `Copy #${row.copy_id}` : 'Copy not specified'}</p>
        </div>
      )
    },
    ...(isStaff
      ? [
          {
            key: 'member',
            label: 'Member',
            render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name || '—'}</p><p className="text-xs text-ink-500">{row.membership_no || ''}</p></div>
          }
        ]
      : []),
    { key: 'reason', label: 'Reason', render: (row) => <span className="capitalize text-ink-700">{row.reason}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    {
      key: 'cost',
      label: 'Replacement cost',
      render: (row) => <span className="font-semibold tabular-nums text-ink-800">{row.replacement_cost != null ? formatCurrency(row.replacement_cost) : '—'}</span>
    },
    { key: 'fine', label: 'Fine', render: (row) => renderFine(row) },
    { key: 'created_at', label: 'Reported', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openDetail(row)} aria-label={`View report ${row.id}`} title="View details">
            <Eye size={17} aria-hidden="true" />
          </button>
          {isStaff && ['awaiting_replacement', 'awaiting_payment'].includes(row.status) && (
            <button
              type="button"
              className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50"
              onClick={() => setCompleteTarget(row)}
              aria-label={`Complete report ${row.id}`}
              title="Mark complete"
            >
              <CheckCircle2 size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )
    }
  ];

  const timeline = detail
    ? [
        { label: 'Reported', meta: titleCase(detail.reason || 'Lost or damaged'), time: detail.created_at, done: true },
        {
          label: 'Resolution selected',
          meta: detail.resolution ? titleCase(detail.resolution) : 'Awaiting a staff decision',
          time: detail.resolved_at,
          done: Boolean(detail.resolution)
        },
        {
          label: 'Completed',
          meta: ['resolved', 'waived'].includes(detail.status) ? 'Case closed' : 'Pending completion',
          time: detail.completed_at,
          done: ['resolved', 'waived'].includes(detail.status)
        }
      ]
    : [];

  return (
    <div>
      <PageHeader
        eyebrow="Circulation"
        title={isStaff ? 'Lost & damaged reports' : 'My lost reports'}
        description={isStaff ? 'Review reports, choose a resolution, and close each case.' : 'Report a lost or damaged book and follow its progress.'}
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            Report an issue
          </button>
        }
      />

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-800">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>Report a lost or damaged copy as soon as you notice it. Staff will choose a replacement, payment, or waiver, and any fine is updated automatically.</p>
      </div>

      {isStaff && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search member, book, or barcode" className="sm:max-w-xs" />
          <select
            value={filters.status}
            onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }}
            className="field-input sm:w-52"
            aria-label="Filter by report status"
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
          </select>
          <select
            value={filters.reason}
            onChange={(event) => { setFilters({ ...filters, reason: event.target.value }); setPage(1); }}
            className="field-input sm:w-40"
            aria-label="Filter by reason"
          >
            <option value="">All reasons</option>
            <option value="lost">Lost</option>
            <option value="damaged">Damaged</option>
          </select>
          {(filters.q || filters.status || filters.reason) && (
            <button type="button" className="btn-ghost self-start" onClick={() => { setFilters({ q: '', status: '', reason: '' }); setPage(1); }}>Clear filters</button>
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
              rows={reports}
              loading={loading}
              emptyTitle="No reports found"
              emptyDescription={isStaff ? 'Reports submitted by members will appear here.' : 'If a book is lost or damaged, submit a report here.'}
              emptyIcon={ClipboardCheck}
              emptyAction={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" />Report an issue</button>}
            />
            {!loading && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Report a lost or damaged book" description="Tell us what happened so the library can resolve it." size="md">
        <form onSubmit={createReport} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <Field label="Reason" htmlFor="report-reason" required>
            <select id="report-reason" className="field-input" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })}>
              <option value="lost">Lost</option>
              <option value="damaged">Damaged</option>
            </select>
          </Field>
          <Field label="Related loan" htmlFor="report-loan" hint="Optional — pick the loan this copy was issued on." error={formErrors.loan_id}>
            <select id="report-loan" className="field-input" value={form.loan_id} onChange={(event) => selectLoan(event.target.value)}>
              <option value="">No linked loan</option>
              {loans.map((loan) => (
                <option key={loan.id} value={loan.id}>
                  {loan.book_title || `Loan #${loan.id}`}{loan.barcode ? ` · ${loan.barcode}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Copy ID" htmlFor="report-copy" error={formErrors.copy_id} required hint="Filled in automatically when you choose a loan.">
            <input id="report-copy" type="number" min="1" className="field-input" value={form.copy_id} onChange={(event) => setForm({ ...form, copy_id: event.target.value })} />
          </Field>
          <Field label="Details" htmlFor="report-details" error={formErrors.details} required>
            <textarea id="report-details" rows={4} className="field-input resize-y" value={form.details} onChange={(event) => setForm({ ...form, details: event.target.value })} placeholder="When and how did this happen?" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Submit report
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        title={detail ? `Report #${detail.id}` : 'Report details'}
        description={detail ? `${detail.book_title || 'Book'} · ${titleCase(detail.reason || 'lost')}` : ''}
        size="lg"
      >
        {!detail ? (
          <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Status</p>
                <div className="mt-1.5"><StatusBadge status={detail.status} /></div>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Replacement cost</p>
                <p className="mt-1.5 font-bold tabular-nums text-ink-900">{detail.replacement_cost != null ? formatCurrency(detail.replacement_cost) : '—'}</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-xs text-ink-500">Fine status</p>
                <div className="mt-1.5">{renderFine(detail)}</div>
              </div>
            </div>

            <div className="rounded-xl border border-ink-200 p-4">
              <p className="mb-1.5 flex items-center gap-2 text-sm font-bold text-ink-900"><BookOpen size={16} aria-hidden="true" />What happened</p>
              <p className="text-sm leading-relaxed text-ink-700">{detail.details || 'No additional details were provided.'}</p>
              <p className="mt-2 text-xs text-ink-500">
                Reported {formatDateTime(detail.created_at)}
                {detail.member_name ? ` by ${detail.member_name}` : ''}
              </p>
            </div>

            <section aria-labelledby="report-timeline-heading">
              <h3 id="report-timeline-heading" className="mb-4 text-sm font-bold text-ink-900">Case progress</h3>
              <ol className="ml-3 space-y-5 border-l border-ink-200 pl-6">
                {timeline.map((step) => (
                  <li key={step.label} className="relative">
                    <span className={`absolute -left-8 grid h-4 w-4 place-items-center rounded-full border-2 ${step.done ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300 bg-white'}`}>
                      {step.done && <CheckCircle2 size={12} aria-hidden="true" />}
                    </span>
                    <p className={`text-sm font-semibold ${step.done ? 'text-ink-900' : 'text-ink-500'}`}>{step.label}</p>
                    <p className="text-xs text-ink-500">{step.meta}{step.time ? ` · ${formatDateTime(step.time)}` : ''}</p>
                  </li>
                ))}
              </ol>
            </section>

            {detail.resolution_notes || detail.notes ? (
              <div className="rounded-xl bg-accent-50 p-3 text-sm text-accent-800">
                <p className="font-bold">Resolution notes</p>
                <p className="mt-1">{detail.resolution_notes || detail.notes}</p>
              </div>
            ) : null}

            {isStaff && (
              <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
                {['awaiting_replacement', 'awaiting_payment'].includes(detail.status) && (
                  <button type="button" className="btn-secondary" onClick={() => setCompleteTarget(detail)} disabled={busy}>
                    <CheckCircle2 size={16} aria-hidden="true" />
                    Mark complete
                  </button>
                )}
                {!['resolved', 'waived'].includes(detail.status) && (
                  <button type="button" className="btn-primary" onClick={() => openResolve(detail)}>
                    <CircleDollarSign size={16} aria-hidden="true" />
                    Resolve report
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(resolveTarget)} onClose={() => setResolveTarget(null)} title="Resolve report" description={resolveTarget ? `Report #${resolveTarget.id} · ${resolveTarget.book_title || 'Book'}` : ''} size="md">
        <form onSubmit={resolve} noValidate className="space-y-4">
          {resolveErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{resolveErrors.form}</div>}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-800">Resolution</legend>
            <div className="space-y-2">
              {[
                { value: 'replace', label: 'Request a replacement copy', hint: 'The member supplies a replacement copy of the book.' },
                { value: 'pay_price', label: 'Charge the replacement price', hint: 'Raise a fine for the replacement cost.' },
                { value: 'waive', label: 'Waive the cost', hint: 'Close the case without a charge.' }
              ].map((option) => (
                <label key={option.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${resolveForm.resolution === option.value ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white hover:bg-ink-50'}`}>
                  <input
                    type="radio"
                    name="resolution"
                    value={option.value}
                    checked={resolveForm.resolution === option.value}
                    onChange={(event) => setResolveForm({ ...resolveForm, resolution: event.target.value })}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-ink-800">{option.label}</span>
                    <span className="block text-xs text-ink-500">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {resolveForm.resolution === 'pay_price' && (
            <Field label="Amount to charge" htmlFor="resolve-amount" error={resolveErrors.amount} required hint="Defaults to the replacement cost.">
              <input id="resolve-amount" type="number" min="0.01" step="0.01" className="field-input" value={resolveForm.amount} onChange={(event) => setResolveForm({ ...resolveForm, amount: event.target.value })} />
            </Field>
          )}
          <Field label="Notes" htmlFor="resolve-notes">
            <textarea id="resolve-notes" rows={3} className="field-input resize-y" value={resolveForm.notes} onChange={(event) => setResolveForm({ ...resolveForm, notes: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setResolveTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Save resolution
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        onConfirm={complete}
        title="Mark this report complete?"
        message={`Report #${completeTarget?.id || ''} will be closed and the book returned to circulation.`}
        confirmLabel="Mark complete"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
