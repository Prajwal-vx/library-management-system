import { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarDays, Medal, Repeat2, Search, Timer, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import DataTable from '../components/DataTable.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate } from '../utils/format.js';

function number(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function readersOf(item) {
  return number(item?.readers ?? item?.unique_readers ?? item?.total_readers);
}

export default function Passport() {
  const [popular, setPopular] = useState([]);
  const [popularLoading, setPopularLoading] = useState(true);
  const [popularError, setPopularError] = useState('');

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [searching, setSearching] = useState(false);

  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadPopular = useCallback(async () => {
    setPopularLoading(true);
    setPopularError('');
    try {
      const list = unwrap(await api('/passport/popular', { params: { limit: 20 } })) || [];
      setPopular(list);
      setSelectedId((current) => current || String(list[0]?.id ?? list[0]?.book_id ?? ''));
    } catch (requestError) {
      setPopularError(requestError.message);
    } finally {
      setPopularLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    setDetailError('');
    try {
      setDetail(unwrap(await api(`/passport/books/${encodeURIComponent(selectedId)}`)));
    } catch (requestError) {
      setDetailError(requestError.message);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [selectedId]);

  const searchBooks = useCallback(async (searchTerm) => {
    if (searchTerm.trim().length < 2) {
      setMatches([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      setMatches(unwrap(await api('/books', { params: { q: searchTerm, limit: 20 } })) || []);
    } catch {
      setMatches([]);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    loadPopular();
  }, [loadPopular]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const timer = window.setTimeout(() => searchBooks(query), 250);
    return () => window.clearTimeout(timer);
  }, [query, searchBooks]);

  const book = detail?.book || {};
  const stats = detail?.stats || {};
  const copies = Array.isArray(detail?.copies) ? detail.copies : [];
  const readers = readersOf(stats);

  const copyColumns = [
    { key: 'barcode', label: 'Barcode', render: (row) => <span className="font-mono text-xs text-ink-800">{row.barcode || '—'}</span> },
    { key: 'readers', label: 'Readers', render: (row) => <span className="tabular-nums text-ink-700">{readersOf(row)}</span> },
    { key: 'loans', label: 'Loans', render: (row) => <span className="tabular-nums text-ink-700">{number(row.loans ?? row.total_loans)}</span> },
    { key: 'days', label: 'Total days', render: (row) => <span className="tabular-nums text-ink-700">{number(row.total_days)}</span> },
    { key: 'average_days', label: 'Avg. days', render: (row) => <span className="tabular-nums text-ink-700">{number(row.average_days).toFixed(1)}</span> },
    { key: 'last_returned', label: 'Last returned', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.last_returned ?? row.last_returned_at)}</span> }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Book passport"
        title="Reading passport"
        description="See which titles students love most, then open a book's passport to explore its reading history copy by copy."
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <section className="surface-card overflow-hidden xl:col-span-1" aria-labelledby="popular-heading">
          <div className="border-b border-ink-200 px-5 py-4">
            <h2 id="popular-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Medal size={18} className="text-brand-700" aria-hidden="true" />
              Most-read books
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Top 20 titles by recorded readers.</p>
          </div>

          <div className="border-b border-ink-200 p-4">
            <Field label="Find a different title" htmlFor="passport-search" hint="Type at least two characters to search the catalogue.">
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
                <input
                  id="passport-search"
                  type="search"
                  className="field-input pl-9"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Title or author"
                />
              </div>
            </Field>
            {query.trim().length >= 2 && (
              <div className="mt-3 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-ink-200" aria-live="polite">
                {searching ? (
                  <div className="flex justify-center py-5"><Spinner size={18} className="text-brand-700" /></div>
                ) : matches.length ? (
                  matches.map((match) => (
                    <button
                      key={match.id}
                      type="button"
                      onClick={() => { setSelectedId(String(match.id)); setQuery(''); }}
                      className={`block w-full px-3 py-2 text-left transition-colors hover:bg-brand-50 ${
                        String(match.id) === String(selectedId) ? 'bg-brand-50' : ''
                      }`}
                    >
                      <span className="block truncate text-xs font-bold text-ink-900">{match.title}</span>
                      <span className="block truncate text-[11px] text-ink-500">{match.author || 'Unknown author'}</span>
                    </button>
                  ))
                ) : (
                  <p className="px-3 py-4 text-center text-xs text-ink-500">No matching books.</p>
                )}
              </div>
            )}
          </div>

          {popularError ? (
            <ErrorState message={popularError} onRetry={loadPopular} />
          ) : popularLoading ? (
            <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
          ) : popular.length ? (
            <ol className="divide-y divide-ink-100">
              {popular.map((item, index) => {
                const id = item.id ?? item.book_id;
                const active = String(id) === String(selectedId);
                return (
                  <li key={id ?? index}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(String(id))}
                      aria-current={active ? 'true' : undefined}
                      className={`flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-brand-50/50 ${active ? 'bg-brand-50' : ''}`}
                    >
                      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${index < 3 ? 'bg-brand-700 text-white' : 'bg-ink-100 text-ink-600'}`}>
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-ink-900">{item.title || 'Untitled'}</span>
                        <span className="block truncate text-xs text-ink-500">{item.author || 'Unknown author'}</span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-brand-700">{readersOf(item)} readers</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EmptyState icon={BookOpen} title="No reading history yet" description="Titles will appear here once students start borrowing books." />
          )}
        </section>

        <section className="space-y-5 xl:col-span-2" aria-live="polite">
          {detailError ? (
            <div className="surface-card"><ErrorState message={detailError} onRetry={loadDetail} /></div>
          ) : detailLoading ? (
            <div className="surface-card flex justify-center py-16"><Spinner size={26} className="text-brand-700" /></div>
          ) : !detail ? (
            <div className="surface-card"><EmptyState icon={BookOpen} title="Choose a book" description="Pick a title above to see its reading passport." /></div>
          ) : (
            <>
              <div className="surface-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
                {book.cover_image_url ? (
                  <img src={book.cover_image_url} alt="" className="h-32 w-24 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="grid h-32 w-24 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <BookOpen size={32} aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-brand-700">Book passport</p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-ink-900">{book.title || 'Untitled'}</h2>
                  <p className="mt-1 text-sm text-ink-600">{book.author || 'Unknown author'}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {book.category_name && <span className="badge bg-sky-100 text-sky-800">{book.category_name}</span>}
                    {Number(book.available_copies) > 0 ? (
                      <StatusBadge status="available" label={`${book.available_copies} available`} />
                    ) : (
                      <StatusBadge status="issued" label="All on loan" />
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-linear-to-br from-brand-800 via-brand-700 to-brand-600 rounded-2xl p-5 text-white shadow-sm">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15">
                    <Users size={21} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-display text-xl font-bold sm:text-2xl">This book has been read by {readers} student{readers === 1 ? '' : 's'}.</p>
                    <p className="mt-1 text-sm text-brand-100">Every loan adds a stamp to this book's passport.</p>
                  </div>
                </div>
              </div>

              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Reading statistics">
                <StatCard label="Readers" value={readers} icon={Users} tone="brand" hint="Distinct students" />
                <StatCard label="Total loans" value={number(stats.total_loans)} icon={Repeat2} tone="blue" hint="All recorded issues" />
                <StatCard label="Total days" value={number(stats.total_days)} icon={CalendarDays} tone="green" hint="Time spent reading" />
                <StatCard label="Average days" value={number(stats.average_days).toFixed(1)} icon={Timer} tone="amber" hint="Per completed loan" />
              </section>

              <section className="surface-card overflow-hidden" aria-labelledby="copies-heading">
                <div className="border-b border-ink-200 px-5 py-4">
                  <h3 id="copies-heading" className="text-base font-bold text-ink-900">Copy-by-copy history</h3>
                  <p className="mt-0.5 text-xs text-ink-500">How each physical copy of this title has travelled.</p>
                </div>
                <DataTable
                  dense
                  columns={copyColumns}
                  rows={copies}
                  emptyTitle="No copy history"
                  emptyDescription="This title has no recorded copies yet."
                  emptyIcon={BookOpen}
                />
              </section>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
