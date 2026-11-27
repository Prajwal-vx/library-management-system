import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Keyboard,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  ScanLine,
  ShieldCheck
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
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

const EMPTY_TARGET = {
  memberPayload: '',
  memberId: '',
  copyPayload: '',
  copyId: '',
  rfidTag: '',
  notes: '',
  dueAt: '',
  condition: 'good'
};

function extractRows(response) {
  const data = unwrap(response);
  const pagination = response?.pagination || data?.pagination || {};
  if (Array.isArray(data)) return { rows: data, pagination };
  if (Array.isArray(data?.rows)) return { rows: data.rows, pagination };
  return { rows: [], pagination };
}

function toneBadge(value) {
  const key = String(value || '').toLowerCase();
  const tone = key === 'success'
    ? 'bg-emerald-100 text-emerald-800'
    : key === 'failure'
      ? 'bg-red-100 text-red-700'
      : 'bg-ink-100 text-ink-700';
  return <span className={`badge ${tone}`}>{key ? titleCase(key) : '—'}</span>;
}

export default function Kiosk() {
  const { isStaff, user, member } = useAuth();
  const { notify } = useToast();

  const [terminals, setTerminals] = useState([]);
  const [terminalId, setTerminalId] = useState('');
  const [terminalCode, setTerminalCode] = useState('');
  const [sessionNotes, setSessionNotes] = useState('');
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(false);

  const [action, setAction] = useState('issue');
  const [target, setTarget] = useState(EMPTY_TARGET);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [transactions, setTransactions] = useState([]);
  const [txPagination, setTxPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [txFilters, setTxFilters] = useState({ status: 'all', transaction_type: 'all' });
  const [txPage, setTxPage] = useState(1);
  const [txLoading, setTxLoading] = useState(true);
  const [txError, setTxError] = useState('');

  const [errors, setErrors] = useState([]);
  const [errorsLoading, setErrorsLoading] = useState(false);

  const loadTerminals = useCallback(async () => {
    try {
      const data = unwrap(await api('/kiosk/terminals'));
      const rows = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
      setTerminals(rows);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  }, [notify]);

  const loadTransactions = useCallback(async () => {
    setTxLoading(true);
    setTxError('');
    try {
      const response = await api('/kiosk/transactions', {
        params: {
          status: txFilters.status === 'all' ? undefined : txFilters.status,
          transaction_type: txFilters.transaction_type === 'all' ? undefined : txFilters.transaction_type,
          page: txPage,
          limit: 20
        }
      });
      const result = extractRows(response);
      setTransactions(result.rows);
      setTxPagination(result.pagination);
    } catch (requestError) {
      setTxError(requestError.message);
      setTransactions([]);
    } finally {
      setTxLoading(false);
    }
  }, [txFilters, txPage]);

  const loadErrors = useCallback(async () => {
    if (!isStaff) return;
    setErrorsLoading(true);
    try {
      const data = unwrap(await api('/kiosk/errors', { params: { limit: 20 } }));
      setErrors(Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : []);
    } catch {
      setErrors([]);
    } finally {
      setErrorsLoading(false);
    }
  }, [isStaff]);

  useEffect(() => {
    loadTerminals();
  }, [loadTerminals]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    loadErrors();
  }, [loadErrors]);

  const startSession = async (event) => {
    event.preventDefault();
    if (!terminalId && !terminalCode.trim()) {
      setFormError('Choose a terminal or enter its code.');
      return;
    }
    setFormError('');
    setSessionLoading(true);
    try {
      const payload = { notes: sessionNotes.trim() || null };
      if (terminalId) payload.terminal_id = Number(terminalId);
      else payload.terminal_code = terminalCode.trim().toUpperCase();
      const created = unwrap(await api('/kiosk/sessions', { method: 'POST', body: payload }));
      setSession(created);
      setTerminalCode('');
      setSessionNotes('');
      notify(`Kiosk session #${created?.id ?? ''} started.`, 'success');
      await loadTransactions();
    } catch (requestError) {
      setFormError(requestError.message);
    } finally {
      setSessionLoading(false);
    }
  };

  const closeSession = async () => {
    if (!session) return;
    setSessionLoading(true);
    try {
      await api(`/kiosk/sessions/${session.id}/close`, { method: 'POST' });
      setSession(null);
      setTarget(EMPTY_TARGET);
      notify('Kiosk session closed.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSessionLoading(false);
    }
  };

  const updateTarget = (field, value) => {
    setTarget((current) => ({ ...current, [field]: value }));
    setFormError('');
  };

  const submitTarget = async (event) => {
    event.preventDefault();
    if (!session) {
      setFormError('Start a kiosk session first.');
      return;
    }
    if (!target.copyPayload.trim() && !target.copyId) {
      setFormError('Scan a book QR/barcode or enter a copy ID.');
      return;
    }
    const body = {
      session_id: session.id,
      rfid_tag: target.rfidTag.trim() || null,
      notes: target.notes.trim() || null
    };
    if (isStaff && target.memberPayload.trim()) body.member_payload = target.memberPayload.trim();
    else if (isStaff && target.memberId) body.member_id = Number(target.memberId);
    if (target.copyPayload.trim()) body.book_payload = target.copyPayload.trim();
    else body.copy_id = Number(target.copyId);
    if (action === 'issue') {
      if (target.dueAt) body.due_at = `${target.dueAt}T23:59:59Z`;
    } else {
      body.condition = target.condition;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const response = unwrap(
        await api(action === 'issue' ? '/kiosk/issue' : '/kiosk/return', {
          method: 'POST',
          body
        })
      );
      notify(
        action === 'issue'
          ? `Loan #${response?.loan?.id ?? ''} issued at the kiosk.`
          : 'Return recorded at the kiosk.',
        'success'
      );
      setTarget((current) => ({ ...EMPTY_TARGET, memberPayload: current.memberPayload, memberId: current.memberId }));
      await Promise.all([loadTransactions(), loadErrors()]);
    } catch (requestError) {
      setFormError(requestError.message);
      await Promise.all([loadTransactions(), loadErrors()]);
    } finally {
      setSubmitting(false);
    }
  };

  const successCount = transactions.filter((row) => row.status === 'success').length;
  const failureCount = transactions.filter((row) => row.status === 'failure').length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Self-service"
        title="Borrowing kiosk"
        description="Scan QR codes (or type an RFID tag string) to issue and return books. Eligibility is always checked on the server — the kiosk never trusts client flags."
        actions={
          <button type="button" className="btn-secondary" onClick={() => { loadTerminals(); loadTransactions(); loadErrors(); }}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Terminals" value={terminals.length} icon={Monitor} hint="Available stations" />
        <StatCard label="Session" value={session ? `#${session.id}` : 'None'} icon={session ? ShieldCheck : LogOut} hint={session ? `Terminal ${session.terminal_code}` : 'Not started'} />
        <StatCard label="Successful (page)" value={successCount} icon={CheckCircle2} tone="green" />
        <StatCard label="Failed (page)" value={failureCount} icon={AlertCircle} tone="red" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <Monitor size={18} className="text-brand-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink-900">1. Open a kiosk session</h2>
          </div>
          {session ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm font-semibold text-emerald-900">
                Active session #{session.id} · {session.terminal_label || session.terminal_code}
              </p>
              <p className="mt-1 text-xs text-emerald-800">Started {formatDateTime(session.started_at)}</p>
              <button type="button" className="btn-secondary mt-4" onClick={closeSession} disabled={sessionLoading}>
                <LogOut size={16} aria-hidden="true" /> Close session
              </button>
            </div>
          ) : (
            <form onSubmit={startSession} className="space-y-4">
              <Field label="Terminal" htmlFor="kiosk-terminal">
                <select
                  id="kiosk-terminal"
                  className="field-input min-h-11"
                  value={terminalId}
                  onChange={(event) => setTerminalId(event.target.value)}
                >
                  <option value="">Enter a terminal code instead…</option>
                  {terminals.map((terminal) => (
                    <option key={terminal.id} value={terminal.id}>
                      {terminal.label} ({terminal.terminal_code}) — {terminal.location || 'no location'}
                    </option>
                  ))}
                </select>
              </Field>
              {!terminalId && (
                <Field label="Terminal code" htmlFor="kiosk-terminal-code" hint="Use the code printed on the station.">
                  <input
                    id="kiosk-terminal-code"
                    className="field-input min-h-11"
                    value={terminalCode}
                    onChange={(event) => setTerminalCode(event.target.value)}
                    placeholder="e.g. KIOSK-01"
                    autoCapitalize="characters"
                  />
                </Field>
              )}
              <Field label="Notes" htmlFor="kiosk-session-notes">
                <input
                  id="kiosk-session-notes"
                  className="field-input min-h-11"
                  value={sessionNotes}
                  onChange={(event) => setSessionNotes(event.target.value)}
                  placeholder="Optional opening note"
                />
              </Field>
              {formError && <p className="text-sm font-medium text-red-600" role="alert">{formError}</p>}
              <button type="submit" className="btn-primary w-full min-h-11" disabled={sessionLoading}>
                {sessionLoading ? <Spinner size={16} /> : <LogIn size={16} aria-hidden="true" />} Start session
              </button>
            </form>
          )}
        </section>

        <section className={`surface-card p-5 ${session ? '' : 'opacity-70'}`}>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ScanLine size={18} className="text-brand-700" aria-hidden="true" />
              <h2 className="text-base font-bold text-ink-900">2. Scan and transact</h2>
            </div>
            <div className="inline-flex rounded-lg bg-ink-100 p-1" role="tablist" aria-label="Kiosk action">
              {['issue', 'return'].map((option) => (
                <button
                  key={option}
                  type="button"
                  role="tab"
                  aria-selected={action === option}
                  className={`min-h-9 flex-1 rounded-md px-3 text-sm font-semibold capitalize ${action === option ? 'bg-white text-brand-800 shadow-sm' : 'text-ink-600'}`}
                  onClick={() => { setAction(option); setFormError(''); }}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={submitTarget} className="space-y-4">
            {isStaff ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Member QR / membership no" htmlFor="kiosk-member-payload" hint="Optional if you enter a member ID.">
                  <input
                    id="kiosk-member-payload"
                    className="field-input min-h-11"
                    value={target.memberPayload}
                    onChange={(event) => updateTarget('memberPayload', event.target.value)}
                    placeholder="SW:MEMBER:LMS-001"
                  />
                </Field>
                <Field label="Member ID" htmlFor="kiosk-member-id">
                  <input
                    id="kiosk-member-id"
                    type="number"
                    min="1"
                    className="field-input min-h-11"
                    value={target.memberId}
                    onChange={(event) => updateTarget('memberId', event.target.value)}
                    placeholder="Optional"
                  />
                </Field>
              </div>
            ) : (
              <p className="rounded-lg bg-ink-50 p-3 text-sm text-ink-700">
                Borrowing as {member?.membership_no || `member #${user?.member_id ?? '—'}`}. Your membership is resolved from your signed-in account.
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Book QR / barcode" htmlFor="kiosk-book-payload" required>
                <input
                  id="kiosk-book-payload"
                  className="field-input min-h-11"
                  value={target.copyPayload}
                  onChange={(event) => updateTarget('copyPayload', event.target.value)}
                  placeholder="SW:BOOK:COPY-1001"
                />
              </Field>
              <Field label="Copy ID" htmlFor="kiosk-copy-id" hint="Alternative to scanning.">
                <input
                  id="kiosk-copy-id"
                  type="number"
                  min="1"
                  className="field-input min-h-11"
                  value={target.copyId}
                  onChange={(event) => updateTarget('copyId', event.target.value)}
                  placeholder="Optional"
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="RFID tag (optional)" htmlFor="kiosk-rfid">
                <input
                  id="kiosk-rfid"
                  className="field-input min-h-11"
                  value={target.rfidTag}
                  onChange={(event) => updateTarget('rfidTag', event.target.value)}
                  placeholder="Recorded as text; no hardware SDK required"
                />
              </Field>
              {action === 'issue' ? (
                <Field label="Due date (optional)" htmlFor="kiosk-due">
                  <input
                    id="kiosk-due"
                    type="date"
                    className="field-input min-h-11"
                    value={target.dueAt}
                    onChange={(event) => updateTarget('dueAt', event.target.value)}
                  />
                </Field>
              ) : (
                <Field label="Return condition" htmlFor="kiosk-condition">
                  <select
                    id="kiosk-condition"
                    className="field-input min-h-11"
                    value={target.condition}
                    onChange={(event) => updateTarget('condition', event.target.value)}
                  >
                    <option value="good">Good</option>
                    <option value="damaged">Damaged</option>
                    <option value="lost">Lost</option>
                  </select>
                </Field>
              )}
            </div>

            <Field label="Notes" htmlFor="kiosk-notes">
              <input
                id="kiosk-notes"
                className="field-input min-h-11"
                value={target.notes}
                onChange={(event) => updateTarget('notes', event.target.value)}
                placeholder="Optional note saved with the transaction"
              />
            </Field>

            {formError && <p className="text-sm font-medium text-red-600" role="alert">{formError}</p>}

            <button type="submit" className="btn-primary w-full min-h-11" disabled={submitting || !session}>
              {submitting ? (
                <Spinner size={16} />
              ) : action === 'issue' ? (
                <ArrowRightLeft size={16} aria-hidden="true" />
              ) : (
                <ScanLine size={16} aria-hidden="true" />
              )}
              {action === 'issue' ? 'Issue book' : 'Record return'}
            </button>
            <p className="flex items-start gap-2 text-xs text-ink-500">
              <Keyboard size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              QR payloads such as <code>SW:BOOK:</code> and <code>SW:MEMBER:</code> are resolved server-side. RFID values are stored as plain text only.
            </p>
          </form>
        </section>
      </div>

      <section className="surface-card mt-6 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-ink-900">Kiosk transactions</h2>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by status"
              className="field-input min-h-10 w-auto"
              value={txFilters.status}
              onChange={(event) => { setTxFilters((current) => ({ ...current, status: event.target.value })); setTxPage(1); }}
            >
              <option value="all">All results</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
            </select>
            <select
              aria-label="Filter by type"
              className="field-input min-h-10 w-auto"
              value={txFilters.transaction_type}
              onChange={(event) => { setTxFilters((current) => ({ ...current, transaction_type: event.target.value })); setTxPage(1); }}
            >
              <option value="all">All types</option>
              <option value="issue">Issue</option>
              <option value="return">Return</option>
            </select>
          </div>
        </div>
        {txError ? (
          <ErrorState message={txError} onRetry={loadTransactions} />
        ) : (
          <DataTable
            loading={txLoading}
            rows={transactions}
            columns={[
              { label: 'When', key: 'created_at', render: (row) => formatDateTime(row.created_at) },
              { label: 'Terminal', key: 'terminal_code', render: (row) => row.terminal_code || `#${row.terminal_id}` },
              { label: 'Type', key: 'transaction_type', render: (row) => titleCase(row.transaction_type) },
              { label: 'Member', key: 'member_name', render: (row) => row.member_name || row.membership_no || '—' },
              { label: 'Copy', key: 'barcode', render: (row) => row.barcode || (row.copy_id ? `#${row.copy_id}` : '—') },
              { label: 'Result', key: 'status', render: (row) => toneBadge(row.status) },
              { label: 'Reason', key: 'reason', render: (row) => <span className="text-xs text-ink-600">{row.reason || '—'}</span> }
            ]}
            emptyTitle="No kiosk transactions"
            emptyDescription="Issues and returns made at the kiosk will appear here, including failures."
            emptyIcon={ScanLine}
          />
        )}
        <Pagination
          page={txPagination.page || txPage}
          limit={txPagination.limit || 20}
          total={txPagination.total || 0}
          onPageChange={setTxPage}
        />
      </section>

      {isStaff && (
        <section className="surface-card mt-6 overflow-hidden">
          <div className="border-b border-ink-200 px-5 py-4">
            <h2 className="text-base font-bold text-ink-900">Kiosk errors</h2>
            <p className="mt-1 text-xs text-ink-500">Failure details recorded with terminal ID and payload for follow-up.</p>
          </div>
          {errorsLoading ? (
            <div className="p-5"><Spinner /></div>
          ) : errors.length ? (
            <DataTable
              dense
              rows={errors}
              columns={[
                { label: 'When', key: 'created_at', render: (row) => formatDateTime(row.created_at) },
                { label: 'Terminal', key: 'terminal_code', render: (row) => row.terminal_code || '—' },
                { label: 'Code', key: 'error_code' },
                { label: 'Message', key: 'message' },
                { label: 'Transaction', key: 'transaction_id', render: (row) => (row.transaction_id ? `#${row.transaction_id}` : '—') }
              ]}
            />
          ) : (
            <EmptyState icon={CheckCircle2} title="No errors recorded" description="Failed kiosk transactions will be listed here." />
          )}
        </section>
      )}
    </div>
  );
}
