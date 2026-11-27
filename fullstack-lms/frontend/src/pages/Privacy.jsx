import { useCallback, useEffect, useState } from 'react';
import { Eye, FileClock, LockKeyhole, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, formatDateTime, titleCase } from '../utils/format.js';

const PAGE_SIZE = 10;
const EMPTY_POLICY = { record_type: '', retention_days: '365', action: 'anonymize', description: '', is_active: true };
const EMPTY_REQUEST = { scope: 'reading_history', reason: '' };
const EMPTY_DECISION = { decision: 'approve', notes: '', scheduled_for: '' };
const EMPTY_ACCESS = { member_id: '', record_type: 'loans', reason: '', access_type: 'read', record_count: '' };
const VISIBILITY = [
  { id: 'private', label: 'Private — only me', hint: 'Staff must log a reason for any access.' },
  { id: 'faculty', label: 'Faculty and staff', hint: 'Visible to faculty and library staff.' },
  { id: 'staff', label: 'Library staff', hint: 'Visible to librarians and admins.' },
  { id: 'everyone', label: 'Everyone', hint: 'Visible to all signed-in users.' }
];

function rowsOf(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.rows || payload.policies || payload.requests || payload.logs || payload.items || [];
}

export default function Privacy() {
  const { isStaff, isAdmin } = useAuth();
  const { notify } = useToast();
  const [visibility, setVisibility] = useState({ visibility: 'private', notes: '' });
  const [policies, setPolicies] = useState([]);
  const [requests, setRequests] = useState([]);
  const [requestPage, setRequestPage] = useState(1);
  const [requestPagination, setRequestPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [logs, setLogs] = useState([]);
  const [logPage, setLogPage] = useState(1);
  const [logPagination, setLogPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [decisionTarget, setDecisionTarget] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [visibilityPayload, policyPayload, requestResponse, logResponse] = await Promise.all([
        api('/privacy/visibility').then(unwrap),
        api('/privacy/policies').then(unwrap),
        api('/privacy/deletion-requests', { params: { page: requestPage, limit: PAGE_SIZE } }),
        isAdmin ? api('/privacy/sensitive-access', { params: { page: logPage, limit: PAGE_SIZE } }) : Promise.resolve(null)
      ]);
      setVisibility(visibilityPayload || { visibility: 'private', notes: '' });
      setPolicies(rowsOf(policyPayload));
      setRequests(rowsOf(unwrap(requestResponse)));
      setRequestPagination(requestResponse.pagination || { page: requestPage, limit: PAGE_SIZE, total: 0 });
      if (logResponse) {
        setLogs(rowsOf(unwrap(logResponse)));
        setLogPagination(logResponse.pagination || { page: logPage, limit: PAGE_SIZE, total: 0 });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, requestPage, logPage]);

  useEffect(() => { load(); }, [load]);

  const open = (type, row = null) => {
    setModal(type);
    if (type === 'policy') setForm(row ? { ...row, retention_days: String(row.retention_days) } : EMPTY_POLICY);
    if (type === 'request') setForm(EMPTY_REQUEST);
    if (type === 'decision') setForm(EMPTY_DECISION);
    if (type === 'access') setForm(EMPTY_ACCESS);
    setDecisionTarget(row);
  };
  const close = () => { setModal(null); setForm({}); setDecisionTarget(null); };
  const setField = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const saveVisibility = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = unwrap(await api('/privacy/visibility', {
        method: 'PUT',
        body: { visibility: visibility.visibility, notes: visibility.notes || undefined }
      }));
      setVisibility(saved || visibility);
      notify('Reading-history visibility updated.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      if (modal === 'policy') {
        await api('/privacy/policies', {
          method: 'POST',
          body: {
            record_type: form.record_type.trim(),
            retention_days: Number(form.retention_days),
            action: form.action,
            description: form.description.trim() || undefined,
            is_active: Boolean(form.is_active)
          }
        });
        notify('Retention policy saved. Enforcement still requires a scheduled job.', 'success');
      } else if (modal === 'request') {
        await api('/privacy/deletion-requests', {
          method: 'POST',
          body: { scope: form.scope, reason: form.reason.trim() || undefined }
        });
        notify('Deletion request submitted. No records were purged automatically.', 'success');
      } else if (modal === 'decision') {
        await api(`/privacy/deletion-requests/${decisionTarget.id}/decide`, {
          method: 'POST',
          body: {
            decision: form.decision,
            notes: form.notes.trim() || undefined,
            scheduled_for: form.scheduled_for ? `${form.scheduled_for}T00:00:00Z` : undefined
          }
        });
        notify('Request decision recorded. Scheduled enforcement is required.', 'success');
      } else if (modal === 'access') {
        await api('/privacy/sensitive-access', {
          method: 'POST',
          body: {
            member_id: Number(form.member_id),
            record_type: form.record_type,
            reason: form.reason.trim(),
            access_type: form.access_type,
            record_count: form.record_count ? Number(form.record_count) : undefined,
            endpoint: window.location.pathname
          }
        });
        notify('Access logged for audit.', 'success');
      }
      close();
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const policyColumns = [
    { key: 'type', label: 'Record type', render: (row) => <span className="font-bold text-ink-900">{titleCase(row.record_type)}</span> },
    { key: 'days', label: 'Retention', render: (row) => <span className="text-xs text-ink-700">{row.retention_days} day(s)</span> },
    { key: 'action', label: 'Action at expiry', render: (row) => <StatusBadge status={row.action} label={titleCase(row.action)} /> },
    { key: 'active', label: 'Active', render: (row) => <span className="text-xs text-ink-700">{row.is_active ? 'Yes' : 'No'}</span> },
    {
      key: 'actions', label: 'Actions',
      render: (row) => isAdmin ? <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => open('policy', row)}>Edit</button> : <span className="text-xs text-ink-500">Read only</span>
    }
  ];

  const requestColumns = [
    { key: 'id', label: 'ID', render: (row) => <span className="font-mono text-xs text-ink-700">#{row.id}</span> },
    { key: 'member', label: 'Member', render: (row) => <span className="text-xs text-ink-700">Member #{row.member_id}</span> },
    { key: 'scope', label: 'Scope', render: (row) => <span className="text-xs text-ink-700">{titleCase(row.scope)}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} label={titleCase(row.status)} /> },
    { key: 'created', label: 'Submitted', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions', label: 'Actions',
      render: (row) => isAdmin && row.status === 'pending'
        ? <button type="button" className="btn-primary min-h-9 px-3" onClick={() => open('decision', row)}>Decide</button>
        : <span className="text-xs text-ink-500">{row.decision_notes || '—'}</span>
    }
  ];

  const logColumns = [
    { key: 'id', label: 'ID', render: (row) => <span className="font-mono text-xs text-ink-700">#{row.id}</span> },
    { key: 'actor', label: 'Staff user', render: (row) => <span className="text-xs text-ink-700">User #{row.actor_user_id}</span> },
    { key: 'subject', label: 'Member', render: (row) => <span className="text-xs text-ink-700">Member #{row.subject_member_id}</span> },
    { key: 'type', label: 'Records', render: (row) => <span className="text-xs text-ink-700">{titleCase(row.record_type)} · {titleCase(row.access_type || 'read')}</span> },
    { key: 'reason', label: 'Reason', render: (row) => <span className="line-clamp-2 text-xs text-ink-600">{row.reason}</span> },
    { key: 'at', label: 'When', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.created_at)}</span> }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Governance"
        title="Privacy and data governance"
        description="Control reading-history visibility, review retention policies, and submit deletion requests. Retention actions are advisory until a scheduled enforcement job is configured."
        actions={<button type="button" className="btn-secondary" onClick={load} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>}
      />

      {error ? (
        <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={load} /></div>
      ) : (
        <div className="space-y-5">
          <section className="surface-card p-5" aria-labelledby="visibility-heading">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="visibility-heading" className="flex items-center gap-2 font-display text-lg font-bold text-ink-900"><Eye size={18} className="text-brand-700" aria-hidden="true" /> Reading-history visibility</h2>
                <p className="mt-1 text-sm text-ink-600">You decide who can see your reading history. Staff access to private records is logged.</p>
              </div>
              <span className="badge bg-brand-100 text-brand-800">{titleCase(visibility.visibility || 'private')}</span>
            </div>
            <form onSubmit={saveVisibility} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                {VISIBILITY.map((option) => (
                  <label key={option.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${visibility.visibility === option.id ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white'}`}>
                    <input type="radio" name="visibility" className="mt-1 h-4 w-4" value={option.id} checked={visibility.visibility === option.id} onChange={(event) => setVisibility({ ...visibility, visibility: event.target.value })} />
                    <span>
                      <span className="block font-semibold text-ink-800">{option.label}</span>
                      <span className="block text-xs text-ink-500">{option.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="space-y-4">
                <Field label="Note" htmlFor="visibility-notes"><textarea id="visibility-notes" className="field-input" rows="4" value={visibility.notes || ''} onChange={(event) => setVisibility({ ...visibility, notes: event.target.value })} maxLength={300} /></Field>
                <button type="submit" className="btn-primary" disabled={busy}><LockKeyhole size={15} aria-hidden="true" /> Save visibility</button>
              </div>
            </form>
          </section>

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Policies" value={policies.length} icon={FileClock} tone="brand" />
            <StatCard label="Deletion requests" value={requestPagination.total} icon={Trash2} tone="amber" hint="Nothing purged automatically" />
            <StatCard label="Logged reads" value={logPagination.total} icon={ShieldCheck} tone="green" hint={isAdmin ? 'Admin review' : 'Staff only'} />
          </div>

          <section className="surface-card overflow-hidden" aria-labelledby="policies-heading">
            <div className="flex flex-col gap-3 border-b border-ink-200 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="policies-heading" className="font-display text-lg font-bold text-ink-900">Retention policies</h2>
                <p className="mt-1 text-xs text-ink-500">Enforcement is a scheduled-job dependency; this page records policy and decisions only.</p>
              </div>
              {isAdmin && <button type="button" className="btn-primary" onClick={() => open('policy')}><Plus size={15} aria-hidden="true" /> Add policy</button>}
            </div>
            <DataTable columns={policyColumns} rows={policies} loading={loading} emptyTitle="No retention policies" emptyDescription="Administrators can define retention windows and actions." rowKey={(row, index) => row.id ?? index} />
          </section>

          <section className="surface-card overflow-hidden" aria-labelledby="requests-heading">
            <div className="flex flex-col gap-3 border-b border-ink-200 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="requests-heading" className="font-display text-lg font-bold text-ink-900">Deletion requests</h2>
                <p className="mt-1 text-xs text-ink-500">Approval records intent. No records are deleted until enforcement runs.</p>
              </div>
              <button type="button" className="btn-primary" onClick={() => open('request')}><Plus size={15} aria-hidden="true" /> Request deletion</button>
            </div>
            <DataTable columns={requestColumns} rows={requests} loading={loading} emptyTitle="No deletion requests" emptyDescription="Submit a request to start the governed deletion workflow." rowKey={(row, index) => row.id ?? index} />
            <Pagination page={requestPagination.page} limit={requestPagination.limit} total={requestPagination.total} onPageChange={setRequestPage} />
          </section>

          {isStaff && (
            <section className="surface-card overflow-hidden" aria-labelledby="access-heading">
              <div className="flex flex-col gap-3 border-b border-ink-200 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 id="access-heading" className="font-display text-lg font-bold text-ink-900">Sensitive access log</h2>
                  <p className="mt-1 text-xs text-ink-500">Log every read of another member's loans, fines, reviews or reading history.</p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => open('access')}><ShieldCheck size={15} aria-hidden="true" /> Log an access</button>
              </div>
              {isAdmin ? (
                <>
                  <DataTable columns={logColumns} rows={logs} loading={loading} emptyTitle="No logged access" emptyDescription="Staff reads of sensitive records will appear here." rowKey={(row, index) => row.id ?? index} />
                  <Pagination page={logPagination.page} limit={logPagination.limit} total={logPagination.total} onPageChange={setLogPage} />
                </>
              ) : (
                <p className="p-5 text-sm text-ink-600">Administrators can review the complete access log.</p>
              )}
            </section>
          )}
        </div>
      )}

      <Modal open={modal === 'policy'} onClose={close} title="Retention policy" description="Policies describe intended handling; they do not purge data automatically.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Record type" htmlFor="policy-type" required><input id="policy-type" className="field-input" value={form.record_type || ''} onChange={(event) => setField('record_type', event.target.value)} maxLength={80} required /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Retention days" htmlFor="policy-days" required><input id="policy-days" type="number" min="0" max="36500" className="field-input" value={form.retention_days || '0'} onChange={(event) => setField('retention_days', event.target.value)} required /></Field>
            <Field label="Action at expiry" htmlFor="policy-action">
              <select id="policy-action" className="field-input" value={form.action || 'keep'} onChange={(event) => setField('action', event.target.value)}>
                {['keep', 'anonymize', 'delete'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Description" htmlFor="policy-description"><textarea id="policy-description" className="field-input" rows="3" value={form.description || ''} onChange={(event) => setField('description', event.target.value)} maxLength={500} /></Field>
          <label className="flex items-center gap-2 text-sm text-ink-700"><input type="checkbox" className="h-4 w-4" checked={Boolean(form.is_active)} onChange={(event) => setField('is_active', event.target.checked)} /> Active</label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Save policy</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'request'} onClose={close} title="Request data deletion" description="An administrator reviews the request; records are not purged by this action.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Scope" htmlFor="request-scope">
            <select id="request-scope" className="field-input" value={form.scope || 'reading_history'} onChange={(event) => setField('scope', event.target.value)}>
              {['reading_history', 'loans', 'reviews', 'all_personal'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
            </select>
          </Field>
          <Field label="Reason" htmlFor="request-reason"><textarea id="request-reason" className="field-input" rows="3" value={form.reason || ''} onChange={(event) => setField('reason', event.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Submit request</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'decision'} onClose={close} title="Decide deletion request" description="No records will be purged. Enforcement must run as a scheduled job.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Decision" htmlFor="decision-status">
            <select id="decision-status" className="field-input" value={form.decision || 'approve'} onChange={(event) => setField('decision', event.target.value)}>
              {['approve', 'reject', 'complete'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
            </select>
          </Field>
          <Field label="Scheduled enforcement date" htmlFor="decision-date" hint="Optional advisory date only."><input id="decision-date" type="date" className="field-input" value={form.scheduled_for || ''} onChange={(event) => setField('scheduled_for', event.target.value)} /></Field>
          <Field label="Notes" htmlFor="decision-notes"><textarea id="decision-notes" className="field-input" rows="3" value={form.notes || ''} onChange={(event) => setField('notes', event.target.value)} maxLength={500} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Save decision</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'access'} onClose={close} title="Log sensitive access" description="Record who accessed another member's personal records and why.">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Member ID" htmlFor="access-member" required><input id="access-member" type="number" min="1" className="field-input" value={form.member_id || ''} onChange={(event) => setField('member_id', event.target.value)} required /></Field>
            <Field label="Record type" htmlFor="access-type">
              <select id="access-type" className="field-input" value={form.record_type || 'loans'} onChange={(event) => setField('record_type', event.target.value)}>
                {['loans', 'fines', 'reviews', 'reading_history'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Access type" htmlFor="access-mode">
              <select id="access-mode" className="field-input" value={form.access_type || 'read'} onChange={(event) => setField('access_type', event.target.value)}>
                {['read', 'export'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            </Field>
            <Field label="Record count" htmlFor="access-count"><input id="access-count" type="number" min="0" className="field-input" value={form.record_count || ''} onChange={(event) => setField('record_count', event.target.value)} /></Field>
          </div>
          <Field label="Reason" htmlFor="access-reason" required><textarea id="access-reason" className="field-input" rows="3" value={form.reason || ''} onChange={(event) => setField('reason', event.target.value)} maxLength={300} required /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Log access</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
