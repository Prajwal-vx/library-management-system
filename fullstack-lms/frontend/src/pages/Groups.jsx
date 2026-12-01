import { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarClock, CheckCircle2, Crown, Eye, Plus, Trash2, UserPlus, Users, XCircle } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDate, formatDateTime } from '../utils/format.js';

const EMPTY_GROUP = { name: '', description: '' };
const EMPTY_MEMBER = { identifier: '' };
const EMPTY_REQUEST = { book_id: '', due_at: '' };
const EMPTY_DECISION = { notes: '' };

export default function Groups() {
  const { isStaff, user } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState('circles');
  const [groups, setGroups] = useState([]);
  const [groupPagination, setGroupPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [groupPage, setGroupPage] = useState(1);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState('');

  const [requests, setRequests] = useState([]);
  const [requestPagination, setRequestPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [requestFilters, setRequestFilters] = useState({ q: '', status: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [requestPage, setRequestPage] = useState(1);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState('');

  const [books, setBooks] = useState([]);
  const [detailGroup, setDetailGroup] = useState(null);
  const [detail, setDetail] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [groupForm, setGroupForm] = useState(EMPTY_GROUP);
  const [groupErrors, setGroupErrors] = useState({});
  const [memberOpen, setMemberOpen] = useState(false);
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER);
  const [memberErrors, setMemberErrors] = useState({});
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestForm, setRequestForm] = useState(EMPTY_REQUEST);
  const [requestErrors, setRequestErrors] = useState({});
  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decisionForm, setDecisionForm] = useState(EMPTY_DECISION);
  const [memberToRemove, setMemberToRemove] = useState(null);
  const [groupToDissolve, setGroupToDissolve] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(requestFilters.q), 250);
    return () => window.clearTimeout(timer);
  }, [requestFilters.q]);

  const loadGroups = useCallback(async () => {
    setGroupsLoading(true);
    setGroupsError('');
    try {
      const response = await api('/groups', { params: { page: groupPage, limit: 20 } });
      const rows = unwrap(response);
      setGroups(Array.isArray(rows) ? rows : []);
      setGroupPagination(response.pagination || { page: groupPage, limit: 20, total: rows.length || 0 });
    } catch (requestError) {
      setGroupsError(requestError.message);
    } finally {
      setGroupsLoading(false);
    }
  }, [groupPage]);

  const loadRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError('');
    try {
      const response = await api('/group-requests', {
        params: { q: debouncedQuery, status: requestFilters.status, page: requestPage, limit: 20 }
      });
      setRequests(unwrap(response));
      setRequestPagination(response.pagination || { page: requestPage, limit: 20, total: 0 });
    } catch (requestError) {
      setRequestsError(requestError.message);
    } finally {
      setRequestsLoading(false);
    }
  }, [debouncedQuery, requestFilters.status, requestPage]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (isStaff && tab === 'requests') loadRequests();
  }, [isStaff, tab, loadRequests]);

  useEffect(() => {
    api('/books', { params: { limit: 100 } })
      .then((response) => setBooks(unwrap(response)))
      .catch(() => {});
  }, []);

  const reloadDetail = useCallback(async () => {
    if (!detailGroup) return;
    try {
      setDetail(unwrap(await api(`/groups/${detailGroup.id}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  }, [detailGroup, notify]);

  const openGroup = async (group) => {
    setDetailGroup(group);
    setDetail(null);
    try {
      setDetail(unwrap(await api(`/groups/${group.id}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const closeDetail = () => {
    if (memberOpen || requestOpen || memberToRemove || groupToDissolve) return;
    setDetailGroup(null);
    setDetail(null);
  };

  const openCreate = () => {
    setGroupForm(EMPTY_GROUP);
    setGroupErrors({});
    setCreateOpen(true);
  };

  const createGroup = async (event) => {
    event.preventDefault();
    if (!groupForm.name.trim()) {
      setGroupErrors({ form: 'Give your circle a name.' });
      return;
    }
    setSaving(true);
    setGroupErrors({});
    try {
      await api('/groups', { method: 'POST', body: { name: groupForm.name.trim(), description: groupForm.description.trim() } });
      notify('Circle created.', 'success');
      setCreateOpen(false);
      await loadGroups();
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setGroupErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const openAddMember = () => {
    setMemberForm(EMPTY_MEMBER);
    setMemberErrors({});
    setMemberOpen(true);
  };

  const addMember = async (event) => {
    event.preventDefault();
    if (!memberForm.identifier.trim()) {
      setMemberErrors({ form: 'Enter an email, student ID, or name.' });
      return;
    }
    setSaving(true);
    setMemberErrors({});
    try {
      await api(`/groups/${detailGroup.id}/members`, { method: 'POST', body: { identifier: memberForm.identifier.trim() } });
      notify('Member added to the circle.', 'success');
      setMemberOpen(false);
      await Promise.all([loadGroups(), reloadDetail()]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setMemberErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const removeMember = async () => {
    if (!memberToRemove || !detailGroup) return;
    setBusy(true);
    try {
      await api(`/groups/${detailGroup.id}/members/${memberToRemove.id}`, { method: 'DELETE' });
      notify('Member removed from the circle.', 'success');
      setMemberToRemove(null);
      await Promise.all([loadGroups(), reloadDetail()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openRequestBook = () => {
    setRequestForm(EMPTY_REQUEST);
    setRequestErrors({});
    setRequestOpen(true);
  };

  const requestBook = async (event) => {
    event.preventDefault();
    if (!requestForm.book_id) {
      setRequestErrors({ form: 'Choose a book to request.' });
      return;
    }
    setSaving(true);
    setRequestErrors({});
    try {
      await api(`/groups/${detailGroup.id}/requests`, {
        method: 'POST',
        body: { book_id: Number(requestForm.book_id), due_at: requestForm.due_at || undefined }
      });
      notify('Book requested for your circle.', 'success');
      setRequestOpen(false);
      await Promise.all([loadGroups(), reloadDetail(), ...(isStaff ? [loadRequests()] : [])]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setRequestErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const cancelRequest = async (request) => {
    setBusy(true);
    try {
      await api(`/group-requests/${request.id}/cancel`, { method: 'POST', body: {} });
      notify('Request cancelled.', 'success');
      await Promise.all([loadGroups(), reloadDetail(), ...(isStaff ? [loadRequests()] : [])]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDecision = (request, action) => {
    setDecisionTarget({ request, action });
    setDecisionForm(EMPTY_DECISION);
  };

  const decideRequest = async (action) => {
    if (!decisionTarget) return;
    setBusy(true);
    try {
      await api(`/group-requests/${decisionTarget.request.id}/${action}`, {
        method: 'POST',
        body: { notes: decisionForm.notes.trim() }
      });
      notify(action === 'approve' ? 'Request approved.' : 'Request declined.', 'success');
      setDecisionTarget(null);
      await loadRequests();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const dissolveGroup = async () => {
    if (!groupToDissolve) return;
    setBusy(true);
    try {
      await api(`/groups/${groupToDissolve.id}`, { method: 'DELETE' });
      notify('Circle dissolved.', 'success');
      setGroupToDissolve(null);
      setDetailGroup(null);
      setDetail(null);
      await loadGroups();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const isLeader = (group) => Boolean(group && (isStaff || String(group.created_by_user_id) === String(user?.id)));

  const requestColumns = [
    {
      key: 'group',
      label: 'Circle',
      render: (row) => <p className="font-bold text-ink-900">{row.group_name || `Circle #${row.group_id}`}</p>
    },
    {
      key: 'book',
      label: 'Book',
      render: (row) => <div><p className="font-bold text-ink-900">{row.book_title || `Book #${row.book_id}`}</p><p className="text-xs text-ink-500">{row.book_author || ''}</p></div>
    },
    {
      key: 'requester',
      label: 'Requested by',
      render: (row) => <span className="text-ink-700">{row.requester_name || '—'}</span>
    },
    { key: 'due_at', label: 'Due', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.due_at)}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'created_at', label: 'Requested', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) =>
        ['pending'].includes(row.status) ? (
          <div className="flex justify-end gap-1">
            <button type="button" className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50" onClick={() => openDecision(row, 'approve')} aria-label={`Approve request ${row.id}`} title="Approve">
              <CheckCircle2 size={17} aria-hidden="true" />
            </button>
            <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => openDecision(row, 'decline')} aria-label={`Decline request ${row.id}`} title="Decline">
              <XCircle size={17} aria-hidden="true" />
            </button>
          </div>
        ) : null
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Borrowing circles"
        description="Form a circle, share a reading list, and request books together."
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            New circle
          </button>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Circle sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'circles'}
          onClick={() => setTab('circles')}
          className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'circles' ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
          }`}
        >
          My circles
        </button>
        {isStaff && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'requests'}
            onClick={() => setTab('requests')}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'requests' ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
          >
            Borrow requests
          </button>
        )}
      </div>

      {tab === 'circles' ? (
        <div className="surface-card overflow-hidden">
          {groupsError ? (
            <ErrorState message={groupsError} onRetry={loadGroups} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-ink-900">My circles</h2>
                  <p className="mt-0.5 text-xs text-ink-500">{isStaff ? 'All circles across the library.' : 'Circles you are a member of.'}</p>
                </div>
                <span className="badge bg-ink-100 text-ink-700">{groups.length} circle(s)</span>
              </div>
              {groupsLoading ? (
                <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
              ) : groups.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No circles yet"
                  description={isStaff ? 'Circles created by members will appear here.' : 'Create a circle to borrow books with friends or classmates.'}
                  action={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" />New circle</button>}
                />
              ) : (
                <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
                  {groups.map((group) => (
                    <div key={group.id} className="flex flex-col rounded-xl border border-ink-200 bg-white p-5 transition-shadow hover:shadow-md">
                      <div className="flex items-start justify-between gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Users size={19} aria-hidden="true" /></span>
                        <StatusBadge status={group.status} />
                      </div>
                      <h3 className="mt-3 truncate font-bold text-ink-900">{group.name}</h3>
                      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-ink-600">{group.description || 'No description provided.'}</p>
                      <div className="mt-4 flex flex-wrap gap-2 text-xs text-ink-500">
                        <span className="rounded-lg bg-ink-50 px-2 py-1">{group.members?.length || 0} member(s)</span>
                        <span className="rounded-lg bg-accent-50 px-2 py-1 text-accent-700">{group.request_count || 0} pending request(s)</span>
                      </div>
                      <button type="button" className="btn-secondary mt-4 w-full" onClick={() => openGroup(group)}>
                        <Eye size={16} aria-hidden="true" />
                        View circle
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!groupsLoading && (
                <Pagination page={groupPagination.page || groupPage} limit={groupPagination.limit || 20} total={groupPagination.total || 0} onPageChange={setGroupPage} />
              )}
            </>
          )}
        </div>
      ) : (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <SearchField value={requestFilters.q} onChange={(value) => { setRequestFilters({ ...requestFilters, q: value }); setRequestPage(1); }} placeholder="Search circle, book, or requester" className="sm:max-w-xs" />
          <select
            value={requestFilters.status}
            onChange={(event) => { setRequestFilters({ ...requestFilters, status: event.target.value }); setRequestPage(1); }}
            className="field-input sm:w-44"
            aria-label="Filter by request status"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="fulfilled">Fulfilled</option>
            <option value="declined">Declined</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      )}

      {tab === 'requests' && (
        <div className="surface-card overflow-hidden">
          {requestsError ? (
            <ErrorState message={requestsError} onRetry={loadRequests} />
          ) : (
            <>
              <DataTable
                columns={requestColumns}
                rows={requests}
                loading={requestsLoading}
                emptyTitle="No borrow requests"
                emptyDescription="Requests submitted by circles will appear here for review."
                emptyIcon={BookOpen}
              />
              {!requestsLoading && (
                <Pagination page={requestPagination.page || requestPage} limit={requestPagination.limit || 20} total={requestPagination.total || 0} onPageChange={setRequestPage} />
              )}
            </>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create a circle" description="Bring readers together under a shared borrowing group." size="md">
        <form onSubmit={createGroup} noValidate className="space-y-4">
          {groupErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{groupErrors.form}</div>}
          <Field label="Circle name" htmlFor="group-name" error={groupErrors.name} required>
            <input id="group-name" className="field-input" value={groupForm.name} onChange={(event) => setGroupForm({ ...groupForm, name: event.target.value })} placeholder="Saturday readers" />
          </Field>
          <Field label="Description" htmlFor="group-description" error={groupErrors.description}>
            <textarea id="group-description" rows={3} className="field-input resize-y" value={groupForm.description} onChange={(event) => setGroupForm({ ...groupForm, description: event.target.value })} placeholder="What will your circle read together?" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Create circle
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detailGroup)} onClose={closeDetail} title={detailGroup?.name || 'Circle'} description={detailGroup?.description || 'Members and borrow requests for this circle.'} size="lg">
        {!detail ? (
          <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge status={detail.status} />
              <span className="text-xs text-ink-500">Created {formatDate(detail.created_at)}</span>
            </div>

            <section aria-labelledby="circle-members-heading">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 id="circle-members-heading" className="text-sm font-bold text-ink-900">Members</h3>
                <button type="button" className="btn-secondary min-h-9" onClick={openAddMember}>
                  <UserPlus size={15} aria-hidden="true" />
                  Add member
                </button>
              </div>
              <ul className="divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-200">
                {(detail.members || []).length === 0 ? (
                  <li className="px-4 py-6 text-center text-sm text-ink-500">No members have joined this circle yet.</li>
                ) : (
                  detail.members.map((member) => {
                    const leader = member.role === 'leader' || String(member.id) === String(detail.created_by_user_id);
                    const canRemove = isLeader(detailGroup) && !leader;
                    return (
                      <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                          {String(member.name || '?').slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink-800">{member.name}</p>
                          {member.email && <p className="truncate text-xs text-ink-500">{member.email}</p>}
                        </div>
                        {leader ? (
                          <span className="badge bg-brand-100 text-brand-800"><Crown size={13} aria-hidden="true" />Leader</span>
                        ) : (
                          <StatusBadge status={member.role || 'member'} />
                        )}
                        {canRemove && (
                          <button
                            type="button"
                            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
                            onClick={() => setMemberToRemove(member)}
                            aria-label={`Remove ${member.name} from circle`}
                            title="Remove member"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </section>

            <section aria-labelledby="circle-requests-heading">
              <h3 id="circle-requests-heading" className="mb-3 text-sm font-bold text-ink-900">Borrow requests</h3>
              <ul className="divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-200">
                {(detail.requests || []).length === 0 ? (
                  <li className="px-4 py-6 text-center text-sm text-ink-500">No book requests have been made yet.</li>
                ) : (
                  detail.requests.map((request) => {
                    const canCancel = !isStaff && request.status === 'pending' && (!request.requested_by_user_id || String(request.requested_by_user_id) === String(user?.id));
                    return (
                      <li key={request.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-500"><BookOpen size={17} aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink-800">{request.book_title || `Book #${request.book_id}`}</p>
                          <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
                            <span>{request.requester_name || '—'}</span>
                            {request.due_at && <span className="inline-flex items-center gap-1"><CalendarClock size={12} aria-hidden="true" />Due {formatDate(request.due_at)}</span>}
                          </p>
                        </div>
                        <StatusBadge status={request.status} />
                        {canCancel && (
                          <button
                            type="button"
                            className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
                            onClick={() => cancelRequest(request)}
                            disabled={busy}
                            aria-label={`Cancel request ${request.id}`}
                            title="Cancel request"
                          >
                            <XCircle size={16} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </section>

            <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" className="btn-secondary" onClick={openRequestBook}>
                <Plus size={16} aria-hidden="true" />
                Request a book
              </button>
              {isLeader(detailGroup) && detail.status !== 'dissolved' && (
                <button type="button" className="btn-ghost text-red-600 hover:bg-red-50" onClick={() => setGroupToDissolve(detailGroup)}>
                  <Trash2 size={16} aria-hidden="true" />
                  Dissolve circle
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={memberOpen} onClose={() => setMemberOpen(false)} title="Add a member" description="Search by email address, student ID, or name." size="sm">
        <form onSubmit={addMember} noValidate className="space-y-4">
          {memberErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{memberErrors.form}</div>}
          <Field label="Member identifier" htmlFor="member-identifier" error={memberErrors.identifier} required>
            <input id="member-identifier" className="field-input" value={memberForm.identifier} onChange={(event) => setMemberForm({ ...memberForm, identifier: event.target.value })} placeholder="name@school.edu or student ID" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setMemberOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Add member
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={requestOpen} onClose={() => setRequestOpen(false)} title="Request a book" description="Choose a title and an optional due date for your circle." size="md">
        <form onSubmit={requestBook} noValidate className="space-y-4">
          {requestErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{requestErrors.form}</div>}
          <Field label="Book" htmlFor="group-request-book" error={requestErrors.book_id} required>
            <select id="group-request-book" className="field-input" value={requestForm.book_id} onChange={(event) => setRequestForm({ ...requestForm, book_id: event.target.value })}>
              <option value="">Select a book</option>
              {books.map((book) => <option key={book.id} value={book.id}>{book.title} · {book.author} · {book.available_copies} available</option>)}
            </select>
          </Field>
          <Field label="Preferred due date" htmlFor="group-request-due" error={requestErrors.due_at} hint="Leave blank to use the library default.">
            <input id="group-request-due" type="date" className="field-input" value={requestForm.due_at} onChange={(event) => setRequestForm({ ...requestForm, due_at: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setRequestOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Submit request
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={decisionTarget?.action === 'approve' ? 'Approve borrow request' : 'Decline borrow request'}
        description={decisionTarget ? `${decisionTarget.request.group_name || 'Circle'} · ${decisionTarget.request.book_title || 'Book'}` : ''}
        size="sm"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            decideRequest(decisionTarget.action);
          }}
          className="space-y-4"
        >
          <Field label="Notes" htmlFor="decision-notes" hint="Optional — shared with the circle." >
            <textarea id="decision-notes" rows={3} className="field-input resize-y" value={decisionForm.notes} onChange={(event) => setDecisionForm({ ...decisionForm, notes: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setDecisionTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className={decisionTarget?.action === 'approve' ? 'btn-primary' : 'btn-danger'} disabled={busy}>
              {busy && <Spinner size={16} />}
              {decisionTarget?.action === 'approve' ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
              {decisionTarget?.action === 'approve' ? 'Approve request' : 'Decline request'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(memberToRemove)}
        onClose={() => setMemberToRemove(null)}
        onConfirm={removeMember}
        title="Remove this member?"
        message={`${memberToRemove?.name || 'This member'} will no longer be able to borrow through this circle.`}
        confirmLabel="Remove member"
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(groupToDissolve)}
        onClose={() => setGroupToDissolve(null)}
        onConfirm={dissolveGroup}
        title="Dissolve this circle?"
        message={`“${groupToDissolve?.name || ''}” will be closed and all its members will lose access. Existing loans are preserved.`}
        confirmLabel="Dissolve circle"
        loading={busy}
      />
    </div>
  );
}
