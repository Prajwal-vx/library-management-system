import { useCallback, useEffect, useState } from 'react';
import { BarChart3, BookOpen, Camera, Flame, RefreshCw, ShieldAlert, Tag } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { EmptyState, ErrorState, PageHeader } from '../components/ui.jsx';
import { formatNumber, titleCase } from '../utils/format.js';

function rowsOf(payload, type = 'category') {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  if (type === 'category' && Array.isArray(payload.categories)) return payload.categories;
  if (type === 'book' && Array.isArray(payload.books)) return payload.books;
  return payload.rows || payload.items || payload.entries || payload.heatmap
    || [...(payload.categories || []), ...(payload.books || [])];
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function MetricBar({ label, value, max, tone = 'brand', ariaLabel }) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const tones = {
    brand: 'bg-brand-600',
    orange: 'bg-orange-500',
    violet: 'bg-violet-600',
    emerald: 'bg-emerald-600'
  };
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-ink-500">{label}</span>
        <span className="font-bold tabular-nums text-ink-700">{formatNumber(value)}</span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        aria-label={ariaLabel || label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div className={`h-full rounded-full ${tones[tone] || tones.brand}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export default function Heatmap() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [type, setType] = useState('category');
  const [filters, setFilters] = useState({ from: '', to: '', limit: 20 });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotting, setSnapshotting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = unwrap(await api('/heatmap', {
        params: { from: filters.from, to: filters.to, limit: filters.limit, type }
      }));
      const all = rowsOf(payload, type);
      const typed = all.filter((row) => String(row.type || '').toLowerCase() === type);
      setRows(typed.length ? typed : all);
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [type, filters.from, filters.to, filters.limit]);

  useEffect(() => {
    if (isStaff) load();
  }, [isStaff, load]);

  const updateFilter = (field, value) => setFilters((current) => ({ ...current, [field]: value }));

  const takeSnapshot = async () => {
    setSnapshotting(true);
    try {
      const result = unwrap(await api('/heatmap/snapshot', { method: 'POST', body: {} })) || {};
      const count = number(result.snapshot_count ?? result.count ?? result.rows ?? 0);
      notify(count ? `Saved ${count} demand row(s) to the snapshot.` : 'Demand snapshot saved.', 'success');
      setSnapshotOpen(false);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSnapshotting(false);
    }
  };

  const maxDemand = Math.max(1, ...rows.map((row) => number(row.demand_score)));
  const maxReservations = Math.max(1, ...rows.map((row) => number(row.reservations_active)));
  const maxWishlists = Math.max(1, ...rows.map((row) => number(row.wishlists)));
  const maxCopies = Math.max(1, ...rows.map((row) => number(row.suggested_extra_copies)));
  const isCategory = type === 'category';

  if (!isStaff) {
    return (
      <div>
        <PageHeader eyebrow="Operations" title="Demand heatmap" description="Demand insights are available to library staff." />
        <div className="surface-card overflow-hidden">
          <EmptyState icon={ShieldAlert} title="Staff access only" description="Ask a librarian if you need help finding popular titles." />
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Demand heatmap"
        description="See which categories and titles are in highest demand so you can buy the right extra copies."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
            <button type="button" className="btn-primary" onClick={() => setSnapshotOpen(true)}>
              <Camera size={16} aria-hidden="true" />
              Save snapshot
            </button>
          </>
        }
      />

      <div className="surface-card mb-5 flex flex-col gap-4 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Heatmap type">
          {[
            { id: 'category', label: 'Category', icon: Tag },
            { id: 'book', label: 'Book', icon: BookOpen }
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={type === item.id}
              onClick={() => setType(item.id)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                type === item.id ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
              }`}
            >
              <item.icon size={16} aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input type="date" className="field-input sm:w-40" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} aria-label="From date" />
          <input type="date" className="field-input sm:w-40" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} aria-label="To date" />
          <label htmlFor="heatmap-limit" className="sr-only">Maximum rows</label>
          <select id="heatmap-limit" className="field-input sm:w-32" value={filters.limit} onChange={(event) => updateFilter('limit', Number(event.target.value))}>
            {[10, 20, 50, 100].map((limit) => <option key={limit} value={limit}>Top {limit}</option>)}
          </select>
        </div>
      </div>

      {error ? (
        <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={load} /></div>
      ) : loading ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((index) => <div key={index} className="surface-card h-56 animate-pulse bg-ink-50" />)}
        </div>
      ) : rows.length ? (
        <section className="surface-card p-5" aria-labelledby="heatmap-results-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 pb-4">
            <div>
              <h2 id="heatmap-results-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                <Flame size={18} className="text-orange-500" aria-hidden="true" />
                {isCategory ? 'Hottest categories' : 'Hottest books'}
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">Bars are scaled against the highest value in the current view.</p>
            </div>
            <span className="badge bg-brand-100 text-brand-800">{rows.length} result(s)</span>
          </div>
          <ol className="divide-y divide-ink-100">
            {rows.map((row, index) => (
              <li key={`${row.type}-${row.id ?? index}`} className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-start">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-sm font-bold text-brand-800">{index + 1}</span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-ink-900">{row.label || titleCase(isCategory ? 'category' : 'book')}</p>
                    <p className="mt-0.5 text-xs text-ink-500">{formatNumber(row.loans_30d)} loan(s) in the last 30 days</p>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <MetricBar label="Demand score" value={number(row.demand_score)} max={maxDemand} tone="orange" ariaLabel={`Demand score for ${row.label || 'item'}`} />
                  <MetricBar label="Active reservations" value={number(row.reservations_active)} max={maxReservations} tone="brand" ariaLabel={`Active reservations for ${row.label || 'item'}`} />
                  <MetricBar label="Wishlists" value={number(row.wishlists)} max={maxWishlists} tone="violet" ariaLabel={`Wishlists for ${row.label || 'item'}`} />
                  <MetricBar label="Suggested extra copies" value={number(row.suggested_extra_copies)} max={maxCopies} tone="emerald" ariaLabel={`Suggested extra copies for ${row.label || 'item'}`} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <div className="surface-card overflow-hidden">
          <EmptyState
            icon={BarChart3}
            title="No demand data yet"
            description="Try widening the date range or switching between categories and books."
          />
        </div>
      )}

      {!loading && !error && rows.length > 0 && (
        <p className="mt-4 flex items-center gap-2 text-xs text-ink-500">
          <BarChart3 size={14} aria-hidden="true" />
          Suggested extra copies are based on loans, active reservations, and wishlist demand.
        </p>
      )}

      <ConfirmDialog
        open={snapshotOpen}
        onClose={() => setSnapshotOpen(false)}
        onConfirm={takeSnapshot}
        title="Save demand snapshot?"
        message="This records the current demand scores so you can compare them with future snapshots."
        confirmLabel="Save snapshot"
        destructive={false}
        loading={snapshotting}
      />
    </div>
  );
}
