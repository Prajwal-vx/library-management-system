import { useCallback, useEffect, useState } from 'react';
import { BellRing, CalendarClock, CheckCircle2, Mail, RefreshCw, Send, SkipForward, Sparkles } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import { EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const STATUSES = ['pending', 'scheduled', 'sent', 'skipped', 'renewed', 'failed'];

function reminderId(row) {
  return row?.id ?? row?.reminder_id;
}

function rowsOf(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.reminders || payload.items || payload.rows || payload.due || [];
}

function bookTitle(row) {
  return row.book_title || row.book?.title || row.loan?.book_title || `Loan #${row.loan_id ?? '—'}`;
}

function memberName(row) {
  return row.member_name || row.user_name || row.member?.name || 'Member';
}

function canRenew(row) {
  if (typeof row.can_renew === 'boolean') return row.can_renew;
  if (row.has_reservation === true || row.reserved === true) return false;
  const reservations = Number(row.reservation_count ?? row.active_reservations ?? row.reservations ?? 0) || 0;
  return reservations === 0;
}

export default function Reminders() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [rows, setRows] = useState([]);
  const [due, setDue] = useState([]);
  const [filters, setFilters] = useState({ status: '', from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dueLoading, setDueLoading] = useState(false);
  const [dueError, setDueError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const loadDue = useCallback(async () => {
    setDueLoading(true);
    setDueError('');
    try {
      setDue(rowsOf(unwrap(await api('/reminders/due'))));
    } catch (requestError) {
      setDueError(requestError.message);
      setDue([]);
    } finally {
      setDueLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(rowsOf(unwrap(await api('/reminders', { params: filters }))));
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (isStaff) loadDue();
  }, [isStaff, loadDue]);

  const updateFilter = (field, value) => setFilters((current) => ({ ...current, [field]: value }));

  const inRange = (row) => {
    const stamp = new Date(String(row.due_at || row.scheduled_at || row.remind_at || row.created_at || '').replace(' ', 'T')).getTime();
    if (filters.from && (!Number.isFinite(stamp) || stamp < new Date(`${filters.from}T00:00:00`).getTime())) return false;
    if (filters.to && (!Number.isFinite(stamp) || stamp > new Date(`${filters.to}T23:59:59`).getTime())) return false;
    return true;
  };

  const visibleRows = rows.filter((row) => {
    const status = String(row.status || 'pending').toLowerCase();
    if (filters.status && status !== filters.status.toLowerCase()) return false;
    return inRange(row);
  });

  const generate = async () => {
    setGenerating(true);
    try {
      const result = unwrap(await api('/reminders/generate', { method: 'POST', body: {} })) || {};
      const count = Number(result.generated_count ?? result.created ?? result.count ?? 0);
      notify(count ? `${count} reminder(s) generated.` : 'Reminder generation complete.', 'success');
      await Promise.all([load(), isStaff ? loadDue() : Promise.resolve()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const act = async (row, action) => {
    setBusyId(reminderId(row));
    const verbs = { send: 'sent', skip: 'skipped', renew: 'renewed' };
    try {
      const result = unwrap(await api(`/reminders/${reminderId(row)}/${action}`, { method: 'POST', body: {} })) || {};
      const returned = typeof result === 'object' ? result.reminder || result : null;
      const patch = returned && typeof returned === 'object' ? { ...returned } : { status: verbs[action] };
      setRows((current) => current.map((item) => (reminderId(item) === reminderId(row) ? { ...item, ...patch } : item)));
      setDue((current) => current.filter((item) => reminderId(item) !== reminderId(row)));
      notify(`Reminder ${verbs[action]}.`, 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const statusBadge = (row) => (
    <StatusBadge status={String(row.status || 'pending').toLowerCase()} label={titleCase(row.status || 'pending')} />
  );

  const dueColumns = [
    { key: 'book', label: 'Book', render: (row) => <p className="truncate font-bold text-ink-900">{bookTitle(row)}</p> },
    { key: 'member', label: 'Member', render: (row) => <p className="truncate text-sm font-semibold text-ink-800">{memberName(row)}</p> },
    { key: 'due', label: 'Due', render: (row) => <span className="whitespace-nowrap text-xs text-ink-700">{formatDateTime(row.due_at)}</span> },
    { key: 'status', label: 'Status', render: (row) => statusBadge(row) },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-primary min-h-9 px-3" onClick={() => act(row, 'send')} disabled={busyId === reminderId(row)}>
            {busyId === reminderId(row) ? <Spinner size={15} /> : <Send size={15} aria-hidden="true" />}
            Send
          </button>
          <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => act(row, 'skip')} disabled={busyId === reminderId(row)}>
            <SkipForward size={15} aria-hidden="true" /> Skip
          </button>
        </div>
      )
    }
  ];

  const allColumns = [
    { key: 'book', label: 'Book', render: (row) => <p className="truncate font-bold text-ink-900">{bookTitle(row)}</p> },
    ...(isStaff ? [{ key: 'member', label: 'Member', render: (row) => <p className="truncate text-sm text-ink-700">{memberName(row)}</p> }] : []),
    { key: 'due', label: 'Due date', render: (row) => <span className="whitespace-nowrap text-xs text-ink-700">{formatDateTime(row.due_at)}</span> },
    { key: 'channel', label: 'Channel', render: (row) => <span className="text-xs capitalize text-ink-600">{row.channel || row.reminder_type || '—'}</span> },
    { key: 'status', label: 'Status', render: (row) => statusBadge(row) },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {isStaff && (
            <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => act(row, 'send')} disabled={busyId === reminderId(row)} aria-label={`Send reminder for ${bookTitle(row)}`} title="Send now">
              <Send size={16} aria-hidden="true" />
            </button>
          )}
          {!isStaff && canRenew(row) && String(row.status || '').toLowerCase() !== 'renewed' && (
            <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => act(row, 'renew')} disabled={busyId === reminderId(row)}>
              {busyId === reminderId(row) ? <Spinner size={15} /> : <RefreshCw size={15} aria-hidden="true" />}
              Renew
            </button>
          )}
          <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => act(row, 'skip')} disabled={busyId === reminderId(row)} aria-label={`Skip reminder for ${bookTitle(row)}`} title="Skip reminder">
            <SkipForward size={16} aria-hidden="true" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Smart library"
        title="Due-date reminders"
        description={
          isStaff
            ? 'Generate and send due-date nudges, and work through the queue of loans nearing return.'
            : 'Keep track of books due soon, renew when you can, or skip a reminder.'
        }
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={generate} disabled={generating}>
              {generating ? <Spinner size={16} /> : <Sparkles size={16} aria-hidden="true" />}
              Generate reminders
            </button>
          )
        }
      />

      {isStaff && (
        <section className="surface-card mb-5 overflow-hidden" aria-labelledby="due-queue-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
            <div>
              <h2 id="due-queue-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                <BellRing size={18} className="text-brand-700" aria-hidden="true" />
                Due queue
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">Loans that need a reminder before their due date.</p>
            </div>
            <span className="badge bg-brand-100 text-brand-800">{due.length} in queue</span>
          </div>
          {dueError ? (
            <ErrorState message={dueError} onRetry={loadDue} />
          ) : (
            <>
              <DataTable
                columns={dueColumns}
                rows={due}
                loading={dueLoading}
                emptyTitle="Queue is clear"
                emptyDescription="No loans currently need a reminder."
                emptyIcon={CheckCircle2}
              />
              {!dueLoading && due.length > 0 && <p className="border-t border-ink-200 px-5 py-3 text-xs text-ink-500">Sending or skipping removes an item from the queue.</p>}
            </>
          )}
        </section>
      )}

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <select className="field-input sm:w-44" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)} aria-label="Filter by reminder status">
          <option value="">All statuses</option>
          {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
        </select>
        <input type="date" className="field-input sm:w-40" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} aria-label="From due date" />
        <input type="date" className="field-input sm:w-40" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} aria-label="To due date" />
        {(filters.status || filters.from || filters.to) && (
          <button type="button" className="btn-ghost self-start" onClick={() => setFilters({ status: '', from: '', to: '' })}>Clear filters</button>
        )}
      </div>

      <div className="space-y-5">
        {error ? (
          <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={load} /></div>
        ) : loading ? (
          isStaff ? (
            <div className="surface-card overflow-hidden"><DataTable columns={allColumns} rows={[]} loading /></div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2" aria-busy="true">
              {[0, 1].map((index) => <div key={index} className="surface-card h-48 animate-pulse bg-ink-50" />)}
            </div>
          )
        ) : visibleRows.length ? (
          isStaff ? (
            <section className="surface-card overflow-hidden" aria-label="All reminders">
              <DataTable columns={allColumns} rows={visibleRows} emptyTitle="No reminders" emptyDescription="Try changing the filters." emptyIcon={BellRing} />
            </section>
          ) : (
            <ol className="relative space-y-4 border-l-2 border-brand-100 pl-5" aria-label="Your upcoming reminders">
              {visibleRows.map((row) => (
                <li key={reminderId(row)} className="relative">
                  <span className="absolute -left-[27px] top-5 grid h-6 w-6 place-items-center rounded-full bg-brand-100 text-brand-700 ring-4 ring-canvas">
                    <Mail size={13} aria-hidden="true" />
                  </span>
                  <article className="surface-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-display text-lg font-bold text-ink-900">{bookTitle(row)}</h2>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-600">
                          <CalendarClock size={14} aria-hidden="true" />
                          Due {formatDateTime(row.due_at)}
                        </p>
                      </div>
                      {statusBadge(row)}
                    </div>
                    <p className="mt-3 text-sm text-ink-600">
                      {row.message || row.body || `A friendly reminder that “${bookTitle(row)}” is due soon.`}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
                      <span className="mr-auto text-xs text-ink-500">
                        {canRenew(row) ? 'No reservations — you can renew.' : 'Another member has reserved this book.'}
                      </span>
                      {canRenew(row) && String(row.status || '').toLowerCase() !== 'renewed' && (
                        <button type="button" className="btn-primary min-h-9 px-3" onClick={() => act(row, 'renew')} disabled={busyId === reminderId(row)}>
                          {busyId === reminderId(row) ? <Spinner size={15} /> : <RefreshCw size={15} aria-hidden="true" />}
                          Renew loan
                        </button>
                      )}
                      <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => act(row, 'skip')} disabled={busyId === reminderId(row)}>
                        <SkipForward size={15} aria-hidden="true" /> Skip
                      </button>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )
        ) : (
          <div className="surface-card overflow-hidden">
            <EmptyState
              icon={BellRing}
              title="No reminders to show"
              description={isStaff ? 'Generate reminders or adjust the filters.' : 'You are all caught up — no books are due soon.'}
            />
          </div>
        )}
      </div>
    </div>
  );
}
