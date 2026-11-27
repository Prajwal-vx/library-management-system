import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, XCircle } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime } from '../utils/format.js';

const EMPTY_FORM = { book_id: '', member_id: '' };

export default function Reservations() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [reservations, setReservations] = useState([]);
  const [passports, setPassports] = useState({});
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [books, setBooks] = useState([]);
  const [members, setMembers] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [fulfillTarget, setFulfillTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let rows;
      if (isStaff) {
        const response = await api('/reservations', { params: { q: debouncedQuery, status: filters.status, page, limit: 20 } });
        rows = unwrap(response) || [];
        setReservations(rows);
        setPagination(response.pagination || { page, limit: 20, total: 0 });
      } else {
        rows = unwrap(await api('/reservations/mine')) || [];
        setReservations(rows);
        setPagination({ page: 1, limit: rows.length || 20, total: rows.length });
      }

      // Estimate queue wait from the book's average borrow duration.
      const bookIds = [...new Set(rows.map((row) => row.book_id).filter(Boolean))];
      if (bookIds.length) {
        const entries = await Promise.all(bookIds.map(async (bookId) => {
          try {
            const passport = unwrap(await api(`/passport/books/${bookId}`));
            return [bookId, Number(passport?.stats?.average_days) || 0];
          } catch {
            return [bookId, 0];
          }
        }));
        setPassports(Object.fromEntries(entries));
      } else {
        setPassports({});
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [isStaff, debouncedQuery, filters.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const loadOptions = useCallback(async () => {
    const [allBooks, activeMembers] = await Promise.all([
      api('/books', { params: { limit: 100 } }),
      isStaff ? api('/members', { params: { status: 'active', limit: 100 } }) : Promise.resolve(null)
    ]);
    setBooks(unwrap(allBooks));
    if (activeMembers) setMembers(unwrap(activeMembers));
  }, [isStaff]);

  useEffect(() => {
    loadOptions().catch(() => {
      // The form will still render with an empty selection if options cannot load.
    });
  }, [loadOptions]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
    loadOptions().catch(() => {});
  };

  const createReservation = async (event) => {
    event.preventDefault();
    if (!form.book_id || (isStaff && !form.member_id)) {
      setFormErrors({ form: 'Choose a book and, for staff, a member.' });
      return;
    }
    const payload = { book_id: Number(form.book_id) };
    if (isStaff) payload.member_id = Number(form.member_id);
    setSaving(true);
    setFormErrors({});
    try {
      await api('/reservations', { method: 'POST', body: payload });
      notify('Reservation placed.', 'success');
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

  const cancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await api(`/reservations/${cancelTarget.id}/cancel`, { method: 'POST', body: {} });
      notify('Reservation cancelled.', 'success');
      setCancelTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const fulfill = async () => {
    if (!fulfillTarget) return;
    setBusy(true);
    try {
      await api(`/reservations/${fulfillTarget.id}/fulfill`, { method: 'POST', body: {} });
      notify('Reservation fulfilled and loan created.', 'success');
      setFulfillTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const expire = async () => {
    setBusy(true);
    try {
      const result = unwrap(await api('/reservations/expire', { method: 'POST', body: {} }));
      notify(`${result?.expired ?? 0} expired reservation(s) cleared.`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const estimatedWait = (row) => {
    if (row.status !== 'pending') return null;
    const averageDays = Number(passports[row.book_id]) || 14;
    const position = Math.max(1, Number(row.position) || 1);
    return `~${Math.max(1, Math.ceil(averageDays * position))} days`;
  };

  const columns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => <div><p className="font-bold text-ink-900">{row.book_title}</p><p className="text-xs text-ink-500">{row.book_author}</p></div>
    },
    ...(isStaff
      ? [
          {
            key: 'member',
            label: 'Member',
            render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name}</p><p className="text-xs text-ink-500">{row.membership_no}</p></div>
          }
        ]
      : []),
    {
      key: 'position',
      label: 'Queue',
      render: (row) => (
        <div>
          <p className="font-bold tabular-nums text-ink-800">{isStaff ? `Position #${row.position}` : `You are #${row.position} in line`}</p>
          <p className="text-xs text-ink-500">{row.status === 'ready' ? 'Ready for pickup' : `Estimated wait ${estimatedWait(row) || '—'}`}</p>
        </div>
      )
    },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'reserved_at', label: 'Reserved', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.reserved_at)}</span> },
    {
      key: 'expires_at',
      label: 'Expires',
      render: (row) => <span className="text-xs text-ink-600">{row.expires_at ? formatDateTime(row.expires_at) : '—'}</span>
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {['pending', 'ready'].includes(row.status) && (
            <>
              {isStaff && row.status === 'ready' && (
                <button type="button" className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50" onClick={() => setFulfillTarget(row)} aria-label={`Fulfill reservation for ${row.book_title}`} title="Fulfill">
                  <CheckCircle2 size={17} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => setCancelTarget(row)} aria-label={`Cancel reservation for ${row.book_title}`} title="Cancel">
                <XCircle size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Circulation"
        title="Reservations"
        description={isStaff ? 'Manage the reservation queue and prepare books for collection.' : 'See your place in line, an estimated wait, and cancel holds you no longer need.'}
        actions={
          isStaff ? (
            <>
              <button type="button" className="btn-secondary" onClick={expire} disabled={busy}>Expire stale holds</button>
              <button type="button" className="btn-primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />New reservation</button>
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />Reserve a book</button>
          )
        }
      />

      {isStaff && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search book, member, or membership no." className="sm:max-w-xs" />
          <select value={filters.status} onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }} className="field-input sm:w-44" aria-label="Filter by reservation status">
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="ready">Ready</option>
            <option value="fulfilled">Fulfilled</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
        </div>
      )}

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={reservations}
              loading={loading}
              emptyTitle="No reservations found"
              emptyDescription="Reservations for unavailable books will appear here."
              emptyIcon={CalendarClock}
              emptyAction={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" />Reserve a book</button>}
            />
            {isStaff && !loading && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New reservation" description="Reserve a title while all copies are on loan." size="md">
        <form onSubmit={createReservation} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <Field label="Book" htmlFor="reservation-book" required error={formErrors.book_id}>
            <select id="reservation-book" className="field-input" value={form.book_id} onChange={(event) => setForm({ ...form, book_id: event.target.value })}>
              <option value="">Select a book</option>
              {books.map((book) => <option key={book.id} value={book.id}>{book.title} · {book.author} · {book.available_copies} available</option>)}
            </select>
          </Field>
          {isStaff && (
            <Field label="Member" htmlFor="reservation-member" required error={formErrors.member_id}>
              <select id="reservation-member" className="field-input" value={form.member_id} onChange={(event) => setForm({ ...form, member_id: event.target.value })}>
                <option value="">Select a member</option>
                {members.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.membership_no}</option>)}
              </select>
            </Field>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Place reservation
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={cancel}
        title="Cancel this reservation?"
        message={`Your place in the queue for “${cancelTarget?.book_title || ''}” will be released.`}
        confirmLabel="Cancel reservation"
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(fulfillTarget)}
        onClose={() => setFulfillTarget(null)}
        onConfirm={fulfill}
        title="Fulfill this reservation?"
        message={`Issue the held copy of “${fulfillTarget?.book_title || ''}” to ${fulfillTarget?.member_name || 'this member'} and create a loan.`}
        confirmLabel="Fulfill reservation"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
