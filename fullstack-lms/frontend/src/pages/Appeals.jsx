import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Gavel,
  Inbox,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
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
import { formatCurrency, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_RENEWAL = { loan_id: '', reason: '' };
const EMPTY_FINE = { fine_id: '', reason: '' };
const STATUSES = ['pending', 'approved', 'rejected'];

const STATUS_TONES = { pending: 'pending', approved: 'paid', rejected: 'unpaid' };

function AppealStatus({ status }) {
  const key = String(status || 'pending');
  return <StatusBadge status={STATUS_TONES[key] || 'pending'} label={titleCase(key)} />;
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
}

function policyOf(row) {
  const raw = row?.policy_details;
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function fieldErrors(error) {
  const mapped = {};
  (error?.details || []).forEach((item) => {
    if (item.field) mapped[item.field] = item.message;
  });
  return mapped;
}

export default function Appeals() {
  const { isStaff, isMember } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState('renewals');
  const [filters, setFilters] = useState({ status: '', q: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [policy, setPolicy] = useState(null);

  const [loans, setLoans] = useState([]);
  const [fines, setFines] = useState([]);
  const [renewalForm, setRenewalForm] = useState(EMPTY_RENEWAL);
  const [fineForm, setFineForm] = useState(EMPTY_FINE);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [relief, setRelief] = useState('uphold');
  const [adjustedAmount, setAdjustedAmount] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [deciding, setDeciding] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const path = tab === 'renewals' ? '/appeals/renewals' : '/appeals/fines';
      const response = await api(path, {
        params: { status: filters.status, q: debouncedQuery, page, limit: 20 }
      });
      setRows(toArray(unwrap(response)));
      setPagination(response?.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, filters.status, debouncedQuery, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api('/appeals/policy').then((response) => setPolicy(unwrap(response))).catch(() => setPolicy(null));
  }, []);

  useEffect(() => {
    if (isStaff || !isMember) return;
    api('/loans/mine', { params: { limit: 100 } })
      .then((response) => setLoans(toArray(unwrap(response)).filter((loan) => loan.status === 'active')))
      .catch(() => setLoans([]));
    api('/fines/mine', { params: { limit: 100 } })
      .then((response) => setFines(toArray(unwrap(response)).filter((fine) => fine.status === 'unpaid')))
      .catch(() => setFines([]));
  }, [isStaff, isMember]);

  const submitRenewal = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!renewalForm.loan_id) errors.loan_id = 'Choose an active loan.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    setFormErrors({});
    try {
      await api('/appeals/renewals', {
        method: 'POST',
        body: { loan_id: Number(renewalForm.loan_id), reason: renewalForm.reason.trim() || null }
      });
      notify('Renewal request submitted for policy review.', 'success');
      setRenewalForm(EMPTY_RENEWAL);
      await load();
    } catch (requestError) {
      setFormErrors({ ...fieldErrors(requestError), form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const submitFineAppeal = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!fineForm.fine_id) errors.fine_id = 'Choose an unpaid fine.';
    if (fineForm.reason.trim().length < 10) errors.reason = 'Explain the dispute in at least 10 characters.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    setFormErrors({});
    try {
      await api('/appeals/fines', {
        method: 'POST',
        body: { fine_id: Number(fineForm.fine_id), reason: fineForm.reason.trim() }
      });
      notify('Fine appeal submitted for policy review.', 'success');
      setFineForm(EMPTY_FINE);
      await load();
    } catch (requestError) {
      setFormErrors({ ...fieldErrors(requestError), form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const openDecision = (type, row, decision) => {
    setDecisionTarget({ type, row, decision });
    setDecisionNotes('');
    setRelief('uphold');
    setAdjustedAmount('');
    setDecisionError('');
  };

  const decide = async () => {
    if (!decisionTarget) return;
    if (decisionNotes.trim().length < 10) {
      setDecisionError('Provide a decision explanation of at least 10 characters.');
      return;
    }
    const { type, row, decision } = decisionTarget;
    setDeciding(true);
    setDecisionError('');
    try {
      const body = { decision, decision_notes: decisionNotes.trim() };
      if (type === 'fine') {
        body.relief = decision === 'approve' ? relief : 'uphold';
        if (decision === 'approve' && relief === 'reduce') {
          body.adjusted_amount = Number(adjustedAmount);
        }
      }
      await api(`/appeals/${type === 'renewal' ? 'renewals' : 'fines'}/${row.id}/decide`, {
        method: 'POST',
        body
      });
      notify(`${titleCase(type)} appeal ${decision === 'approve' ? 'approved' : 'rejected'}.`, 'success');
      setDecisionTarget(null);
      await load();
    } catch (requestError) {
      setDecisionError(requestError.message);
    } finally {
      setDeciding(false);
    }
  };

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const renewalColumns = [
    { key: 'id', label: 'Request', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
    ...(isStaff ? [{
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-bold text-ink-900">{row.member_name || `Member #${row.member_id}`}</p>
          <p className="text-xs text-ink-500">{row.membership_no || `Record #${row.member_id}`}</p>
        </div>
      )
    }] : []),
    {
      key: 'loan',
      label: 'Loan',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-800">{row.book_title || `Book #${row.loan_id}`}</p>
          <p className="text-xs text-ink-500">Due {formatDateTime(row.due_at)} · {row.renewals_count ?? 0} renewal(s)</p>
        </div>
      )
    },
    { key: 'status', label: 'Status', render: (row) => <AppealStatus status={row.status} /> },
    {
      key: 'policy',
      label: 'Policy',
      render: (row) => <span className="text-xs text-ink-600">{titleCase(row.policy_outcome)}</span>
    },
    {
      key: 'execution',
      label: 'Execution',
      render: (row) => (
        <span className={`text-xs ${row.executed_at ? 'font-semibold text-emerald-700' : 'text-ink-500'}`}>
          {row.executed_at ? 'Renewal applied' : row.execution_notes || '—'}
        </span>
      )
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => isStaff && row.status === 'pending' ? (
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50"
            onClick={() => openDecision('renewal', row, 'approve')}
            aria-label={`Approve renewal request ${row.id}`}
          >
            <CheckCircle2 size={16} aria-hidden="true" /> Approve
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
            onClick={() => openDecision('renewal', row, 'reject')}
            aria-label={`Reject renewal request ${row.id}`}
          >
            <XCircle size={16} aria-hidden="true" /> Reject
          </button>
        </div>
      ) : null
    }
  ];

  const fineColumns = [
    { key: 'id', label: 'Appeal', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
    ...(isStaff ? [{
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-bold text-ink-900">{row.member_name || `Member #${row.member_id}`}</p>
          <p className="text-xs text-ink-500">{row.membership_no || `Record #${row.member_id}`}</p>
        </div>
      )
    }] : []),
    {
      key: 'fine',
      label: 'Fine',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-bold tabular-nums text-ink-900">{formatCurrency(row.fine_amount)}</p>
          <p className="text-xs text-ink-500">{titleCase(row.fine_reason)} · #{row.fine_id}</p>
        </div>
      )
    },
    { key: 'reason', label: 'Dispute', render: (row) => <span className="line-clamp-2 max-w-sm text-xs text-ink-600">{row.reason}</span> },
    { key: 'status', label: 'Status', render: (row) => <AppealStatus status={row.status} /> },
    {
      key: 'decision',
      label: 'Decision',
      render: (row) => (
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-700">{titleCase(row.relief || row.policy_outcome)}</p>
          {row.adjusted_amount != null && (
            <p className="text-xs text-ink-500">Adjusted to {formatCurrency(row.adjusted_amount)}</p>
          )}
        </div>
      )
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => isStaff && row.status === 'pending' ? (
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50"
            onClick={() => openDecision('fine', row, 'approve')}
            aria-label={`Approve fine appeal ${row.id}`}
          >
            <CheckCircle2 size={16} aria-hidden="true" /> Approve
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
            onClick={() => openDecision('fine', row, 'reject')}
            aria-label={`Reject fine appeal ${row.id}`}
          >
            <XCircle size={16} aria-hidden="true" /> Reject
          </button>
        </div>
      ) : null
    }
  ];

  const maxAdjustment = Number(policyOf(decisionTarget?.row)?.max_adjustment || 0);

  return (
    <div>
      <PageHeader
        eyebrow="Policies and fairness"
        title="Renewal and fine appeals"
        description="Formal requests reviewed against library policy, with a recorded explanation for every decision."
        actions={
          <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <section className="surface-card mb-5 p-5" aria-labelledby="appeal-policy-heading">
        <h2 id="appeal-policy-heading" className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <Scale size={17} className="text-brand-700" aria-hidden="true" />
          Current policy
        </h2>
        <div className="mt-3 grid gap-3 text-xs text-ink-600 sm:grid-cols-2 lg:grid-cols-4">
          <p><span className="font-semibold text-ink-800">Max renewals:</span> {policy?.max_renewals ?? '—'}</p>
          <p><span className="font-semibold text-ink-800">Renewal extension:</span> {policy?.renewal_days ?? '—'} day(s)</p>
          <p><span className="font-semibold text-ink-800">Overdue grace:</span> {policy?.renewal_overdue_limit_days ?? '—'} day(s)</p>
          <p><span className="font-semibold text-ink-800">Fine disputes:</span> {policy?.fine_appeal_max_per_member ?? '—'} per member</p>
          <p><span className="font-semibold text-ink-800">First dispute cap:</span> {policy?.fine_appeal_first_time_cap_pct ?? '—'}%</p>
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs text-ink-500">
          <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          A reservation, renewal limit, or overdue loan blocks renewal. Fine adjustments are capped by policy and cannot be silently overridden.
        </p>
      </section>

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Appeal types">
        {[
          { key: 'renewals', label: 'Renewal requests' },
          { key: 'fines', label: 'Fine appeals' }
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === item.key ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
            onClick={() => { setTab(item.key); setPage(1); setFormErrors({}); }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search appeals" className="sm:max-w-xs" />
        <select
          className="field-input sm:w-44"
          value={filters.status}
          onChange={(event) => updateFilter('status', event.target.value)}
          aria-label="Filter by appeal status"
        >
          <option value="">All statuses</option>
          {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
        </select>
        {(filters.q || filters.status) && (
          <button type="button" className="btn-ghost self-start" onClick={() => { setFilters({ status: '', q: '' }); setPage(1); }}>
            Clear filters
          </button>
        )}
      </div>

      {!isStaff && isMember && (
        <section className="surface-card mb-5 p-5" aria-labelledby="appeal-form-heading">
          <h2 id="appeal-form-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
            {tab === 'renewals' ? <Send size={18} className="text-brand-700" aria-hidden="true" /> : <Gavel size={18} className="text-brand-700" aria-hidden="true" />}
            {tab === 'renewals' ? 'Request a renewal' : 'Dispute a fine'}
          </h2>
          <p className="mt-1 text-xs text-ink-500">
            {tab === 'renewals'
              ? 'Policy is checked when you submit. Approved requests renew the loan immediately.'
              : 'Explain why the fine is incorrect or should be reconsidered.'}
          </p>
          {tab === 'renewals' ? (
            <form onSubmit={submitRenewal} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
              {formErrors.form && <div role="alert" className="sm:col-span-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
              <Field label="Active loan" htmlFor="appeal-loan" error={formErrors.loan_id} required>
                <select id="appeal-loan" className="field-input" value={renewalForm.loan_id} onChange={(event) => setRenewalForm({ ...renewalForm, loan_id: event.target.value })}>
                  <option value="">Choose a loan</option>
                  {loans.map((loan) => (
                    <option key={loan.id} value={loan.id}>
                      {loan.book_title || `Loan #${loan.id}`} · due {formatDateTime(loan.due_at)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Reason" htmlFor="appeal-renewal-reason" hint="Optional — tell us why you need more time.">
                <input
                  id="appeal-renewal-reason"
                  className="field-input"
                  value={renewalForm.reason}
                  onChange={(event) => setRenewalForm({ ...renewalForm, reason: event.target.value })}
                />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving && <Spinner size={16} />}
                  Submit renewal request
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitFineAppeal} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
              {formErrors.form && <div role="alert" className="sm:col-span-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
              <Field label="Fine" htmlFor="appeal-fine" error={formErrors.fine_id} required>
                <select id="appeal-fine" className="field-input" value={fineForm.fine_id} onChange={(event) => setFineForm({ ...fineForm, fine_id: event.target.value })}>
                  <option value="">Choose a fine</option>
                  {fines.map((fine) => (
                    <option key={fine.id} value={fine.id}>
                      {fine.book_title || `Fine #${fine.id}`} · {formatCurrency(fine.amount)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Dispute reason" htmlFor="appeal-fine-reason" error={formErrors.reason} required>
                <textarea
                  id="appeal-fine-reason"
                  rows={3}
                  className="field-input resize-y"
                  value={fineForm.reason}
                  onChange={(event) => setFineForm({ ...fineForm, reason: event.target.value })}
                  placeholder="Explain why the fine should be reviewed"
                />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving && <Spinner size={16} />}
                  Submit fine appeal
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="mb-5 grid gap-4 sm:grid-cols-3" aria-label="Appeal summary">
        <StatCard label="On this page" value={rows.length} icon={FileText} tone="brand" />
        <StatCard label="Pending" value={rows.filter((row) => row.status === 'pending').length} icon={AlertCircle} tone="amber" />
        <StatCard label="Approved" value={rows.filter((row) => row.status === 'approved').length} icon={CheckCircle2} tone="green" />
      </section>

      <section className="surface-card overflow-hidden" aria-label="Appeal requests">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={tab === 'renewals' ? renewalColumns : fineColumns}
              rows={rows}
              loading={loading}
              emptyTitle={tab === 'renewals' ? 'No renewal requests' : 'No fine appeals'}
              emptyDescription="Requests and staff decisions will appear here."
              emptyIcon={Inbox}
            />
            {!loading && <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />}
          </>
        )}
      </section>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={`${decisionTarget?.decision === 'approve' ? 'Approve' : 'Reject'} ${titleCase(decisionTarget?.type || '')} appeal #${decisionTarget?.row?.id || ''}`}
        description={
          decisionTarget?.type === 'renewal'
            ? 'Approval applies the renewal through the loan service after a final policy check.'
            : 'Record the decision, relief, and policy-based explanation.'
        }
        size="md"
      >
        <div className="space-y-4">
          {decisionError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {decisionError}
            </div>
          )}
          {decisionTarget?.row?.reason && (
            <div className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Request reason</p>
              {decisionTarget.row.reason}
            </div>
          )}
          {decisionTarget?.type === 'fine' && decisionTarget?.decision === 'approve' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Relief" htmlFor="appeal-relief" hint={`Policy allows up to ${formatCurrency(maxAdjustment)} reduction.`}>
                <select id="appeal-relief" className="field-input" value={relief} onChange={(event) => setRelief(event.target.value)}>
                  <option value="uphold">Uphold fine</option>
                  <option value="reduce">Reduce fine</option>
                  <option value="dismiss">Dismiss fine</option>
                </select>
              </Field>
              {relief === 'reduce' && (
                <Field label="Adjusted amount" htmlFor="appeal-adjusted" hint="The new fine amount, not the reduction.">
                  <input
                    id="appeal-adjusted"
                    type="number"
                    min="0"
                    step="0.01"
                    className="field-input"
                    value={adjustedAmount}
                    onChange={(event) => setAdjustedAmount(event.target.value)}
                  />
                </Field>
              )}
            </div>
          )}
          <Field label="Decision explanation" htmlFor="appeal-decision-notes" required hint="Required — shown in the member's appeal history and audit log.">
            <textarea
              id="appeal-decision-notes"
              rows={4}
              className="field-input resize-y"
              value={decisionNotes}
              onChange={(event) => setDecisionNotes(event.target.value)}
              placeholder="Explain how the policy applies to this request"
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setDecisionTarget(null)} disabled={deciding}>Cancel</button>
            <button
              type="button"
              className={decisionTarget?.decision === 'approve' ? 'btn-primary' : 'btn-danger'}
              onClick={decide}
              disabled={deciding}
            >
              {deciding && <Spinner size={16} />}
              Confirm {decisionTarget?.decision || 'decision'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
