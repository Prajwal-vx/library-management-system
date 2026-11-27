import { useCallback, useEffect, useState } from 'react';
import { CircleDollarSign, HandCoins, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDate } from '../utils/format.js';

export default function Fines() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [fines, setFines] = useState([]);
  const [totals, setTotals] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '', from: '', to: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [payTarget, setPayTarget] = useState(null);
  const [payForm, setPayForm] = useState({ payment_reference: '', notes: '' });
  const [waiveTarget, setWaiveTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        q: debouncedQuery,
        status: filters.status,
        from: filters.from,
        to: filters.to,
        page,
        limit: 20
      };
      if (isStaff) {
        const response = await api('/fines', { params });
        setFines(unwrap(response));
        setPagination(response.pagination || { page, limit: 20, total: 0 });
        setTotals(null);
      } else {
        const response = await api('/fines/mine', { params });
        setFines(unwrap(response));
        setTotals(response.totals || null);
        setPagination({ page: 1, limit: unwrap(response).length || 20, total: unwrap(response).length });
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [isStaff, debouncedQuery, filters.status, filters.from, filters.to, page]);

  useEffect(() => {
    load();
  }, [load]);

  const pay = async (event) => {
    event.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    try {
      await api(`/fines/${payTarget.id}/pay`, { method: 'POST', body: payForm });
      notify('Fine marked as paid.', 'success');
      setPayTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const waive = async () => {
    if (!waiveTarget) return;
    setBusy(true);
    try {
      await api(`/fines/${waiveTarget.id}/waive`, { method: 'POST', body: { notes: 'Waived by staff' } });
      notify('Fine waived.', 'success');
      setWaiveTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const accrue = async () => {
    setBusy(true);
    try {
      const result = unwrap(await api('/fines/accrue', { method: 'POST', body: {} }));
      notify(`Fines recalculated for ${result?.processed ?? 0} overdue loan(s).`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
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
      key: 'book',
      label: 'Book / reason',
      render: (row) => <div><p className="font-bold text-ink-900">{row.book_title || 'Manual fine'}</p><p className="text-xs capitalize text-ink-500">{row.reason}{row.days_late ? ` · ${row.days_late} day(s) late` : ''}</p></div>
    },
    { key: 'amount', label: 'Amount', render: (row) => <span className="font-bold tabular-nums text-ink-900">{formatCurrency(row.amount)}</span> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    { key: 'issued_at', label: 'Issued', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.issued_at)}</span> },
    { key: 'paid_at', label: 'Paid', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.paid_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) =>
        isStaff && row.status === 'unpaid' ? (
          <div className="flex justify-end gap-1">
            <button type="button" className="btn-ghost min-h-9 px-2 text-emerald-700 hover:bg-emerald-50" onClick={() => { setPayTarget(row); setPayForm({ payment_reference: '', notes: '' }); }} aria-label={`Mark fine ${row.id} as paid`} title="Mark paid">
              <HandCoins size={17} aria-hidden="true" />
            </button>
            <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => setWaiveTarget(row)} aria-label={`Waive fine ${row.id}`} title="Waive">
              <ShieldCheck size={17} aria-hidden="true" />
            </button>
          </div>
        ) : null
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Fees"
        title={isStaff ? 'Fines' : 'My fines'}
        description={isStaff ? 'Track late, damage, and loss fines and record payments.' : 'Review your outstanding fines and payment history.'}
        actions={isStaff && <button type="button" className="btn-secondary" onClick={accrue} disabled={busy}><RefreshCw size={16} aria-hidden="true" />Recalculate fines</button>}
      />

      {!isStaff && totals && (
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          <div className="surface-card border-l-4 border-l-danger p-4">
            <p className="text-xs font-semibold uppercase text-ink-500">Outstanding</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-red-700">{formatCurrency(totals.total)}</p>
          </div>
          <div className="surface-card border-l-4 border-l-brand-500 p-4">
            <p className="text-xs font-semibold uppercase text-ink-500">Unpaid fines</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink-900">{totals.count}</p>
          </div>
          <div className="surface-card border-l-4 border-l-accent-500 p-4">
            <p className="text-xs font-semibold uppercase text-ink-500">Tip</p>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-700">Return books on time to avoid daily late fees.</p>
          </div>
        </div>
      )}

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => { setFilters({ ...filters, q: value }); setPage(1); }} placeholder="Search member, book, or reference" className="sm:max-w-xs" />
        <select value={filters.status} onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(1); }} className="field-input sm:w-40" aria-label="Filter by fine status">
          <option value="">All statuses</option>
          <option value="unpaid">Unpaid</option>
          <option value="paid">Paid</option>
          <option value="waived">Waived</option>
        </select>
        <input type="date" value={filters.from} onChange={(event) => { setFilters({ ...filters, from: event.target.value }); setPage(1); }} className="field-input sm:w-40" aria-label="From date" />
        <input type="date" value={filters.to} onChange={(event) => { setFilters({ ...filters, to: event.target.value }); setPage(1); }} className="field-input sm:w-40" aria-label="To date" />
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={fines}
              loading={loading}
              emptyTitle="No fines found"
              emptyDescription="Fines from overdue or damaged books will appear here."
              emptyIcon={CircleDollarSign}
            />
            {!loading && isStaff && (
              <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
            )}
          </>
        )}
      </div>

      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title="Record fine payment" description={payTarget ? `${payTarget.member_name} · ${formatCurrency(payTarget.amount)}` : ''} size="sm">
        <form onSubmit={pay} className="space-y-4">
          <Field label="Payment reference" htmlFor="payment-reference" hint="Receipt number or transaction reference.">
            <input id="payment-reference" className="field-input" value={payForm.payment_reference} onChange={(event) => setPayForm({ ...payForm, payment_reference: event.target.value })} />
          </Field>
          <Field label="Notes" htmlFor="payment-notes">
            <textarea id="payment-notes" rows={3} className="field-input resize-y" value={payForm.notes} onChange={(event) => setPayForm({ ...payForm, notes: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setPayTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Mark as paid
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(waiveTarget)}
        onClose={() => setWaiveTarget(null)}
        onConfirm={waive}
        title="Waive this fine?"
        message={`The ${formatCurrency(waiveTarget?.amount)} fine for ${waiveTarget?.member_name || 'this member'} will be marked as waived.`}
        confirmLabel="Waive fine"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
