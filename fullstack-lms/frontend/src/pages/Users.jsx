import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Users as UsersIcon } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_FORM = { name: '', student_id: '', email: '', phone: '', password: '', role: 'member' };

export default function Users() {
  const { notify } = useToast();
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', role: '', status: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/users', { params: { q: debouncedQuery, role: filters.role, status: filters.status, page, limit: 20 } });
      setUsers(unwrap(response));
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.role, filters.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (user) => {
    setEditing(user);
    setForm({
      name: user.name || '',
      student_id: user.student_id || '',
      email: user.email || '',
      phone: user.phone || '',
      password: '',
      role: user.role || 'member'
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const saveUser = async (event) => {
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
      phone: form.phone.trim() || null,
      role: form.role
    };
    if (!editing) payload.password = form.password;

    setSaving(true);
    try {
      if (editing) {
        await api(`/users/${editing.id}`, { method: 'PATCH', body: payload });
        notify('User updated.', 'success');
      } else {
        await api('/users', { method: 'POST', body: payload });
        notify('User created.', 'success');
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

  const columns = [
    {
      key: 'user',
      label: 'User',
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
            {row.name?.slice(0, 1).toUpperCase() || 'U'}
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold text-ink-900">{row.name}</p>
            <p className="truncate text-xs text-ink-500">{row.email}</p>
          </div>
        </div>
      )
    },
    { key: 'student_id', label: 'Student ID', render: (row) => <span className="font-mono text-xs text-ink-700">{row.student_id || '—'}</span> },
    { key: 'role', label: 'Role', render: (row) => <StatusBadge status={row.role} /> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'last_login_at', label: 'Last login', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.last_login_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openEdit(row)} aria-label={`Edit ${row.name}`} title="Edit"><Pencil size={17} aria-hidden="true" /></button>
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Users"
        description="Manage staff and member accounts and their access roles."
        actions={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />Add user</button>}
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search name, email, or student ID" className="sm:max-w-xs" />
        <select value={filters.role} onChange={(event) => { setFilters({ ...filters, role: event.target.value }); setPage(1); }} className="field-input sm:w-40" aria-label="Filter by role">
          <option value="">All roles</option>
          <option value="admin">Admin</option>
          <option value="librarian">Librarian</option>
          <option value="member">Member</option>
        </select>
        <select value={filters.status} onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }} className="field-input sm:w-40" aria-label="Filter by status">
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
              rows={users}
              loading={loading}
              emptyTitle="No users found"
              emptyDescription="Try a different filter or create a new account."
              emptyIcon={UsersIcon}
              emptyAction={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" />Add user</button>}
            />
            {!loading && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit user' : 'Add a user'} description={editing ? 'Update account details and access level.' : 'Create an account for a staff member or member.'} size="lg">
        <form onSubmit={saveUser} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="user-name" error={formErrors.name} required>
              <input id="user-name" className="field-input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="Student ID" htmlFor="user-student-id" error={formErrors.student_id}>
              <input id="user-student-id" className="field-input" value={form.student_id} onChange={(event) => setForm({ ...form, student_id: event.target.value })} />
            </Field>
            <Field label="Email" htmlFor="user-email" error={formErrors.email} required>
              <input id="user-email" type="email" className="field-input" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </Field>
            <Field label="Phone" htmlFor="user-phone" error={formErrors.phone}>
              <input id="user-phone" type="tel" className="field-input" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </Field>
            {!editing && (
              <Field label="Temporary password" htmlFor="user-password" error={formErrors.password} required hint="Minimum 8 characters with upper, lower, and number.">
                <input id="user-password" type="text" className="field-input" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} autoComplete="new-password" />
              </Field>
            )}
            <Field label="Role" htmlFor="user-role" error={formErrors.role} required hint={form.role === 'member' ? 'A member profile is created automatically.' : undefined}>
              <select id="user-role" className="field-input" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
                <option value="member">Member</option>
                <option value="librarian">Librarian</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Create user'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
