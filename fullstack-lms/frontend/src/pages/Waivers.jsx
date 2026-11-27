import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  HandCoins,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Wallet,
  XCircle
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDate, titleCase } from '../utils/format.js';

const EMPTY_REQUEST = { amount: '', reason: '', fine_id: '', credit_id: '' };
const EMPTY_GRANT = { memberId: '', amount: '', reason: '' };

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.credits)) return value.credits;
  if (Array.isArray(value?.requests)) return value.requests;
  return [];
}

function parseCollection(response, fallbackKey) {
  const data = unwrap(response);
  const pagination = response?.pagination || data?.pagination || {};
  if (Array.isArray(data)) return { rows: data, credits: [], requests: [], pagination };
  return {
    rows: toArray(data?.rows ?? data?.items ?? data?.[fallbackKey] ?? data),
    credits: toArray(data?.credits),
    requests: toArray(data?.requests),
    totals: data?.totals || null,
    pagination
  };
}

function remainingOf(credit) {
  if (credit?.remaining != null) return Number(credit.remaining);
  if (credit?.remaining_amount != null) return Number(credit.remaining_amount);
  if (credit?.used_by_request_id != null) return 0;
  const amount = Number(credit?.amount ?? 0);
  const used = Number(credit?.used_amount ?? 0);
  return amount - used;
}

function RequestStatus({ status }) {
  const key = String(status || 'pending').toLowerCase();
  const tone = ['approved', 'accepted', 'granted'].includes(key)
    ? 'paid'
    : ['rejected', 'declined'].includes(key)
      ? 'unpaid'
      : 'pending';
  return <StatusBadge status={tone} label={titleCase(key)} />;
}

export default function Waivers() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState('pending');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState('');

  const [credits, setCredits] = useState([]);
  const [requests, setRequests] = useState([]);
  const [availableTotal, setAvailableTotal] = useState(null);
  const [memberLoading, setMemberLoading] = useState(true);
  const [memberError, setMemberError] = useState('');
  const [fines, setFines] = useState([]);

  const [requestForm, setRequestForm] = useState(EMPTY_REQUEST);
  const [requestErrors, setRequestErrors] = useState({});
  const [requestSaving, setRequestSaving] = useState(false);

  const [grantOpen, setGrantOpen] = useState(false);
  const [grantForm, setGrantForm] = useState(EMPTY_GRANT);
  const [grantErrors, setGrantErrors] = useState({});
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [searchingMembers, setSearchingMembers] = useState(false);
  const [grantSaving, setGrantSaving] = useState(false);

  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [deciding, setDeciding] = useState(false);

  const loadQueue = useCallback(async () => {
    setQueueLoading(true);
    setQueueError('');
    try {
      const response = await api('/waivers', {
        params: { status: tab === 'pending' ? 'pending' : undefined, page, limit: 20 }
      });
      const parsed = parseCollection(response, 'requests');
      setQueue(parsed.rows);
      setPagination(parsed.pagination);
    } catch (requestError) {
      setQueueError(requestError.message);
      setQueue([]);
    } finally {
      setQueueLoading(false);
    }
  }, [tab, page]);

  const loadMember = useCallback(async () => {
    setMemberLoading(true);
    setMemberError('');
    try {
      const parsed = parseCollection(await api('/waivers'), 'requests');
      let availableCredits = parsed.credits;
      if (availableCredits.length === 0) {
        try {
          availableCredits = toArray(unwrap(await api('/waivers/credits')));
        } catch {
          // Some deployments only expose credits in the overview response.
        }
      }
      setCredits(availableCredits);
      setAvailableTotal(parsed.totals?.available_amount != null ? Number(parsed.totals.available_amount) : null);
      setRequests(parsed.requests.length ? parsed.requests : parsed.rows);
    } catch (requestError) {
      setMemberError(requestError.message);
    } finally {
      setMemberLoading(false);
    }
  }, []);

  const loadFines = useCallback(async () => {
    try {
      setFines(toArray(unwrap(await api('/fines/mine', { params: { limit: 100 } }))));
    } catch {
      setFines([]);
    }
  }, []);

  useEffect(() => {
    if (isStaff) loadQueue();
    else {
      loadMember();
      loadFines();
    }
  }, [isStaff, loadQueue, loadMember, loadFines]);

  useEffect(() => {
    if (!grantOpen) return undefined;
    const term = memberQuery.trim();
    if (term.length < 2) {
      setMemberResults([]);
      setSearchingMembers(false);
      return undefined;
    }
    let cancelled = false;
    setSearchingMembers(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await api('/members', { params: { q: term, status: 'active', limit: 20 } });
        if (!cancelled) setMemberResults(toArray(unwrap(response)));
      } catch {
        if (!cancelled) setMemberResults([]);
      } finally {
        if (!cancelled) setSearchingMembers(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [grantOpen, memberQuery]);

  const availableCredits = useMemo(() => credits.filter((credit) => remainingOf(credit) > 0), [credits]);
  const balance = useMemo(
    () => (availableTotal != null ? availableTotal : availableCredits.reduce((sum, credit) => sum + remainingOf(credit), 0)),
    [availableCredits, availableTotal]
  );
  const pendingCount = requests.filter((row) => String(row.status || '').toLowerCase() === 'pending').length;
  const visibleQueue = tab === 'pending' ? queue.filter((row) => String(row.status || '').toLowerCase() === 'pending') : queue;

  const submitRequest = async (event) => {
    event.preventDefault();
    const amount = Number(requestForm.amount);
    const errors = {};
    if (!Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount greater than zero.';
    if (!requestForm.reason.trim()) errors.reason = 'Explain why you need this waiver.';
    setRequestErrors(errors);
    if (Object.keys(errors).length) return;

    setRequestSaving(true);
    setRequestErrors({});
    try {
      const payload = { amount, reason: requestForm.reason.trim() };
      if (requestForm.fine_id) payload.fine_id = Number(requestForm.fine_id);
      if (requestForm.credit_id) payload.credit_id = Number(requestForm.credit_id);
      await api('/waivers/requests', { method: 'POST', body: payload });
      notify('Waiver request submitted for staff review.', 'success');
      setRequestForm(EMPTY_REQUEST);
      await loadMember();
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setRequestErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setRequestSaving(false);
    }
  };

  const openGrant = () => {
    setGrantForm(EMPTY_GRANT);
    setGrantErrors({});
    setMemberQuery('');
    setMemberResults([]);
    setGrantOpen(true);
  };

  const grantCredit = async (event) => {
    event.preventDefault();
    const memberId = Number(grantForm.memberId);
    const amount = Number(grantForm.amount);
    const errors = {};
    if (!Number.isInteger(memberId) || memberId <= 0) errors.memberId = 'Choose a member or enter a valid member ID.';
    if (!Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount greater than zero.';
    if (!grantForm.reason.trim()) errors.reason = 'Give a reason for the credit.';
    setGrantErrors(errors);
    if (Object.keys(errors).length) return;

    setGrantSaving(true);
    setGrantErrors({});
    try {
      await api('/waivers/credits', {
        method: 'POST',
        body: { member_id: memberId, source: 'manual', amount, reason: grantForm.reason.trim() }
      });
      notify(`Credit of ${formatCurrency(amount)} granted to member #${memberId}.`, 'success');
      setGrantOpen(false);
      await loadQueue();
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setGrantErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setGrantSaving(false);
    }
  };

  const decide = async () => {
    if (!decisionTarget) return;
    setDeciding(true);
    try {
      await api(`/waivers/${encodeURIComponent(decisionTarget.id)}/decide`, {
        method: 'POST',
        body: { decision: decisionTarget.decision, decision_notes: decisionNotes.trim() }
      });
      notify(`Waiver request ${decisionTarget.decision === 'approve' ? 'approved' : 'rejected'}.`, 'success');
      setDecisionTarget(null);
      setDecisionNotes('');
      await loadQueue();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setDeciding(false);
    }
  };

  const requestColumns = [
    { key: 'amount', label: 'Amount', render: (row) => <span className="font-bold tabular-nums text-ink-900">{formatCurrency(row.amount)}</span> },
    { key: 'reason', label: 'Reason', render: (row) => <span className="text-sm text-ink-700">{row.reason || '—'}</span> },
    { key: 'status', label: 'Status', render: (row) => <RequestStatus status={row.status} /> },
    { key: 'notes', label: 'Decision note', render: (row) => <span className="text-xs text-ink-600">{row.decision_notes || '—'}</span> },
    { key: 'created', label: 'Requested', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> }
  ];

  const staffColumns = [
    { key: 'id', label: 'Request', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
    {
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.member_name || row.name || `Member #${row.member_id ?? '—'}`}</p>
          <p className="truncate text-xs text-ink-500">{row.membership_no || `Record #${row.member_id ?? '—'}`}</p>
        </div>
      )
    },
    { key: 'amount', label: 'Amount', render: (row) => <span className="font-bold tabular-nums text-ink-900">{formatCurrency(row.amount)}</span> },
    { key: 'reason', label: 'Reason', render: (row) => <span className="text-sm text-ink-700">{row.reason || '—'}</span> },
    { key: 'status', label: 'Status', render: (row) => <RequestStatus status={row.status} /> },
    { key: 'created', label: 'Requested', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50"
            onClick={() => { setDecisionTarget({ ...row, decision: 'approve' }); setDecisionNotes(''); }}
            aria-label={`Approve waiver request ${row.id}`}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            Approve
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
            onClick={() => { setDecisionTarget({ ...row, decision: 'reject' }); setDecisionNotes(''); }}
            aria-label={`Reject waiver request ${row.id}`}
          >
            <XCircle size={16} aria-hidden="true" />
            Reject
          </button>
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow={isStaff ? 'Administration' : 'My library'}
        title={isStaff ? 'Fine waivers & credits' : 'My fine waivers'}
        description={
          isStaff
            ? 'Review waiver requests, grant manual credits, and record approval or rejection decisions.'
            : 'Use available credits to request help with a fine, then follow the status of each request.'
        }
        actions={
          isStaff ? (
            <>
              <button type="button" className="btn-secondary" onClick={loadQueue} disabled={queueLoading}>
                <RefreshCw size={16} aria-hidden="true" />
                Refresh
              </button>
              <button type="button" className="btn-primary" onClick={openGrant}>
                <Plus size={16} aria-hidden="true" />
                Grant credit
              </button>
            </>
          ) : null
        }
      />

      {isStaff ? (
        <div>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-1 shadow-sm" role="tablist" aria-label="Waiver request views">
            <div className="flex items-center gap-2">
              {[
                { key: 'pending', label: 'Pending' },
                { key: 'all', label: 'All requests' }
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`min-h-9 rounded-lg px-4 text-sm font-semibold ${tab === item.key ? 'bg-brand-700 text-white' : 'text-ink-600 hover:bg-ink-100'}`}
                  onClick={() => { setTab(item.key); setPage(1); }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="px-3 text-xs text-ink-500">{visibleQueue.length} request(s) shown</span>
          </div>

          <section className="surface-card overflow-hidden" aria-label="Waiver requests">
            {queueError ? (
              <ErrorState message={queueError} onRetry={loadQueue} />
            ) : (
              <>
                <DataTable
                  columns={staffColumns}
                  rows={visibleQueue}
                  loading={queueLoading}
                  emptyTitle={tab === 'pending' ? 'No pending requests' : 'No waiver requests'}
                  emptyDescription={tab === 'pending' ? 'New member requests will appear here for a decision.' : 'Requests will appear here once members submit them.'}
                  emptyIcon={Inbox}
                />
                {!queueLoading && <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />}
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          {memberError && <div className="surface-card"><ErrorState message={memberError} onRetry={loadMember} /></div>}

          <section className="grid gap-4 sm:grid-cols-3" aria-label="Your waiver summary">
            <StatCard label="Available credit" value={formatCurrency(balance)} icon={Wallet} tone="green" hint="Ready to apply to a fine" />
            <StatCard label="Credit entries" value={availableCredits.length} icon={CircleDollarSign} tone="brand" hint="Active credit records" />
            <StatCard label="Pending requests" value={pendingCount} icon={Clock} tone="amber" hint="Awaiting a staff decision" />
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="surface-card p-5" aria-labelledby="waiver-request-heading">
              <h2 id="waiver-request-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                <Send size={18} className="text-brand-700" aria-hidden="true" />
                Request a fine waiver
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">Staff will review your request and apply an available credit if approved.</p>
              <form onSubmit={submitRequest} noValidate className="mt-4 space-y-4">
                {requestErrors.form && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                    {requestErrors.form}
                  </div>
                )}
                <Field label="Amount" htmlFor="waiver-amount" error={requestErrors.amount} required hint={`You have ${formatCurrency(balance)} in available credit.`}>
                  <input
                    id="waiver-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="field-input"
                    value={requestForm.amount}
                    onChange={(event) => setRequestForm({ ...requestForm, amount: event.target.value })}
                    placeholder="0.00"
                  />
                </Field>
                <Field label="Reason" htmlFor="waiver-reason" error={requestErrors.reason} required>
                  <textarea
                    id="waiver-reason"
                    rows={3}
                    className="field-input resize-y"
                    value={requestForm.reason}
                    onChange={(event) => setRequestForm({ ...requestForm, reason: event.target.value })}
                    placeholder="Explain why you are requesting a waiver"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Related fine" htmlFor="waiver-fine" error={requestErrors.fine_id} hint="Optional — link the fine this applies to.">
                    <select id="waiver-fine" className="field-input" value={requestForm.fine_id} onChange={(event) => setRequestForm({ ...requestForm, fine_id: event.target.value })}>
                      <option value="">No specific fine</option>
                      {fines.map((fine) => (
                        <option key={fine.id} value={fine.id}>
                          {fine.book_title || `Fine #${fine.id}`} · {formatCurrency(fine.amount ?? fine.balance ?? 0)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Credit to use" htmlFor="waiver-credit" error={requestErrors.credit_id} hint="Optional — choose which credit should be applied.">
                    <select id="waiver-credit" className="field-input" value={requestForm.credit_id} onChange={(event) => setRequestForm({ ...requestForm, credit_id: event.target.value })}>
                      <option value="">Any available credit</option>
                      {availableCredits.map((credit) => (
                        <option key={credit.id} value={credit.id}>
                          {titleCase(credit.source || 'credit')} · {formatCurrency(remainingOf(credit))}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <button type="submit" className="btn-primary w-full sm:w-auto" disabled={requestSaving}>
                  {requestSaving ? <Spinner size={16} /> : <Send size={16} aria-hidden="true" />}
                  Submit request
                </button>
              </form>
            </section>

            <section className="surface-card overflow-hidden" aria-labelledby="credits-heading">
              <div className="flex items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
                <div>
                  <h2 id="credits-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                    <HandCoins size={18} className="text-brand-700" aria-hidden="true" />
                    Available credits
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-500">Credits are applied when a waiver request is approved.</p>
                </div>
                <button type="button" className="btn-ghost min-h-9" onClick={loadMember} disabled={memberLoading} aria-label="Reload credits">
                  <RefreshCw size={15} aria-hidden="true" />
                </button>
              </div>
              {memberLoading ? (
                <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
              ) : (
                <div className="scrollbar-thin overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                    <thead className="border-b border-ink-200 bg-ink-50/80 text-xs font-bold uppercase tracking-wide text-ink-500">
                      <tr>
                        <th scope="col" className="px-5 py-3.5">Credit</th>
                        <th scope="col" className="px-5 py-3.5">Amount</th>
                        <th scope="col" className="px-5 py-3.5">Status</th>
                        <th scope="col" className="px-5 py-3.5">Issued</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {credits.length === 0 ? (
                        <tr><td colSpan={4}><EmptyState icon={HandCoins} title="No credits yet" description="Approved waivers and staff grants will add credit here." /></td></tr>
                      ) : (
                        credits.map((credit, index) => (
                          <tr key={credit.id ?? index} className="hover:bg-brand-50/40">
                            <td className="px-5 py-4">
                              <p className="font-semibold text-ink-800">{titleCase(credit.source || 'credit')}</p>
                              <p className="text-xs text-ink-500">ID {credit.id ?? '—'}</p>
                            </td>
                            <td className="px-5 py-4">
                              <p className="font-bold tabular-nums text-ink-900">{formatCurrency(remainingOf(credit))}</p>
                              <p className="text-xs text-ink-500">of {formatCurrency(credit.amount)}</p>
                            </td>
                            <td className="px-5 py-4"><StatusBadge status={remainingOf(credit) > 0 ? 'paid' : 'deactivated'} label={remainingOf(credit) > 0 ? 'Available' : 'Used'} /></td>
                            <td className="px-5 py-4 text-xs text-ink-600">{formatDate(credit.created_at)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="surface-card overflow-hidden" aria-labelledby="request-history-heading">
            <div className="border-b border-ink-200 px-5 py-4">
              <h2 id="request-history-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                <Clock size={18} className="text-brand-700" aria-hidden="true" />
                Request history
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">All waiver requests you have submitted.</p>
            </div>
            {memberLoading ? (
              <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
            ) : (
              <DataTable
                columns={requestColumns}
                rows={requests}
                emptyTitle="No waiver requests"
                emptyDescription="Submit the form above to ask the library for help with a fine."
                emptyIcon={Inbox}
              />
            )}
          </section>
        </div>
      )}

      <Modal open={grantOpen} onClose={() => setGrantOpen(false)} title="Grant a manual credit" description="Add credit to a member's waiver balance and record the reason." size="md">
        <form onSubmit={grantCredit} noValidate className="space-y-4">
          {grantErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{grantErrors.form}</div>}
          <Field label="Find a member" htmlFor="waiver-member-search" error={grantErrors.memberId} hint="Search by name, membership number, or student ID; or enter the member ID below.">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                id="waiver-member-search"
                type="search"
                className="field-input pl-9"
                value={memberQuery}
                onChange={(event) => setMemberQuery(event.target.value)}
                placeholder="Type at least two characters"
              />
            </div>
          </Field>
          <div className="max-h-48 overflow-y-auto rounded-xl border border-ink-200" aria-live="polite">
            {searchingMembers ? (
              <div className="flex justify-center py-6"><Spinner size={20} className="text-brand-700" /></div>
            ) : memberQuery.trim().length < 2 ? (
              <p className="px-4 py-3 text-xs text-ink-500">Start typing to search active members.</p>
            ) : memberResults.length === 0 ? (
              <p className="px-4 py-3 text-xs text-ink-500">No members matched that search.</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {memberResults.map((found) => (
                  <li key={found.id}>
                    <button
                      type="button"
                      className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${String(grantForm.memberId) === String(found.id) ? 'bg-brand-50' : 'hover:bg-ink-50'}`}
                      onClick={() => { setGrantForm({ ...grantForm, memberId: String(found.id) }); setGrantErrors({}); }}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-ink-900">{found.name || found.member_name || `Member #${found.id}`}</span>
                        <span className="block truncate text-xs text-ink-500">{found.membership_no || found.student_id || `ID ${found.id}`}</span>
                      </span>
                      {String(grantForm.memberId) === String(found.id) && <CheckCircle2 size={16} className="shrink-0 text-brand-700" aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Member ID" htmlFor="waiver-member-id" error={grantErrors.memberId} required>
              <input
                id="waiver-member-id"
                type="number"
                min="1"
                className="field-input"
                value={grantForm.memberId}
                onChange={(event) => setGrantForm({ ...grantForm, memberId: event.target.value })}
                placeholder="e.g. 12"
              />
            </Field>
            <Field label="Credit amount" htmlFor="waiver-grant-amount" error={grantErrors.amount} required>
              <input
                id="waiver-grant-amount"
                type="number"
                min="0.01"
                step="0.01"
                className="field-input"
                value={grantForm.amount}
                onChange={(event) => setGrantForm({ ...grantForm, amount: event.target.value })}
                placeholder="0.00"
              />
            </Field>
          </div>
          <Field label="Reason" htmlFor="waiver-grant-reason" error={grantErrors.reason} required>
            <textarea
              id="waiver-grant-reason"
              rows={3}
              className="field-input resize-y"
              value={grantForm.reason}
              onChange={(event) => setGrantForm({ ...grantForm, reason: event.target.value })}
              placeholder="Why is this credit being granted?"
            />
          </Field>
          <p className="flex items-start gap-2 rounded-xl bg-brand-50 px-3.5 py-3 text-xs text-brand-800">
            <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            Manual credits are recorded against your staff account in the audit trail.
          </p>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setGrantOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={grantSaving}>
              {grantSaving && <Spinner size={16} />}
              Grant credit
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={`${decisionTarget?.decision === 'approve' ? 'Approve' : 'Reject'} request #${decisionTarget?.id ?? ''}`}
        description={`${decisionTarget?.member_name || `Member #${decisionTarget?.member_id ?? ''}`} · ${formatCurrency(decisionTarget?.amount ?? 0)}`}
        size="sm"
      >
        <div className="space-y-4">
          {decisionTarget?.reason && (
            <div className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Reason</p>
              {decisionTarget.reason}
            </div>
          )}
          <Field label="Decision note" htmlFor="waiver-decision-notes" hint="Optional — shown in the member's request history.">
            <textarea
              id="waiver-decision-notes"
              rows={3}
              className="field-input resize-y"
              value={decisionNotes}
              onChange={(event) => setDecisionNotes(event.target.value)}
              placeholder="Add context for this decision"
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
              {decisionTarget?.decision === 'approve' ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
              Confirm {decisionTarget?.decision || 'decision'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
