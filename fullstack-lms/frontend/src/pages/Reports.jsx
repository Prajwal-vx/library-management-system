import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileBarChart } from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import { ErrorState, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDate, formatDateTime } from '../utils/format.js';

const TABS = [
  { id: 'overdue', label: 'Overdue books', description: 'Active loans past their due date.' },
  { id: 'most-borrowed', label: 'Most borrowed', description: 'The most popular titles in a period.' },
  { id: 'fines', label: 'Fine collection', description: 'All fines with payment status and totals.' }
];

export default function Reports() {
  const { notify } = useToast();
  const [tab, setTab] = useState('overdue');
  const [filters, setFilters] = useState({ from: '', to: '', status: '', limit: 20 });
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'overdue') {
        setRows(unwrap(await api('/reports/overdue')));
        setSummary(null);
      } else if (tab === 'most-borrowed') {
        setRows(unwrap(await api('/reports/most-borrowed', { params: { from: filters.from, to: filters.to, limit: filters.limit } })));
        setSummary(null);
      } else {
        const response = await api('/reports/fines', { params: { from: filters.from, to: filters.to, status: filters.status } });
        setRows(unwrap(response));
        setSummary(response.summary || null);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [tab, filters.from, filters.to, filters.status, filters.limit]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = async () => {
    setDownloading(true);
    try {
      await downloadCsv('/reports/fines.csv', { from: filters.from, to: filters.to, status: filters.status }, 'fine-collection.csv');
      notify('CSV downloaded.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setDownloading(false);
    }
  };

  const columns = {
    overdue: [
      { key: 'loan_id', label: 'Loan', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.loan_id}</span> },
      { key: 'title', label: 'Book', render: (row) => <div><p className="font-bold text-ink-900">{row.title}</p><p className="text-xs text-ink-500">{row.author} · {row.isbn}</p></div> },
      { key: 'member_name', label: 'Member', render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name}</p><p className="text-xs text-ink-500">{row.membership_no}</p></div> },
      { key: 'due_at', label: 'Due', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.due_at)}</span> },
      { key: 'days', label: 'Days overdue', render: (row) => <span className="font-bold tabular-nums text-red-700">{row.days_overdue}</span> },
      { key: 'barcode', label: 'Copy', render: (row) => <span className="font-mono text-xs text-ink-600">{row.barcode}</span> }
    ],
    'most-borrowed': [
      {
        key: 'title',
        label: 'Book',
        render: (row) => <div><p className="font-bold text-ink-900">{row.title}</p><p className="text-xs text-ink-500">{row.author} · {row.isbn}</p></div>
      },
      { key: 'category', label: 'Category', render: (row) => <span className="text-ink-700">{row.category || 'Uncategorised'}</span> },
      { key: 'loan_count', label: 'Loans', render: (row) => <span className="font-bold tabular-nums text-ink-900">{row.loan_count}</span> },
      { key: 'unique_members', label: 'Members', render: (row) => <span className="tabular-nums text-ink-700">{row.unique_members}</span> }
    ],
    fines: [
      { key: 'id', label: 'Fine', render: (row) => <span className="font-mono text-xs text-ink-600">#{row.id}</span> },
      { key: 'member_name', label: 'Member', render: (row) => <div><p className="font-semibold text-ink-800">{row.member_name}</p><p className="text-xs text-ink-500">{row.membership_no}</p></div> },
      { key: 'book_title', label: 'Book', render: (row) => <span className="text-ink-700">{row.book_title || '—'}</span> },
      { key: 'reason', label: 'Reason', render: (row) => <span className="capitalize text-ink-700">{row.reason}</span> },
      { key: 'amount', label: 'Amount', render: (row) => <span className="font-bold tabular-nums text-ink-900">{formatCurrency(row.amount)}</span> },
      { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
      { key: 'issued_at', label: 'Issued', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.issued_at)}</span> },
      { key: 'paid_at', label: 'Paid', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.paid_at)}</span> }
    ]
  };

  const activeTab = TABS.find((item) => item.id === tab);

  return (
    <div>
      <PageHeader
        eyebrow="Insights"
        title="Reports"
        description="Review circulation health and export fine records for your accounts team."
        actions={
          tab === 'fines' ? (
            <button type="button" className="btn-primary" onClick={exportCsv} disabled={downloading}>
              {downloading ? <Spinner size={16} /> : <Download size={16} aria-hidden="true" />}
              Export CSV
            </button>
          ) : null
        }
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Report types">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === item.id ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab !== 'overdue' && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} className="field-input sm:w-40" aria-label="From date" />
          <input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} className="field-input sm:w-40" aria-label="To date" />
          {tab === 'fines' && (
            <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })} className="field-input sm:w-40" aria-label="Filter by fine status">
              <option value="">All statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
              <option value="waived">Waived</option>
            </select>
          )}
          {tab === 'most-borrowed' && (
            <select value={filters.limit} onChange={(event) => setFilters({ ...filters, limit: Number(event.target.value) })} className="field-input sm:w-40" aria-label="Number of titles">
              <option value={10}>Top 10</option>
              <option value={20}>Top 20</option>
              <option value={50}>Top 50</option>
            </select>
          )}
          {(filters.from || filters.to || filters.status) && (
            <button type="button" className="btn-ghost self-start" onClick={() => setFilters({ ...filters, from: '', to: '', status: '' })}>Clear dates</button>
          )}
        </div>
      )}

      {tab === 'fines' && summary && (
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          <StatCard label="Unpaid" value={formatCurrency(summary.unpaid?.total)} icon={FileBarChart} tone="red" hint={`${summary.unpaid?.count || 0} fine(s)`} />
          <StatCard label="Collected" value={formatCurrency(summary.paid?.total)} icon={BarChart3} tone="green" hint={`${summary.paid?.count || 0} payment(s)`} />
          <StatCard label="Waived" value={formatCurrency(summary.waived?.total)} icon={FileBarChart} tone="slate" hint={`${summary.waived?.count || 0} fine(s)`} />
        </div>
      )}

      <div className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-ink-900">{activeTab.label}</h2>
            <p className="mt-0.5 text-xs text-ink-500">{activeTab.description}</p>
          </div>
          <span className="badge bg-ink-100 text-ink-700">{rows.length} record(s)</span>
        </div>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <DataTable
            columns={columns[tab]}
            rows={rows}
            loading={loading}
            emptyTitle="No report data"
            emptyDescription="Try a different date range or check back once there is activity."
            emptyIcon={FileBarChart}
          />
        )}
      </div>
    </div>
  );
}
