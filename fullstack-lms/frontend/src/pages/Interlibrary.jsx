import { useCallback, useEffect, useState } from 'react';
import { Building2, Landmark, LibraryBig, Plus, Repeat2, Route, ScrollText, ShieldCheck } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { ErrorState, Field, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const STAFF_ROLES = ['admin', 'librarian'];
const ACADEMIC_ROLES = [...STAFF_ROLES, 'faculty'];

const emptyInstitution = { code: '', name: '', type: 'university', country: '' };
const emptyBranch = { institution_id: '', code: '', name: '', address: '' };
const emptyMembership = { institution_id: '', consortium_name: '', membership_role: 'member', contact_user_id: '', expires_at: '' };
const emptyPolicy = { institution_id: '', consortium_name: '', allowed_institution_id: '', max_loan_days: '14', max_items: '5', allows_transfers: true, requires_verification: true };
const emptyRequest = { book_id: '', owning_branch_id: '', requesting_branch_id: '', loan_period_days: '14' };

function rowsOf(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.rows)) return value.rows;
  return [];
}

function fieldErrors(error, setErrors) {
  const next = {};
  (error.details || []).forEach((detail) => {
    if (detail.field) next[detail.field] = detail.message;
  });
  setErrors({ ...next, form: error.message });
}

export default function Interlibrary() {
  const { user } = useAuth();
  const { notify } = useToast();
  const staff = STAFF_ROLES.includes(user?.role);
  const academic = ACADEMIC_ROLES.includes(user?.role);

  const [tab, setTab] = useState('requests');
  const [requests, setRequests] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [branches, setBranches] = useState([]);
  const [memberships, setMemberships] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyRequest);
  const [institutionForm, setInstitutionForm] = useState(emptyInstitution);
  const [branchForm, setBranchForm] = useState(emptyBranch);
  const [membershipForm, setMembershipForm] = useState(emptyMembership);
  const [policyForm, setPolicyForm] = useState(emptyPolicy);
  const [errors, setErrors] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [requestPayload, institutionPayload, branchPayload, membershipPayload, policyPayload] = await Promise.all([
        api('/interlibrary/requests', { params: { limit: 100 } }),
        api('/interlibrary/institutions'),
        api('/interlibrary/branches'),
        api('/interlibrary/memberships'),
        api('/interlibrary/policies')
      ]);
      setRequests(rowsOf(unwrap(requestPayload)));
      setInstitutions(rowsOf(unwrap(institutionPayload)));
      setBranches(rowsOf(unwrap(branchPayload)));
      setMemberships(rowsOf(unwrap(membershipPayload)));
      setPolicies(rowsOf(unwrap(policyPayload)));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openForm = (kind) => {
    setErrors({});
    if (kind === 'request') setForm({ ...emptyRequest, owning_branch_id: branches[0]?.id || '' });
    if (kind === 'institution') setInstitutionForm(emptyInstitution);
    if (kind === 'branch') setBranchForm({ ...emptyBranch, institution_id: institutions[0]?.id || '' });
    if (kind === 'membership') setMembershipForm({ ...emptyMembership, institution_id: institutions[0]?.id || '' });
    if (kind === 'policy') setPolicyForm({ ...emptyPolicy, institution_id: institutions[0]?.id || '' });
    setModal(kind);
  };

  const save = async (event, path, body, after) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(path, { method: 'POST', body });
      notify('Saved successfully.', 'success');
      setModal(null);
      after();
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const createRequest = (event) => save(event, '/interlibrary/requests', {
    book_id: Number(form.book_id),
    owning_branch_id: Number(form.owning_branch_id),
    requesting_branch_id: form.requesting_branch_id ? Number(form.requesting_branch_id) : undefined,
    loan_period_days: Number(form.loan_period_days)
  }, () => setForm(emptyRequest));

  const createInstitution = (event) => save(event, '/interlibrary/institutions', {
    code: institutionForm.code.trim(),
    name: institutionForm.name.trim(),
    type: institutionForm.type,
    country: institutionForm.country.trim() || undefined
  }, () => setInstitutionForm(emptyInstitution));

  const createBranch = (event) => save(event, '/interlibrary/branches', {
    institution_id: Number(branchForm.institution_id),
    code: branchForm.code.trim(),
    name: branchForm.name.trim(),
    address: branchForm.address.trim() || undefined
  }, () => setBranchForm(emptyBranch));

  const createMembership = (event) => save(event, '/interlibrary/memberships', {
    institution_id: Number(membershipForm.institution_id),
    consortium_name: membershipForm.consortium_name.trim(),
    membership_role: membershipForm.membership_role,
    contact_user_id: membershipForm.contact_user_id ? Number(membershipForm.contact_user_id) : undefined,
    expires_at: membershipForm.expires_at || undefined
  }, () => setMembershipForm(emptyMembership));

  const createPolicy = (event) => save(event, '/interlibrary/policies', {
    institution_id: Number(policyForm.institution_id),
    consortium_name: policyForm.consortium_name.trim() || undefined,
    allowed_institution_id: policyForm.allowed_institution_id ? Number(policyForm.allowed_institution_id) : undefined,
    max_loan_days: Number(policyForm.max_loan_days),
    max_items: Number(policyForm.max_items),
    allows_transfers: policyForm.allows_transfers,
    requires_verification: policyForm.requires_verification
  }, () => setPolicyForm(emptyPolicy));

  const actOnRequest = async (request, action, body = {}) => {
    setBusy(true);
    try {
      await api(`/interlibrary/requests/${request.id}/${action}`, { method: 'POST', body });
      notify(`Request ${action === 'decide' ? body.decision : action === 'transfer' ? 'sent' : 'returned'}.`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const pending = requests.filter((request) => request.status === 'pending').length;
  const inTransit = requests.filter((request) => request.status === 'in_transit').length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Collaboration"
        title="Inter-library resource sharing"
        description="Manage consortia, lending policies, borrowing requests, transfers and returns across participating libraries."
        actions={<button type="button" className="btn-primary" onClick={() => openForm('request')}><Plus size={16} /> New request</button>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Requests" value={requests.length} icon={ScrollText} tone="brand" />
        <StatCard label="Pending" value={pending} icon={ShieldCheck} tone="amber" />
        <StatCard label="In transit" value={inTransit} icon={Route} tone="teal" />
        <StatCard label="Institutions" value={institutions.length} icon={Landmark} tone="green" />
      </div>

      <div className="surface-card mb-6 flex flex-wrap gap-2 p-4">
        {[
          ['requests', 'Requests'],
          ['institutions', 'Institutions'],
          ['branches', 'Branches'],
          ['memberships', 'Consortium'],
          ['policies', 'Policies']
        ].map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(key)}>{label}</button>
        ))}
        {staff && tab === 'institutions' && <button type="button" className="btn-secondary" onClick={() => openForm('institution')}><Building2 size={16} /> Add institution</button>}
        {staff && tab === 'branches' && <button type="button" className="btn-secondary" onClick={() => openForm('branch')}><LibraryBig size={16} /> Add branch</button>}
        {staff && tab === 'memberships' && <button type="button" className="btn-secondary" onClick={() => openForm('membership')}><Plus size={16} /> Add membership</button>}
        {staff && tab === 'policies' && <button type="button" className="btn-secondary" onClick={() => openForm('policy')}><Plus size={16} /> Add policy</button>}
      </div>

      {error && <div className="mb-4"><ErrorState message={error} onRetry={load} /></div>}

      <div className="surface-card overflow-hidden">
        {tab === 'requests' ? (
          <DataTable
            loading={loading}
            rows={requests}
            emptyTitle="No sharing requests"
            emptyDescription="Create a request for a book held by a participating library."
            columns={[
              { key: 'id', label: 'Ref', render: (row) => `#${row.id}` },
              { key: 'book', label: 'Book', render: (row) => <div><p className="font-medium text-ink-900">{row.book_title}</p><p className="text-xs text-ink-500">{row.book_author || ''}</p></div> },
              { key: 'route', label: 'Route', render: (row) => <div><p className="text-sm text-ink-800">{row.owning_branch_name} → {row.requesting_branch_name}</p><p className="text-xs text-ink-500">{row.loan_period_days} day loan</p></div> },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
              { key: 'due', label: 'Due', render: (row) => formatDate(row.due_at) },
              {
                key: 'actions',
                label: 'Actions',
                render: (row) => academic ? (
                  <div className="flex flex-wrap gap-2">
                    {row.status === 'pending' && (
                      <>
                        <button type="button" className="btn-ghost" disabled={busy} onClick={() => actOnRequest(row, 'decide', { decision: 'approved' })}>Approve</button>
                        <button type="button" className="btn-ghost" disabled={busy} onClick={() => actOnRequest(row, 'decide', { decision: 'rejected' })}>Reject</button>
                      </>
                    )}
                    {row.status === 'approved' && <button type="button" className="btn-ghost" disabled={busy} onClick={() => actOnRequest(row, 'transfer')}>Transfer</button>}
                    {['in_transit', 'received'].includes(row.status) && <button type="button" className="btn-ghost" disabled={busy} onClick={() => actOnRequest(row, 'return')}>Return</button>}
                  </div>
                ) : <span className="text-xs text-ink-500">View only</span>
              }
            ]}
          />
        ) : tab === 'institutions' ? (
          <DataTable
            loading={loading}
            rows={institutions}
            emptyTitle="No institutions"
            emptyDescription={staff ? 'Register a participating institution.' : 'No institutions have been registered.'}
            columns={[
              { key: 'code', label: 'Code', render: (row) => <span className="font-semibold text-ink-900">{row.code}</span> },
              { key: 'name', label: 'Institution' },
              { key: 'type', label: 'Type', render: (row) => titleCase(row.type) },
              { key: 'country', label: 'Country', render: (row) => row.country || '—' },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> }
            ]}
          />
        ) : tab === 'branches' ? (
          <DataTable
            loading={loading}
            rows={branches}
            emptyTitle="No branches"
            emptyDescription="Branches identify the owning and requesting libraries for each loan."
            columns={[
              { key: 'code', label: 'Code' },
              { key: 'name', label: 'Branch', render: (row) => <div><p className="font-medium text-ink-900">{row.name}</p><p className="text-xs text-ink-500">{row.institution_name}</p></div> },
              { key: 'address', label: 'Address', render: (row) => row.address || '—' },
              { key: 'active', label: 'Active', render: (row) => <StatusBadge status={row.is_active ? 'active' : 'deactivated'} /> }
            ]}
          />
        ) : tab === 'memberships' ? (
          <DataTable
            loading={loading}
            rows={memberships}
            emptyTitle="No consortium memberships"
            emptyDescription="Memberships authorise lending between institutions."
            columns={[
              { key: 'consortium', label: 'Consortium', render: (row) => <span className="font-medium text-ink-900">{row.consortium_name}</span> },
              { key: 'institution', label: 'Institution', render: (row) => row.institution_name },
              { key: 'role', label: 'Role', render: (row) => titleCase(row.membership_role) },
              { key: 'contact', label: 'Contact user', render: (row) => row.primary_contact_user_id || '—' },
              { key: 'expires', label: 'Expires', render: (row) => formatDate(row.expires_at) },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> }
            ]}
          />
        ) : (
          <DataTable
            loading={loading}
            rows={policies}
            emptyTitle="No lending policies"
            emptyDescription="Policies cap loan periods and item counts for partner libraries."
            columns={[
              { key: 'institution', label: 'Owner', render: (row) => row.institution_name },
              { key: 'scope', label: 'Scope', render: (row) => row.consortium_name || `Institution #${row.allowed_institution_id}` },
              { key: 'days', label: 'Max days', render: (row) => row.max_loan_days },
              { key: 'items', label: 'Max items', render: (row) => row.max_items },
              { key: 'transfers', label: 'Transfers', render: (row) => <StatusBadge status={row.allows_transfers ? 'active' : 'deactivated'} /> },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status === 'active' ? 'active' : 'pending'} /> }
            ]}
          />
        )}
      </div>

      <Modal open={modal === 'request'} onClose={() => setModal(null)} title="Request an inter-library loan" description="Your institution is derived from your account; ownership is verified against the lending library's policy.">
        <form onSubmit={createRequest} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <Field label="Book ID" htmlFor="req-book" required error={errors.book_id}>
            <input id="req-book" type="number" min="1" className="field-input" value={form.book_id} onChange={(event) => setForm({ ...form, book_id: event.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owning branch" htmlFor="req-owner" required error={errors.owning_branch_id}>
              <select id="req-owner" className="field-input" value={form.owning_branch_id} onChange={(event) => setForm({ ...form, owning_branch_id: event.target.value })} required>
                <option value="">Select…</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.institution_name}</option>)}
              </select>
            </Field>
            <Field label="Requesting branch" htmlFor="req-branch" error={errors.requesting_branch_id} hint="Leave blank to use your institution's first active branch.">
              <select id="req-branch" className="field-input" value={form.requesting_branch_id} onChange={(event) => setForm({ ...form, requesting_branch_id: event.target.value })}>
                <option value="">Default branch</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.institution_name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Loan period (days)" htmlFor="req-days" required error={errors.loan_period_days}>
            <input id="req-days" type="number" min="1" max="365" className="field-input" value={form.loan_period_days} onChange={(event) => setForm({ ...form, loan_period_days: event.target.value })} required />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Submit request</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'institution'} onClose={() => setModal(null)} title="Register institution">
        <form onSubmit={createInstitution} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Code" htmlFor="inst-code" required error={errors.code}>
              <input id="inst-code" className="field-input" value={institutionForm.code} onChange={(event) => setInstitutionForm({ ...institutionForm, code: event.target.value })} required />
            </Field>
            <Field label="Type" htmlFor="inst-type" error={errors.type}>
              <select id="inst-type" className="field-input" value={institutionForm.type} onChange={(event) => setInstitutionForm({ ...institutionForm, type: event.target.value })}>
                {['school', 'college', 'university', 'public', 'other'].map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Name" htmlFor="inst-name" required error={errors.name}>
            <input id="inst-name" className="field-input" value={institutionForm.name} onChange={(event) => setInstitutionForm({ ...institutionForm, name: event.target.value })} required />
          </Field>
          <Field label="Country" htmlFor="inst-country" error={errors.country}>
            <input id="inst-country" className="field-input" value={institutionForm.country} onChange={(event) => setInstitutionForm({ ...institutionForm, country: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Register</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'branch'} onClose={() => setModal(null)} title="Add library branch">
        <form onSubmit={createBranch} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <Field label="Institution" htmlFor="branch-inst" required error={errors.institution_id}>
            <select id="branch-inst" className="field-input" value={branchForm.institution_id} onChange={(event) => setBranchForm({ ...branchForm, institution_id: event.target.value })} required>
              <option value="">Select…</option>
              {institutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Code" htmlFor="branch-code" required error={errors.code}>
              <input id="branch-code" className="field-input" value={branchForm.code} onChange={(event) => setBranchForm({ ...branchForm, code: event.target.value })} required />
            </Field>
            <Field label="Name" htmlFor="branch-name" required error={errors.name}>
              <input id="branch-name" className="field-input" value={branchForm.name} onChange={(event) => setBranchForm({ ...branchForm, name: event.target.value })} required />
            </Field>
          </div>
          <Field label="Address" htmlFor="branch-address" error={errors.address}>
            <input id="branch-address" className="field-input" value={branchForm.address} onChange={(event) => setBranchForm({ ...branchForm, address: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Add branch</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'membership'} onClose={() => setModal(null)} title="Add consortium membership" description="Assign a contact user to allow that institution's staff to manage incoming loans.">
        <form onSubmit={createMembership} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Institution" htmlFor="mem-inst" required error={errors.institution_id}>
              <select id="mem-inst" className="field-input" value={membershipForm.institution_id} onChange={(event) => setMembershipForm({ ...membershipForm, institution_id: event.target.value })} required>
                <option value="">Select…</option>
                {institutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
              </select>
            </Field>
            <Field label="Consortium" htmlFor="mem-name" required error={errors.consortium_name}>
              <input id="mem-name" className="field-input" value={membershipForm.consortium_name} onChange={(event) => setMembershipForm({ ...membershipForm, consortium_name: event.target.value })} required />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact user ID" htmlFor="mem-contact" error={errors.contact_user_id}>
              <input id="mem-contact" type="number" min="1" className="field-input" value={membershipForm.contact_user_id} onChange={(event) => setMembershipForm({ ...membershipForm, contact_user_id: event.target.value })} />
            </Field>
            <Field label="Expires" htmlFor="mem-expires" error={errors.expires_at}>
              <input id="mem-expires" type="date" className="field-input" value={membershipForm.expires_at} onChange={(event) => setMembershipForm({ ...membershipForm, expires_at: event.target.value })} />
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Add membership</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'policy'} onClose={() => setModal(null)} title="Add lending policy" description="A policy must target a consortium or a named partner institution.">
        <form onSubmit={createPolicy} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owning institution" htmlFor="pol-inst" required error={errors.institution_id}>
              <select id="pol-inst" className="field-input" value={policyForm.institution_id} onChange={(event) => setPolicyForm({ ...policyForm, institution_id: event.target.value })} required>
                <option value="">Select…</option>
                {institutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
              </select>
            </Field>
            <Field label="Consortium" htmlFor="pol-consortium" error={errors.consortium_name}>
              <input id="pol-consortium" className="field-input" value={policyForm.consortium_name} onChange={(event) => setPolicyForm({ ...policyForm, consortium_name: event.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Allowed institution ID" htmlFor="pol-allowed" error={errors.allowed_institution_id}>
              <input id="pol-allowed" type="number" min="1" className="field-input" value={policyForm.allowed_institution_id} onChange={(event) => setPolicyForm({ ...policyForm, allowed_institution_id: event.target.value })} />
            </Field>
            <Field label="Max loan days" htmlFor="pol-days" required error={errors.max_loan_days}>
              <input id="pol-days" type="number" min="1" max="365" className="field-input" value={policyForm.max_loan_days} onChange={(event) => setPolicyForm({ ...policyForm, max_loan_days: event.target.value })} required />
            </Field>
            <Field label="Max items" htmlFor="pol-items" required error={errors.max_items}>
              <input id="pol-items" type="number" min="1" max="50" className="field-input" value={policyForm.max_items} onChange={(event) => setPolicyForm({ ...policyForm, max_items: event.target.value })} required />
            </Field>
          </div>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={policyForm.allows_transfers} onChange={(event) => setPolicyForm({ ...policyForm, allows_transfers: event.target.checked })} />
              Allow transfers
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={policyForm.requires_verification} onChange={(event) => setPolicyForm({ ...policyForm, requires_verification: event.target.checked })} />
              Require verification
            </label>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Add policy</button>
          </div>
        </form>
      </Modal>

      <p className="mt-6 flex items-center gap-2 text-xs text-ink-500">
        <Repeat2 size={14} aria-hidden="true" />
        Requests are evaluated against active consortium memberships and the owning library's lending policy before submission.
      </p>
    </div>
  );
}
