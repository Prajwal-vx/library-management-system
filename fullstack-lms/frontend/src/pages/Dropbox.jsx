import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Info, Inbox, Undo2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, isOverdue, titleCase } from '../utils/format.js';

const EMPTY_NOTES = { notes: '' };
const EMPTY_VERIFY = { return_condition: 'good', notes: '' };

function DropboxBadge({ status }) {
  const key = status || 'none';
  const tone = key === 'dropped' ? 'bg-accent-100 text-accent-700' : key === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-ink-100 text-ink-700';
  const label = key === 'none' ? 'Not dropped' : titleCase(key);
  return <span className={`badge ${tone}`}>{label}</span>;
}

export default function Dropbox() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [loans, setLoans] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [dropTarget, setDropTarget] = useState(null);
  const [dropForm, setDropForm] = useState(EMPTY_NOTES);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyForm, setVerifyForm] = useState(EMPTY_VERIFY);
  const [verifyConfirm, setVerifyConfirm] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isStaff) {
        const response = await api('/loans/dropbox', { params: { page, limit: 20 } });
        setLoans(unwrap(response));
        setPagination(response.pagination || { page, limit: 20, total: 0 });
      } else {
        const response = await api('/loans/mine');
        const rows = unwrap(response);
        setLoans(Array.isArray(rows) ? rows : []);
        setPagination(response.pagination || { page: 1, limit: rows.length || 20, total: rows.length });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [isStaff, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openDropOff = (loan) => {
    setDropTarget(loan);
    setDropForm(EMPTY_NOTES);
  };

  const dropOff = async (event) => {
    event.preventDefault();
    if (!dropTarget) return;
    setBusy(true);
    try {
      await api(`/loans/${dropTarget.id}/drop-off`, { method: 'POST', body: { notes: dropForm.notes.trim() } });
      notify('Book placed in the dropbox. Fines are paused until it is processed.', 'success');
      setDropTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openVerify = (loan) => {
    setVerifyTarget(loan);
    setVerifyForm(EMPTY_VERIFY);
  };

  const confirmVerify = (event) => {
    event.preventDefault();
    if (!verifyTarget) return;
    setVerifyConfirm({ loan: verifyTarget, form: verifyForm });
    setVerifyTarget(null);
  };

  const verifyDrop = async () => {
    if (!verifyConfirm) return;
    setBusy(true);
    try {
      await api(`/loans/${verifyConfirm.loan.id}/verify-drop`, {
        method: 'POST',
        body: { return_condition: verifyConfirm.form.return_condition, notes: verifyConfirm.form.notes.trim() }
      });
      notify('Drop-off verified and loan closed.', 'success');
      setVerifyConfirm(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancelDrop = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await api(`/loans/${cancelTarget.id}/cancel-drop`, { method: 'POST', body: {} });
      notify('Drop-off cancelled.', 'success');
      setCancelTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const canDropOff = (row) => row.status === 'active' && !row.returned_at && ['none', 'cancelled', undefined, null].includes(row.dropbox_status);

  const staffColumns = [
    { key: 'id', label: 'Loan', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
    {
      key: 'book',
      label: 'Book / copy',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.book_title || `Book #${row.book_id}`}</p>
          <p className="truncate text-xs text-ink-500">{row.barcode ? `Copy ${row.barcode}` : row.copy_id ? `Copy #${row.copy_id}` : ''}</p>
        </div>
      )
    },
    { key: 'member', label: 'Member', render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name || '—'}</p><p className="text-xs text-ink-500">{row.membership_no || ''}</p></div> },
    {
      key: 'due',
      label: 'Due',
      render: (row) => <span className={`text-xs ${isOverdue(row) ? 'font-bold text-red-700' : 'text-ink-600'}`}>{formatDateTime(row.due_at)}</span>
    },
    { key: 'dropped', label: 'Dropped at', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.dropbox_at)}</span> },
    { key: 'notes', label: 'Drop note', render: (row) => <span className="text-xs text-ink-600">{row.dropbox_notes || '—'}</span> },
    { key: 'dropbox_status', label: 'Status', render: (row) => <DropboxBadge status={row.dropbox_status} /> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {row.dropbox_status === 'dropped' && (
            <>
              <button type="button" className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50" onClick={() => openVerify(row)} aria-label={`Verify drop for loan ${row.id}`} title="Verify drop">
                <CheckCircle2 size={17} aria-hidden="true" />
              </button>
              <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => setCancelTarget(row)} aria-label={`Cancel drop for loan ${row.id}`} title="Cancel drop">
                <Undo2 size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )
    }
  ];

  const memberColumns = [
    {
      key: 'book',
      label: 'Book / copy',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.book_title || `Book #${row.book_id}`}</p>
          <p className="truncate text-xs text-ink-500">{row.barcode ? `Copy ${row.barcode}` : row.copy_id ? `Copy #${row.copy_id}` : ''}</p>
        </div>
      )
    },
    {
      key: 'due',
      label: 'Due',
      render: (row) => <span className={`text-xs ${isOverdue(row) && row.dropbox_status !== 'dropped' ? 'font-bold text-red-700' : 'text-ink-600'}`}>{formatDateTime(row.due_at)}</span>
    },
    { key: 'loan_status', label: 'Loan status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'dropbox_status', label: 'Dropbox', render: (row) => <DropboxBadge status={row.dropbox_status} /> },
    { key: 'dropped', label: 'Dropped at', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.dropbox_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {canDropOff(row) && (
            <button type="button" className="btn-secondary min-h-9" onClick={() => openDropOff(row)}>
              <Inbox size={15} aria-hidden="true" />
              Drop off
            </button>
          )}
          {row.dropbox_status === 'dropped' && (
            <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => setCancelTarget(row)} aria-label={`Cancel drop for loan ${row.id}`} title="Cancel drop">
              <Undo2 size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Circulation"
        title={isStaff ? 'Dropbox' : 'After-hours dropbox'}
        description={isStaff ? 'Verify books left in the dropbox and close their loans.' : 'Place a borrowed book in the dropbox when the desk is closed.'}
      />

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
        <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-bold">Fines are paused while a book is in the dropbox.</p>
          <p className="mt-0.5 text-brand-800">They resume if a drop is cancelled. Staff verify the returned condition to complete the loan.</p>
        </div>
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-ink-900">{isStaff ? 'Dropped books' : 'Your loans'}</h2>
                <p className="mt-0.5 text-xs text-ink-500">{isStaff ? 'Awaiting verification or recently processed.' : 'Drop off an active loan or cancel a pending drop.'}</p>
              </div>
              <span className="badge bg-ink-100 text-ink-700">{loans.length} loan(s)</span>
            </div>
            <DataTable
              columns={isStaff ? staffColumns : memberColumns}
              rows={loans}
              loading={loading}
              emptyTitle={isStaff ? 'No dropped books' : 'No loans to drop off'}
              emptyDescription={isStaff ? 'Books left in the dropbox will appear here.' : 'Books you borrow will appear once they are issued.'}
              emptyIcon={Inbox}
            />
            {!loading && isStaff && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      {!isStaff && (
        <p className="mt-4 flex items-start gap-2 text-xs text-ink-500">
          <CalendarClock size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          Dropped books remain your responsibility until a librarian verifies the return condition.
        </p>
      )}

      <Modal open={Boolean(dropTarget)} onClose={() => setDropTarget(null)} title="Place in dropbox" description={dropTarget ? `${dropTarget.book_title || 'Book'} · Loan #${dropTarget.id}` : ''} size="sm">
        <form onSubmit={dropOff} className="space-y-4">
          <Field label="Note for staff" htmlFor="drop-notes" hint="Optional — e.g. where you left the book.">
            <textarea id="drop-notes" rows={3} className="field-input resize-y" value={dropForm.notes} onChange={(event) => setDropForm({ ...dropForm, notes: event.target.value })} />
          </Field>
          <p className="flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
            <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            Late fines are paused while the book is dropped.
          </p>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setDropTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Confirm drop-off
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(verifyTarget)} onClose={() => setVerifyTarget(null)} title="Verify drop-off" description={verifyTarget ? `Loan #${verifyTarget.id} · ${verifyTarget.book_title || 'Book'}` : ''} size="sm">
        <form onSubmit={confirmVerify} className="space-y-4">
          <Field label="Return condition" htmlFor="verify-condition" required>
            <select id="verify-condition" className="field-input" value={verifyForm.return_condition} onChange={(event) => setVerifyForm({ ...verifyForm, return_condition: event.target.value })}>
              <option value="good">Good</option>
              <option value="damaged">Damaged</option>
              <option value="lost">Lost</option>
            </select>
          </Field>
          <Field label="Notes" htmlFor="verify-notes">
            <textarea id="verify-notes" rows={3} className="field-input resize-y" value={verifyForm.notes} onChange={(event) => setVerifyForm({ ...verifyForm, notes: event.target.value })} placeholder="Optional condition notes" />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setVerifyTarget(null)}>Back</button>
            <button type="submit" className="btn-primary">
              <CheckCircle2 size={16} aria-hidden="true" />
              Continue
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(verifyConfirm)}
        onClose={() => setVerifyConfirm(null)}
        onConfirm={verifyDrop}
        title="Verify this drop-off?"
        message={`Loan #${verifyConfirm?.loan?.id || ''} will be returned with condition “${verifyConfirm?.form?.return_condition || 'good'}”. Any applicable fines will be calculated.`}
        confirmLabel="Verify drop"
        destructive={false}
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={cancelDrop}
        title="Cancel this drop-off?"
        message={`Loan #${cancelTarget?.id || ''} will no longer be in the dropbox, and fines will resume from their normal schedule.`}
        confirmLabel="Cancel drop"
        loading={busy}
      />
    </div>
  );
}
