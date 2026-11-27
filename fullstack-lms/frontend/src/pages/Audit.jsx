import { useCallback, useEffect, useState } from 'react';
import { Download, History, Search } from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, PageHeader, SearchField, Spinner } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

function actionTone(action) {
  const key = String(action || '').toLowerCase();
  if (key.includes('delete') || key.includes('archiv') || key.includes('remov')) return 'bg-red-100 text-red-700';
  if (key.includes('creat') || key.includes('issue') || key.includes('fulfil')) return 'bg-emerald-100 text-emerald-700';
  if (key.includes('login') || key.includes('logout')) return 'bg-brand-100 text-brand-800';
  if (key.includes('enroll') || key.includes('rsvp')) return 'bg-violet-100 text-violet-800';
  if (key.includes('update') || key.includes('decid') || key.includes('return')) return 'bg-sky-100 text-sky-700';
  return 'bg-ink-100 text-ink-700';
}

function formatDetails(value) {
  if (value === null || value === undefined || value === '') return 'No details recorded for this action.';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function Audit() {
  const { notify } = useToast();
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', action: '', entity_type: '', from: '', to: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detailRow, setDetailRow] = useState(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/audit', {
        params: {
          q: debouncedQuery,
          action: filters.action,
          entity_type: filters.entity_type,
          from: filters.from,
          to: filters.to,
          page,
          limit: 20
        }
      });
      setRows(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.action, filters.entity_type, filters.from, filters.to, page]);

  useEffect(() => {
    load();
  }, [load]);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilters({ q: '', action: '', entity_type: '', from: '', to: '' });
    setPage(1);
  };

  const exportCsv = async () => {
    setDownloading(true);
    try {
      await downloadCsv('/audit/export.csv', filters, 'audit-log.csv');
      notify('Audit log exported.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setDownloading(false);
    }
  };

  const columns = [
    {
      key: 'created_at',
      label: 'When',
      render: (row) => <span className="whitespace-nowrap text-xs text-ink-600">{formatDateTime(row.created_at)}</span>
    },
    {
      key: 'actor',
      label: 'Actor',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink-800">{row.actor_name || 'System'}</p>
          {row.actor_role && <p className="text-xs capitalize text-ink-500">{row.actor_role}</p>}
        </div>
      )
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <span className={`badge ${actionTone(row.action)}`}>
          {titleCase(String(row.action || '').toLowerCase())}
        </span>
      )
    },
    {
      key: 'entity',
      label: 'Entity',
      render: (row) => (
        <div className="min-w-0">
          <p className="text-sm text-ink-700">{titleCase(row.entity_type) || '—'}</p>
          {row.entity_id !== null && row.entity_id !== undefined && (
            <p className="font-mono text-xs text-ink-500">#{row.entity_id}</p>
          )}
        </div>
      )
    },
    {
      key: 'details',
      label: 'Details',
      render: (row) => (
        <button
          type="button"
          className="btn-ghost min-h-9 px-2 text-brand-700 hover:bg-brand-50"
          onClick={() => setDetailRow(row)}
          aria-label={`View details for ${titleCase(row.action)} on ${titleCase(row.entity_type)}`}
        >
          <Search size={16} aria-hidden="true" />
          View
        </button>
      )
    },
    {
      key: 'ip',
      label: 'IP address',
      render: (row) => <span className="font-mono text-xs text-ink-600">{row.ip || '—'}</span>
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Audit log"
        description="Review a chronological record of actions taken across the library."
        actions={
          <button type="button" className="btn-primary" onClick={exportCsv} disabled={downloading}>
            {downloading ? <Spinner size={16} /> : <Download size={16} aria-hidden="true" />}
            Export CSV
          </button>
        }
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchField
          value={filters.q}
          onChange={(value) => updateFilter('q', value)}
          placeholder="Search actor, action, or entity"
          className="sm:max-w-xs"
        />
        <input
          type="text"
          value={filters.action}
          onChange={(event) => updateFilter('action', event.target.value)}
          className="field-input sm:w-40"
          placeholder="Action (e.g. update)"
          maxLength={120}
          aria-label="Filter by action"
        />
        <input
          type="text"
          value={filters.entity_type}
          onChange={(event) => updateFilter('entity_type', event.target.value)}
          className="field-input sm:w-44"
          placeholder="Entity type"
          maxLength={80}
          aria-label="Filter by entity type"
        />
        <input
          type="date"
          value={filters.from}
          onChange={(event) => updateFilter('from', event.target.value)}
          className="field-input sm:w-40"
          aria-label="From date"
        />
        <input
          type="date"
          value={filters.to}
          onChange={(event) => updateFilter('to', event.target.value)}
          className="field-input sm:w-40"
          aria-label="To date"
        />
        {Object.values(filters).some(Boolean) && (
          <button type="button" className="btn-ghost self-start" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              emptyTitle="No audit entries"
              emptyDescription="Try a different filter or check back once there is activity."
              emptyIcon={History}
            />
            {!loading && (
              <Pagination
                page={pagination.page || page}
                limit={pagination.limit || 20}
                total={pagination.total || 0}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <Modal
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title="Audit entry details"
        description={detailRow ? `${titleCase(detailRow.action)} · ${titleCase(detailRow.entity_type)} #${detailRow.entity_id ?? '—'}` : undefined}
        size="md"
      >
        {detailRow && (
          <div className="space-y-4">
            <dl className="grid gap-3 rounded-xl bg-ink-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Actor</dt>
                <dd className="mt-0.5 font-semibold text-ink-800">{detailRow.actor_name || 'System'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">When</dt>
                <dd className="mt-0.5 font-semibold text-ink-800">{formatDateTime(detailRow.created_at)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">IP address</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink-800">{detailRow.ip || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Entity</dt>
                <dd className="mt-0.5 font-semibold text-ink-800">
                  {titleCase(detailRow.entity_type)} {detailRow.entity_id !== null && detailRow.entity_id !== undefined ? `#${detailRow.entity_id}` : ''}
                </dd>
              </div>
            </dl>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink-800">Details</p>
              <pre className="scrollbar-thin max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-ink-200 bg-white p-4 text-xs leading-relaxed text-ink-700">
                {formatDetails(detailRow.details)}
              </pre>
            </div>
            <div className="flex justify-end border-t border-ink-200 pt-4">
              <button type="button" className="btn-secondary" onClick={() => setDetailRow(null)}>Close</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
