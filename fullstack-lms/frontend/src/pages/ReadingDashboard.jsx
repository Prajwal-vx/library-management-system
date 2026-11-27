import { useCallback, useEffect, useState } from 'react';
import { BarChart3, BookOpen, CheckCircle2, Download, Heart, Layers, Star } from 'lucide-react';
import { api, getToken, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import { EmptyState, ErrorState, PageHeader, Spinner, StatCard } from '../components/ui.jsx';
import { formatDate, formatNumber, titleCase } from '../utils/format.js';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function asNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function monthLabel(month) {
  if (typeof month === 'number' && month >= 1 && month <= 12) return MONTHS[month - 1];
  const text = String(month || '');
  if (/^\d+$/.test(text)) {
    const number = Number(text);
    if (number >= 1 && number <= 12) return MONTHS[number - 1];
  }
  return text ? text.slice(0, 3) : '—';
}

function monthSort(row) {
  if (typeof row.month === 'number') return row.month;
  const text = String(row.month || '');
  const index = MONTHS.findIndex((label) => label.toLowerCase() === text.slice(0, 3).toLowerCase());
  return index >= 0 ? index + 1 : 99;
}

export default function ReadingDashboard() {
  const { notify } = useToast();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(unwrap(await api('/reading-dashboard', { params: { year } })) || {});
    } catch (requestError) {
      setError(requestError.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    load();
  }, [load]);

  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const token = getToken();
      const response = await fetch(`${API_URL}/reading-dashboard/report.pdf?year=${year}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) {
        let message = `Could not download the report (status ${response.status}).`;
        try {
          const payload = await response.json();
          message = payload?.error?.message || message;
        } catch {
          // The error body was not JSON; keep the status-based message.
        }
        throw new Error(message);
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('The report came back empty. Please try again.');
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `reading-report-${year}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      notify(`Reading report for ${year} downloaded.`, 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setDownloading(false);
    }
  };

  const summary = data?.summary || {};
  const monthly = Array.isArray(data?.monthly) ? [...data.monthly].sort((a, b) => monthSort(a) - monthSort(b)) : [];
  const genres = Array.isArray(data?.genres) ? data.genres : [];
  const books = Array.isArray(data?.books) ? data.books : [];

  const maxMonthly = Math.max(1, ...monthly.map((row) => asNumber(row.count ?? row.books_read)));
  const maxGenre = Math.max(1, ...genres.map((row) => asNumber(row.count)));

  const bookColumns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title || row.book_title || `Book #${row.book_id ?? '—'}`}</p>
          <p className="truncate text-xs text-ink-500">{row.author || row.book_author || 'Unknown author'}</p>
        </div>
      )
    },
    {
      key: 'category',
      label: 'Category',
      render: (row) => <span className="text-xs text-ink-600">{row.category || row.genre || '—'}</span>
    },
    {
      key: 'finished',
      label: 'Finished',
      render: (row) => <span className="whitespace-nowrap text-xs text-ink-600">{formatDate(row.finished_at || row.returned_at || row.date)}</span>
    },
    {
      key: 'pages',
      label: 'Pages',
      render: (row) => <span className="tabular-nums text-xs text-ink-700">{formatNumber(row.pages ?? row.page_count ?? 0)}</span>
    },
    {
      key: 'rating',
      label: 'Rating',
      render: (row) => {
        const rating = asNumber(row.rating ?? row.my_rating);
        return rating > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-ink-800">
            <Star size={14} className="fill-amber-400 text-amber-400" aria-hidden="true" />
            {rating.toFixed(1)}
          </span>
        ) : (
          <span className="text-xs text-ink-500">—</span>
        );
      }
    }
  ];

  const yearOptions = Array.from({ length: 6 }, (_, index) => currentYear - index);
  if (data?.year && !yearOptions.includes(Number(data.year))) yearOptions.unshift(Number(data.year));

  return (
    <div>
      <PageHeader
        eyebrow="Smart reading"
        title="My reading dashboard"
        description="A year in review: books finished, pages turned, favourite genres, and on-time returns."
        actions={
          <button type="button" className="btn-primary" onClick={downloadPdf} disabled={downloading}>
            {downloading ? <Spinner size={16} /> : <Download size={16} aria-hidden="true" />}
            Download PDF
          </button>
        }
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-ink-900">Reporting year</h2>
          <p className="mt-0.5 text-xs text-ink-500">Choose the year you want to review.</p>
        </div>
        <label htmlFor="reading-year" className="sr-only">Reporting year</label>
        <select id="reading-year" className="field-input sm:w-40" value={year} onChange={(event) => setYear(Number(event.target.value))}>
          {yearOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </div>

      {error ? (
        <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={load} /></div>
      ) : loading ? (
        <div className="space-y-5" aria-busy="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => <div key={index} className="surface-card h-32 animate-pulse bg-ink-50" />)}
          </div>
          <div className="surface-card h-72 animate-pulse bg-ink-50" />
        </div>
      ) : !data || typeof data !== 'object' ? (
        <div className="surface-card overflow-hidden">
          <EmptyState icon={BarChart3} title="No reading data" description="Finish a few books to see your yearly reading summary." />
        </div>
      ) : (
        <div className="space-y-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={`Reading summary for ${year}`}>
            <StatCard label="Books read" value={formatNumber(summary.books_read ?? summary.books ?? 0)} icon={BookOpen} tone="brand" hint={`Finished in ${year}`} />
            <StatCard label="Pages read" value={formatNumber(summary.pages_read ?? summary.pages ?? 0)} icon={Layers} tone="blue" hint="Across all finished books" />
            <StatCard
              label="Favourite genre"
              value={<span className="text-xl font-bold">{summary.favorite_genre || summary.favourite_genre || '—'}</span>}
              icon={Heart}
              tone="amber"
              hint={`Average rating ${asNumber(summary.avg_rating).toFixed(1)}`}
            />
            <StatCard
              label="On-time rate"
              value={`${asNumber(summary.on_time_rate).toFixed(0)}%`}
              icon={CheckCircle2}
              tone="green"
              hint="Returns before the due date"
            />
          </section>

          <section className="surface-card p-5" aria-labelledby="monthly-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="monthly-heading" className="text-base font-bold text-ink-900">Books finished by month</h2>
                <p className="mt-0.5 text-xs text-ink-500">Each bar represents the number of books completed that month.</p>
              </div>
              <span className="badge bg-brand-100 text-brand-800">{monthly.length} month(s)</span>
            </div>
            {monthly.length ? (
              <div className="mt-6 flex h-56 items-end gap-2 overflow-x-auto pb-1 sm:gap-3" role="img" aria-label={`Monthly book counts for ${year}`}>
                {monthly.map((row, index) => {
                  const count = asNumber(row.count ?? row.books_read);
                  const height = Math.max(count > 0 ? 8 : 2, Math.round((count / maxMonthly) * 100));
                  return (
                    <div key={`${row.month ?? index}`} className="flex min-w-8 flex-1 flex-col items-center gap-2">
                      <span className="text-[11px] font-bold tabular-nums text-ink-700">{count}</span>
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className="w-full rounded-t-lg bg-brand-600 transition-[height] duration-300 hover:bg-brand-700"
                          style={{ height: `${height}%` }}
                          title={`${monthLabel(row.month)}: ${count} book(s)`}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-ink-500">{monthLabel(row.month)}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-6 rounded-xl bg-ink-50 px-4 py-8 text-center text-sm text-ink-500">No books were finished in {year}.</p>
            )}
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="surface-card p-5" aria-labelledby="genres-heading">
              <h2 id="genres-heading" className="text-base font-bold text-ink-900">Genre mix</h2>
              <p className="mt-0.5 text-xs text-ink-500">Where your reading time went this year.</p>
              {genres.length ? (
                <ul className="mt-5 space-y-4">
                  {genres.map((row, index) => {
                    const count = asNumber(row.count);
                    const percent = Math.round((count / maxGenre) * 100);
                    return (
                      <li key={`${row.category ?? index}`}>
                        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                          <span className="truncate font-semibold text-ink-800">{titleCase(row.category || 'Uncategorised')}</span>
                          <span className="font-bold tabular-nums text-ink-600">{count}</span>
                        </div>
                        <div
                          className="h-2.5 w-full overflow-hidden rounded-full bg-ink-100"
                          role="progressbar"
                          aria-label={`${titleCase(row.category || 'Uncategorised')} books`}
                          aria-valuemin={0}
                          aria-valuemax={maxGenre}
                          aria-valuenow={count}
                        >
                          <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-5 rounded-xl bg-ink-50 px-4 py-8 text-center text-sm text-ink-500">No genre data for {year}.</p>
              )}
            </section>

            <section className="surface-card p-5" aria-labelledby="highlights-heading">
              <h2 id="highlights-heading" className="text-base font-bold text-ink-900">At a glance</h2>
              <p className="mt-0.5 text-xs text-ink-500">Extra highlights from your reading year.</p>
              <dl className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-ink-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Average rating</dt>
                  <dd className="mt-1.5 text-xl font-bold tabular-nums text-ink-900">{asNumber(summary.avg_rating).toFixed(1)}</dd>
                </div>
                <div className="rounded-xl bg-ink-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Books read</dt>
                  <dd className="mt-1.5 text-xl font-bold tabular-nums text-ink-900">{formatNumber(summary.books_read ?? 0)}</dd>
                </div>
                <div className="rounded-xl bg-ink-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Pages read</dt>
                  <dd className="mt-1.5 text-xl font-bold tabular-nums text-ink-900">{formatNumber(summary.pages_read ?? 0)}</dd>
                </div>
                <div className="rounded-xl bg-ink-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Late returns</dt>
                  <dd className="mt-1.5 text-xl font-bold tabular-nums text-ink-900">{formatNumber(summary.late_returns ?? summary.late ?? 0)}</dd>
                </div>
              </dl>
            </section>
          </div>

          <section className="surface-card overflow-hidden" aria-labelledby="recent-books-heading">
            <div className="border-b border-ink-200 px-5 py-4">
              <h2 id="recent-books-heading" className="text-base font-bold text-ink-900">Recent books</h2>
              <p className="mt-0.5 text-xs text-ink-500">Titles you finished in {year}.</p>
            </div>
            <DataTable
              columns={bookColumns}
              rows={books}
              emptyTitle="No books recorded yet"
              emptyDescription="Books you finish will appear here with their rating and page count."
              emptyIcon={BookOpen}
            />
          </section>
        </div>
      )}
    </div>
  );
}
