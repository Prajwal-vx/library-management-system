import { useCallback, useEffect, useState } from 'react';
import { History, Pencil, Plus, Power, UserRound, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDate, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { name: '', student_id: '', email: '', phone: '', password: '', max_loans_override: '' };

export default function Members() {
  const { notify } = useToast();
  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(null);
  const [historyMember, setHistoryMember] = useState(null);
  const [memberToDeactivate, setMemberToDeactivate] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/members', { params: { q: debouncedQuery, status: filters.status, page, limit: 20 } });
      setMembers(unwrap(response));
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (member) => {
    setEditing(member);
    setForm({
      name: member.name || '',
      student_id: member.student_id || '',
      email: member.email || '',
      phone: member.phone || '',
      password: '',
      max_loans_override: member.max_loans_override ?? ''
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const saveMember = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Name is required.';
    if (!form.email.trim()) nextErrors.email = 'Email is required.';
    if (!editing && form.password.length < 8) nextErrors.password = 'Use at least 8 characters.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      student_id: form.student_id.trim() || null,
      phone: form.phone.trim() || null
    };
    if (!editing) payload.password = form.password;
    if (form.max_loans_override !== '') payload.max_loans_override = Number(form.max_loans_override);

    setSaving(true);
    try {
      if (editing) {
        await api(`/members/${editing.id}`, { method: 'PATCH', body: payload });
        notify('Member updated.', 'success');
      } else {
        await api('/members', { method: 'POST', body: payload });
        notify('Member account created.', 'success');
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

  const openHistory = async (member) => {
    setHistoryMember(member);
    setHistory(null);
    try {
      setHistory(unwrap(await api(`/members/${member.id}/history`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
      setHistory([]);
    }
  };

  const deactivate = async () => {
    if (!memberToDeactivate) return;
    setBusy(true);
    try {
      await api(`/members/${memberToDeactivate.id}/deactivate`, { method: 'PATCH' });
      notify('Member deactivated.', 'success');
      setMemberToDeactivate(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
            {row.name?.slice(0, 1).toUpperCase() || 'M'}
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold text-ink-900">{row.name}</p>
            <p className="truncate text-xs text-ink-500">{row.membership_no}</p>
          </div>
        </div>
      )
    },
    { key: 'student_id', label: 'Student ID', render: (row) => <span className="font-mono text-xs text-ink-700">{row.student_id || '—'}</span> },
    {
      key: 'contact',
      label: 'Contact',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-xs text-ink-700">{row.email}</p>
          <p className="truncate text-xs text-ink-500">{row.phone || '—'}</p>
        </div>
      )
    },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'joined_at', label: 'Joined', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.joined_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openHistory(row)} aria-label={`View history for ${row.name}`} title="Borrowing history">
            <History size={17} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openEdit(row)} aria-label={`Edit ${row.name}`} title="Edit">
            <Pencil size={17} aria-hidden="true" />
          </button>
          {row.status === 'active' && (
            <button
              type="button"
              className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
              onClick={() => setMemberToDeactivate(row)}
              aria-label={`Deactivate ${row.name}`}
              title="Deactivate"
            >
              <Power size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="People"
        title="Members"
        description="Create member accounts, update details, and review borrowing history."
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            Add member
          </button>
        }
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search name, email, student ID, or membership no." className="sm:max-w-sm" />
        <select value={filters.status} onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }} className="field-input sm:w-44" aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={members}
              loading={loading}
              emptyTitle="No members found"
              emptyDescription="Try a different search or add a new member."
              emptyIcon={Users}
              emptyAction={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" />Add member</button>}
            />
            {!loading && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit member' : 'Add a member'} description={editing ? 'Update member and account details.' : 'Create a library account and member profile.'} size="lg">
        <form onSubmit={saveMember} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="member-name" error={formErrors.name} required>
              <input id="member-name" className="field-input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="Student ID" htmlFor="member-student-id" error={formErrors.student_id}>
              <input id="member-student-id" className="field-input" value={form.student_id} onChange={(event) => setForm({ ...form, student_id: event.target.value })} />
            </Field>
            <Field label="Email" htmlFor="member-email" error={formErrors.email} required>
              <input id="member-email" type="email" className="field-input" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </Field>
            <Field label="Phone" htmlFor="member-phone" error={formErrors.phone}>
              <input id="member-phone" type="tel" className="field-input" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </Field>
            {!editing && (
              <Field label="Temporary password" htmlFor="member-password" error={formErrors.password} required hint="Share this securely with the member.">
                <input id="member-password" type="text" className="field-input" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} autoComplete="new-password" />
              </Field>
            )}
            <Field label="Loan limit override" htmlFor="member-limit" error={formErrors.max_loans_override} hint="Leave blank to use the library default.">
              <input id="member-limit" type="number" min="1" className="field-input" value={form.max_loans_override} onChange={(event) => setForm({ ...form, max_loans_override: event.target.value })} />
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Create member'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(historyMember)} onClose={() => { setHistoryMember(null); setHistory(null); }} title={`Borrowing history · ${historyMember?.name || ''}`} description="All recorded loans for this member." size="xl">
        {history === null ? (
          <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-ink-200">
            <DataTable
              dense
              rows={history}
              columns={[
                { key: 'title', label: 'Book', render: (row) => <div><p className="font-bold text-ink-900">{row.title}</p><p className="text-xs text-ink-500">{row.author}</p></div> },
                { key: 'barcode', label: 'Copy', render: (row) => <span className="font-mono text-xs text-ink-600">{row.barcode}</span> },
                { key: 'issued_at', label: 'Issued', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.issued_at)}</span> },
                { key: 'due_at', label: 'Due', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.due_at)}</span> },
                { key: 'returned_at', label: 'Returned', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.returned_at)}</span> },
                { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> }
              ]}
              emptyTitle="No borrowing history"
              emptyDescription="This member has not borrowed any books yet."
              emptyIcon={UserRound}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(memberToDeactivate)}
        onClose={() => setMemberToDeactivate(null)}
        onConfirm={deactivate}
        title="Deactivate this member?"
        message={`${memberToDeactivate?.name || 'This member'} will no longer be able to sign in. Borrowing history will be preserved.`}
        confirmLabel="Deactivate"
        loading={busy}
      />
    </div>
  );
}
