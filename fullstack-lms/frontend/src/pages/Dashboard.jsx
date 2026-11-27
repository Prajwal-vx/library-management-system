import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CircleDollarSign,
  ClipboardList,
  Library,
  Package,
  Repeat2,
  Search,
  Star,
  TriangleAlert,
  Users
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import DataTable from '../components/DataTable.jsx';
import { ErrorState, PageHeader, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDateTime, relativeTime, titleCase } from '../utils/format.js';

function QuickAction({ to, icon: Icon, title, text }) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 rounded-xl border border-ink-200 bg-white p-3.5 transition-colors hover:border-brand-300 hover:bg-brand-50/50"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-ink-900">{title}</span>
        <span className="block truncate text-xs text-ink-500">{text}</span>
      </span>
      <ArrowUpRight size={16} className="text-ink-400 transition-colors group-hover:text-brand-700" aria-hidden="true" />
    </Link>
  );
}

export default function Dashboard() {
  const { user, isStaff } = useAuth();
  const [data, setData] = useState(null);
  const [popular, setPopular] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashboardResponse, popularResponse] = await Promise.allSettled([
        api('/dashboard'),
        api('/reviews/popular', { params: { limit: 4 } })
      ]);
      if (dashboardResponse.status === 'rejected') throw dashboardResponse.reason;
      setData(unwrap(dashboardResponse.value));
      if (popularResponse.status === 'fulfilled') {
        const rows = unwrap(popularResponse.value);
        setPopular(Array.isArray(rows) ? rows : (rows?.books || rows?.rows || []));
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const totals = data?.totals || {};
  const staffActions = [
    { to: '/books', icon: Package, title: 'Manage catalogue', text: 'Add or edit titles and copies' },
    { to: '/loans', icon: Repeat2, title: 'Issue a book', text: 'Start a new loan' },
    { to: '/reservations', icon: CalendarClock, title: 'Reservations', text: 'Review the waiting queue' },
    { to: '/reports', icon: ClipboardList, title: 'Reports', text: 'Export fines and activity' }
  ];
  const memberActions = [
    { to: '/books', icon: Search, title: 'Find a book', text: 'Search the catalogue' },
    { to: '/my-loans', icon: Repeat2, title: 'My loans', text: 'Renew or review borrowing' },
    { to: '/reservations', icon: CalendarClock, title: 'Reservations', text: 'Track your placed holds' },
    { to: '/fines', icon: CircleDollarSign, title: 'My fines', text: 'Check outstanding balance' }
  ];

  if (loading) {
    return (
      <div>
        <PageHeader eyebrow="Overview" title={`Good day, ${user.name.split(' ')[0]}`} description="Loading your library snapshot…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="surface-card h-32 animate-pulse bg-white" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader eyebrow="Overview" title="Dashboard" />
        <div className="surface-card">
          <ErrorState message={error} onRetry={load} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title={`Good day, ${user.name.split(' ')[0]}`}
        description={
          isStaff
            ? 'Here is what is happening across the library today.'
            : 'Here is a quick view of your borrowing and reservations.'
        }
      />

      {isStaff ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Book titles" value={totals.bookTitles ?? 0} icon={Library} tone="brand" hint="Active catalogue titles" />
            <StatCard label="Available copies" value={totals.availableCopies ?? 0} icon={BookOpen} tone="green" hint={`of ${totals.totalCopies ?? 0} total copies`} />
            <StatCard label="Issued books" value={totals.issuedBooks ?? 0} icon={Repeat2} tone="blue" hint="Currently on loan" />
            <StatCard label="Overdue" value={totals.overdueBooks ?? 0} icon={TriangleAlert} tone="red" hint="Need follow-up" />
          </section>

          <section className="grid gap-5 xl:grid-cols-3">
            <div className="surface-card xl:col-span-2">
              <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-ink-900">Collection at a glance</h2>
                  <p className="mt-0.5 text-xs text-ink-500">Copies currently available to borrow</p>
                </div>
                <span className="badge bg-brand-100 text-brand-800">{totals.activeMembers ?? 0} active members</span>
              </div>
              <div className="p-5">
                <div className="flex items-end justify-between gap-4">
                  <p className="text-3xl font-bold tabular-nums text-ink-900">{totals.availableCopies ?? 0}</p>
                  <p className="text-sm text-ink-500">/ {totals.totalCopies ?? 0} copies</p>
                </div>
                <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-ink-100">
                  <div
                    className="h-full rounded-full bg-brand-600 transition-[width]"
                    style={{ width: `${totals.totalCopies ? Math.min(100, (totals.availableCopies / totals.totalCopies) * 100) : 0}%` }}
                  />
                </div>
                <p className="mt-3 text-xs text-ink-500">
                  {totals.issuedBooks ?? 0} copies are on loan and {Math.max(0, (totals.totalCopies ?? 0) - (totals.availableCopies ?? 0) - (totals.issuedBooks ?? 0))} are held or unavailable.
                </p>
              </div>
            </div>

            <div className="surface-card">
              <div className="border-b border-ink-200 px-5 py-4">
                <h2 className="text-base font-bold text-ink-900">Quick actions</h2>
                <p className="mt-0.5 text-xs text-ink-500">Jump into common tasks</p>
              </div>
              <div className="space-y-2 p-3.5">
                {staffActions.map((action) => (
                  <QuickAction key={action.to} {...action} />
                ))}
              </div>
            </div>
          </section>

          <section className="surface-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-ink-900">Recent activity</h2>
                <p className="mt-0.5 text-xs text-ink-500">Latest recorded library events</p>
              </div>
              <ClipboardList size={18} className="text-ink-400" aria-hidden="true" />
            </div>
            <DataTable
              dense
              rows={data.recentActivity || []}
              columns={[
                { key: 'action', label: 'Action', render: (row) => <span className="font-semibold text-ink-800">{titleCase(row.action)}</span> },
                { key: 'entity_type', label: 'Type', render: (row) => <StatusBadge status={row.entity_type || 'record'} /> },
                { key: 'entity_id', label: 'Record', render: (row) => <span className="tabular-nums text-ink-600">#{row.entity_id || '—'}</span> },
                { key: 'created_at', label: 'When', render: (row) => <span className="text-ink-600">{relativeTime(row.created_at)}</span> }
              ]}
              emptyTitle="No activity yet"
              emptyDescription="Actions such as issuing books and paying fines will appear here."
            />
          </section>
        </>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Borrowed books" value={totals.borrowedBooks ?? 0} icon={BookOpen} tone="brand" />
            <StatCard label="Overdue" value={totals.overdueBooks ?? 0} icon={TriangleAlert} tone="red" />
            <StatCard label="Unpaid fines" value={formatCurrency(totals.unpaidFines ?? 0)} icon={CircleDollarSign} tone="amber" hint={`${totals.unpaidFineCount ?? 0} outstanding`} />
            <StatCard label="Reservations" value={totals.activeReservations ?? 0} icon={CalendarClock} tone="blue" />
          </section>

          <section className="grid gap-5 xl:grid-cols-3">
            <div className="surface-card xl:col-span-2">
              <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-ink-900">Recent borrowing</h2>
                  <p className="mt-0.5 text-xs text-ink-500">Your latest loans</p>
                </div>
                <Link to="/my-loans" className="text-xs font-bold text-brand-700 hover:text-brand-900">
                  View all
                </Link>
              </div>
              <DataTable
                dense
                rows={data.recentLoans || []}
                columns={[
                  { key: 'title', label: 'Book', render: (row) => <span className="font-semibold text-ink-900">{row.title}</span> },
                  { key: 'issued_at', label: 'Issued', render: (row) => <span className="text-ink-600">{formatDateTime(row.issued_at)}</span> },
                  { key: 'due_at', label: 'Due', render: (row) => <span className="text-ink-600">{formatDateTime(row.due_at)}</span> },
                  { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> }
                ]}
                emptyTitle="No loans yet"
                emptyDescription="Borrowed books will appear here."
                emptyIcon={Repeat2}
              />
            </div>

            <div className="surface-card">
              <div className="border-b border-ink-200 px-5 py-4">
                <h2 className="text-base font-bold text-ink-900">Quick actions</h2>
                <p className="mt-0.5 text-xs text-ink-500">Make the most of your library</p>
              </div>
              <div className="space-y-2 p-3.5">
                {memberActions.map((action) => (
                  <QuickAction key={action.to} {...action} />
                ))}
              </div>
            </div>
          </section>
        </>
      )}

      {popular.length > 0 && (
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-ink-900">Most loved by readers</h2>
              <p className="mt-0.5 text-xs text-ink-500">Highest rated books in the community</p>
            </div>
            <Link to="/reviews" className="flex items-center gap-1 text-xs font-bold text-brand-700 hover:text-brand-900">
              See reviews <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
            {popular.map((book) => (
              <Link
                key={book.book_id || book.id}
                to={`/passport?book=${book.book_id || book.id}`}
                className="rounded-xl border border-ink-200 p-3.5 transition-colors hover:border-brand-300 hover:bg-brand-50/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-bold text-ink-900">{book.title || 'Untitled book'}</p>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-accent-700">
                    <Star size={14} className="fill-current" aria-hidden="true" />
                    {Number(book.avg_rating || 0).toFixed(1)}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-ink-500">{book.author || 'Unknown author'}</p>
                <p className="mt-2 text-[11px] text-ink-400">{book.review_count || 0} reader reviews</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="surface-card flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-100 text-accent-700">
            <Users size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink-900">Need help with the library?</p>
            <p className="text-xs text-ink-500">Ask the circulation desk for assistance with borrowing, reservations, or fines.</p>
          </div>
        </div>
        <Link to="/books" className="btn-secondary shrink-0">
          Browse catalogue
        </Link>
      </div>
    </div>
  );
}
