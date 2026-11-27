import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, ClipboardCheck, Plus, RotateCcw, Undo2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, isOverdue, titleCase } from '../utils/format.js';

const EMPTY_ISSUE = { member_id: '', book_id: '', copy_id: '', due_at: '', notes: '' };

export default function Loans({ mine = false }) {
  const { notify } = useToast();
  const [loans, setLoans] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '', overdue: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [members, setMembers] = useState([]);
  const [books, setBooks] = useState([]);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState(EMPTY_ISSUE);
  const [issueErrors, setIssueErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [returnLoan, setReturnLoan] = useState(null);
  const [returnForm, setReturnForm] = useState({ return_condition: 'good', notes: '' });
  const [renewLoan, setRenewLoan] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (mine) {
        const rows = unwrap(await api('/loans/mine', { params: { status: filters.status || undefined } }));
        setLoans(rows);
        setPagination({ page: 1, limit: rows.length || 20, total: rows.length });
      } else {
        const response = await api('/loans', {
          params: { q: debouncedQuery, status: filters.status, overdue: filters.overdue, page, limit: 20 }
        });
        setLoans(unwrap(response));
        setPagination(response.pagination || { page, limit: 20, total: 0 });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [mine, debouncedQuery, filters.status, filters.overdue, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (mine) return;
    Promise.all([
      api('/members', { params: { status: 'active', limit: 100 } }),
      api('/books', { params: { available: 'true', limit: 100 } })
    ])
      .then(([memberResponse, bookResponse]) => {
        setMembers(unwrap(memberResponse));
        setBooks(unwrap(bookResponse));
      })
      .catch(() => {});
  }, [mine]);

  const openIssue = () => {
    setIssueForm(EMPTY_ISSUE);
    setIssueErrors({});
    setIssueOpen(true);
  };

  const issue = async (event) => {
    event.preventDefault();
    if (!issueForm.member_id || !issueForm.book_id) {
      setIssueErrors({ form: 'Choose a member and a book.' });
      return;
    }
    const payload = {
      member_id: Number(issueForm.member_id),
      book_id: Number(issueForm.book_id),
      copy_id: issueForm.copy_id ? Number(issueForm.copy_id) : undefined,
      due_at: issueForm.due_at || undefined,
      notes: issueForm.notes.trim() || undefined
    };
    setSaving(true);
    setIssueErrors({});
    try {
      await api('/loans', { method: 'POST', body: payload });
      notify('Book issued successfully.', 'success');
      setIssueOpen(false);
      await Promise.all([load(), api('/books', { params: { available: 'true', limit: 100 } }).then((res) => setBooks(unwrap(res)))]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setIssueErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async (event) => {
    event.preventDefault();
    if (!returnLoan) return;
    setBusy(true);
    try {
      const result = unwrap(await api(`/loans/${returnLoan.id}/return`, { method: 'POST', body: returnForm }));
      const message = result?.lateFine > 0
        ? `Book returned. A late fine of $${Number(result.lateFine).toFixed(2)} was added.`
        : 'Book returned successfully.';
      notify(message, 'success');
      setReturnLoan(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const renew = async () => {
    if (!renewLoan) return;
    setBusy(true);
    try {
      await api(`/loans/${renewLoan.id}/renew`, { method: 'POST', body: {} });
      notify('Loan renewed.', 'success');
      setRenewLoan(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectedBook = books.find((book) => String(book.id) === String(issueForm.book_id));

  const columns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.book_title}</p>
          <p className="truncate text-xs text-ink-500">{row.book_author} · {row.barcode}</p>
        </div>
      )
    },
    ...(mine
      ? []
      : [
          {
            key: 'member',
            label: 'Member',
            render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name}</p><p className="text-xs text-ink-500">{row.membership_no}</p></div>
          }
        ]),
    { key: 'issued_at', label: 'Issued', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.issued_at)}</span> },
    {
      key: 'due_at',
      label: 'Due',
      render: (row) => (
        <div>
          <span className={`text-xs ${isOverdue(row) ? 'font-bold text-red-700' : 'text-ink-600'}`}>{formatDateTime(row.due_at)}</span>
          {Number(row.renewals_count) > 0 && <p className="mt-0.5 text-[11px] text-ink-500">{row.renewals_count} renewal(s)</p>}
        </div>
      )
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (isOverdue(row) ? <StatusBadge status="unpaid" label="Overdue" /> : <StatusBadge status={row.status} />)
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {row.status === 'active' && !row.returned_at && (
            <>
              {!mine && (
                <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => { setReturnLoan(row); setReturnForm({ return_condition: 'good', notes: '' }); }} aria-label={`Return ${row.book_title}`} title="Return">
                  <Undo2 size={17} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => setRenewLoan(row)} aria-label={`Renew ${row.book_title}`} title="Renew">
                <RotateCcw size={17} aria-hidden="true" />
              </button>
            </>
          )}
          {row.status !== 'active' && <span className="text-xs text-ink-400">{titleCase(row.status)}</span>}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Circulation"
        title={mine ? 'My loans' : 'Loans'}
        description={mine ? 'Review your borrowed books and renew eligible loans.' : 'Issue books, process returns, and keep track of overdue loans.'}
        actions={!mine && <button type="button" className="btn-primary" onClick={openIssue}><Plus size={17} aria-hidden="true" />Issue book</button>}
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        {!mine && (
          <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search member, book, or barcode" className="sm:max-w-xs" />
        )}
        <select
          value={filters.status}
          onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }}
          className="field-input sm:w-44"
          aria-label="Filter by loan status"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="returned">Returned</option>
          <option value="lost">Lost</option>
        </select>
        {!mine && (
          <select
            value={filters.overdue}
            onChange={(event) => { setFilters({ ...filters, overdue: event.target.value }); setPage(1); }}
            className="field-input sm:w-44"
            aria-label="Filter overdue loans"
          >
            <option value="">Any due status</option>
            <option value="true">Overdue only</option>
          </select>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={loans}
              loading={loading}
              emptyTitle={mine ? 'No loans yet' : 'No loans found'}
              emptyDescription={mine ? 'Books you borrow will appear here.' : 'Try a different filter or issue a book.'}
              emptyIcon={ClipboardCheck}
            />
            {!loading && !mine && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue a book" description="Choose an active member and an available copy." size="md">
        <form onSubmit={issue} noValidate className="space-y-4">
          {issueErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{issueErrors.form}</div>}
          <Field label="Member" htmlFor="issue-member" required error={issueErrors.member_id}>
            <select id="issue-member" className="field-input" value={issueForm.member_id} onChange={(event) => setIssueForm({ ...issueForm, member_id: event.target.value })}>
              <option value="">Select a member</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.membership_no}</option>)}
            </select>
          </Field>
          <Field label="Book" htmlFor="issue-book" required error={issueErrors.book_id}>
            <select id="issue-book" className="field-input" value={issueForm.book_id} onChange={(event) => setIssueForm({ ...issueForm, book_id: event.target.value, copy_id: '' })}>
              <option value="">Select a book</option>
              {books.map((book) => <option key={book.id} value={book.id}>{book.title} · {book.available_copies} available</option>)}
            </select>
          </Field>
          <Field label="Specific copy" htmlFor="issue-copy" hint="Optional — leave blank to pick the first available copy." error={issueErrors.copy_id}>
            <select id="issue-copy" className="field-input" value={issueForm.copy_id} onChange={(event) => setIssueForm({ ...issueForm, copy_id: event.target.value })}>
              <option value="">Automatic</option>
              {(selectedBook?.copies || []).filter((copy) => copy.status === 'available').map((copy) => <option key={copy.id} value={copy.id}>{copy.barcode}</option>)}
            </select>
          </Field>
          <Field label="Due date" htmlFor="issue-due" hint="Leave blank to use the library default." error={issueErrors.due_at}>
            <input id="issue-due" type="date" className="field-input" value={issueForm.due_at} onChange={(event) => setIssueForm({ ...issueForm, due_at: event.target.value })} />
          </Field>
          <Field label="Notes" htmlFor="issue-notes" error={issueErrors.notes}>
            <textarea id="issue-notes" rows={2} className="field-input resize-y" value={issueForm.notes} onChange={(event) => setIssueForm({ ...issueForm, notes: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setIssueOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Issue book
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(returnLoan)} onClose={() => setReturnLoan(null)} title="Return book" description={returnLoan ? `${returnLoan.book_title} · ${returnLoan.barcode}` : ''} size="sm">
        <form onSubmit={submitReturn} noValidate className="space-y-4">
          <Field label="Return condition" htmlFor="return-condition" required>
            <select id="return-condition" className="field-input" value={returnForm.return_condition} onChange={(event) => setReturnForm({ ...returnForm, return_condition: event.target.value })}>
              <option value="good">Good</option>
              <option value="damaged">Damaged</option>
              <option value="lost">Lost</option>
            </select>
          </Field>
          <Field label="Notes" htmlFor="return-notes">
            <textarea id="return-notes" rows={3} className="field-input resize-y" value={returnForm.notes} onChange={(event) => setReturnForm({ ...returnForm, notes: event.target.value })} placeholder="Optional condition notes" />
          </Field>
          <p className="flex items-start gap-2 rounded-xl bg-accent-50 p-3 text-xs text-accent-800">
            <CalendarClock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            Late fines are calculated automatically when the book is returned.
          </p>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setReturnLoan(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Confirm return
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(renewLoan)}
        onClose={() => setRenewLoan(null)}
        onConfirm={renew}
        title="Renew this loan?"
        message={`${renewLoan?.book_title || 'This book'} will be due later, subject to the library renewal rules.`}
        confirmLabel="Renew loan"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
