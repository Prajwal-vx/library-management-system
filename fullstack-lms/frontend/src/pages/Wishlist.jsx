import { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, BookOpen, CheckCircle2, Info, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime } from '../utils/format.js';

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.alerts)) return value.alerts;
  return [];
}

function AvailabilityBadge({ book }) {
  if (book?.is_active === false) return <span className="badge bg-ink-100 text-ink-700">Paused</span>;
  const copies = Number(book?.available_copies ?? 0);
  if (copies > 0) return <span className="badge bg-emerald-100 text-emerald-800">{copies} available now</span>;
  if (book?.alerted) return <span className="badge bg-sky-100 text-sky-800">Alert sent</span>;
  return <span className="badge bg-accent-100 text-accent-700">Waiting for a copy</span>;
}

export default function Wishlist() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [alerts, setAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [alertsError, setAlertsError] = useState('');
  const [checking, setChecking] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedBook, setSelectedBook] = useState(null);
  const [manualId, setManualId] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [removeTarget, setRemoveTarget] = useState(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(toArray(unwrap(await api('/wishlist'))));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    setAlertsError('');
    try {
      setAlerts(toArray(unwrap(await api('/wishlist/alerts'))));
    } catch (requestError) {
      setAlertsError(requestError.message);
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadAlerts();
  }, [load, loadAlerts]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setSearchError('');
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    setSearchError('');
    const timer = window.setTimeout(async () => {
      try {
        const response = await api('/books', { params: { q: term, limit: 20 } });
        if (!cancelled) setResults(toArray(unwrap(response)));
      } catch (requestError) {
        if (!cancelled) {
          setResults([]);
          setSearchError(requestError.message);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const openAdd = () => {
    setAddOpen(true);
    setQuery('');
    setResults([]);
    setSelectedBook(null);
    setManualId('');
    setFormErrors({});
  };

  const save = async (event) => {
    event.preventDefault();
    const id = selectedBook?.id ?? manualId;
    const bookId = Number(id);
    if (!Number.isInteger(bookId) || bookId <= 0) {
      setFormErrors({ book_id: 'Choose a book from the search results or enter a valid book ID.' });
      return;
    }
    setSaving(true);
    setFormErrors({});
    try {
      await api('/wishlist', { method: 'POST', body: { book_id: bookId } });
      notify('Book saved to your wishlist. We will alert you when a copy is available.', 'success');
      setAddOpen(false);
      await Promise.all([load(), loadAlerts()]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setFormErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removeTarget) return;
    const bookId = removeTarget.book_id ?? removeTarget.id;
    setRemoving(true);
    try {
      await api(`/wishlist/${encodeURIComponent(bookId)}`, { method: 'DELETE' });
      notify('Book removed from your wishlist.', 'success');
      setRemoveTarget(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setRemoving(false);
    }
  };

  const checkAlerts = async () => {
    setChecking(true);
    try {
      const result = unwrap(await api('/wishlist/check', { method: 'POST', body: {} }));
      const sent = Number(result?.sent ?? result?.alerts_created ?? result?.notifications_sent ?? 0);
      const checked = Number(result?.checked ?? result?.wishlist_items ?? 0);
      notify(sent ? `Availability check complete: ${sent} alert(s) sent across ${checked} item(s).` : 'Availability check complete. No new alerts were needed.', 'success');
      await Promise.all([load(), loadAlerts()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setChecking(false);
    }
  };

  const wishlistColumns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title || `Book #${row.book_id}`}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Author not listed'}{row.isbn ? ` · ${row.isbn}` : ''}</p>
        </div>
      )
    },
    { key: 'availability', label: 'Availability', render: (row) => <AvailabilityBadge book={row} /> },
    { key: 'added', label: 'Saved', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <button
          type="button"
          className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
          onClick={() => setRemoveTarget(row)}
          aria-label={`Remove ${row.title || `book ${row.book_id}`} from wishlist`}
        >
          <Trash2 size={16} aria-hidden="true" />
          Remove
        </button>
      )
    }
  ];

  const alertColumns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink-900">{row.title || `Book #${row.book_id}`}</p>
          {row.member_name && <p className="truncate text-xs text-ink-500">{row.member_name}{row.membership_no ? ` · ${row.membership_no}` : ''}</p>}
        </div>
      )
    },
    { key: 'channel', label: 'Channel', render: (row) => <span className="capitalize text-ink-700">{row.channel || 'email'}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={['sent', 'delivered'].includes(row.status) ? 'paid' : row.status === 'failed' ? 'unpaid' : 'pending'} label={row.status || 'queued'} />
    },
    { key: 'sent', label: 'Sent', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.sent_at)}</span> },
    { key: 'read', label: 'Read', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.read_at)}</span> }
  ];

  return (
    <div>
      <PageHeader
        eyebrow={isStaff ? 'Member services' : 'My library'}
        title={isStaff ? 'Wishlists & availability alerts' : 'My wishlist'}
        description={
          isStaff
            ? 'Review saved books, monitor alert activity, and run an availability check for waiting members.'
            : 'Save books you want to read. We will let you know as soon as a copy becomes available.'
        }
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={openAdd}>
              <Plus size={16} aria-hidden="true" />
              Add a book
            </button>
            {isStaff && (
              <button type="button" className="btn-primary" onClick={checkAlerts} disabled={checking}>
                {checking ? <Spinner size={16} /> : <BellRing size={16} aria-hidden="true" />}
                Check alerts
              </button>
            )}
          </>
        }
      />

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
        <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-bold">How “notify me” works</p>
          <p className="mt-0.5 text-brand-800">
            {isStaff
              ? 'Alerts are queued when a saved title has an available copy. Use Check alerts to send any pending notifications.'
              : 'We watch your saved titles and send an alert when a copy is returned and ready to borrow. Remove a book at any time to stop alerts.'}
          </p>
        </div>
      </div>

      <section className="surface-card overflow-hidden" aria-labelledby="wishlist-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="wishlist-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <BookOpen size={18} className="text-brand-700" aria-hidden="true" />
              {isStaff ? 'Saved books' : 'Books you are waiting for'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              {isStaff ? 'Wishlist entries visible to your account.' : 'Availability updates automatically as books are issued and returned.'}
            </p>
          </div>
          <span className="badge bg-ink-100 text-ink-700">{items.length} saved</span>
        </div>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <DataTable
            columns={wishlistColumns}
            rows={items}
            loading={loading}
            emptyTitle="Your wishlist is empty"
            emptyDescription="Search the catalogue and save a book to get availability alerts."
            emptyIcon={Bell}
            emptyAction={<button type="button" className="btn-primary" onClick={openAdd}><Plus size={16} aria-hidden="true" />Add a book</button>}
          />
        )}
      </section>

      <section className="surface-card mt-5 overflow-hidden" aria-labelledby="alerts-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="alerts-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <BellRing size={18} className="text-brand-700" aria-hidden="true" />
              {isStaff ? 'Alert activity' : 'Your alert history'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">{isStaff ? 'All availability notifications recorded by the library.' : 'Availability notifications sent for your saved books.'}</p>
          </div>
          <button type="button" className="btn-ghost min-h-9" onClick={loadAlerts} aria-label="Reload alert history">
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {alertsError ? (
          <ErrorState
            message={isStaff ? `Alert activity is not available for this account: ${alertsError}` : alertsError}
            onRetry={loadAlerts}
          />
        ) : (
          <DataTable
            columns={alertColumns}
            rows={alerts}
            loading={alertsLoading}
            emptyTitle="No alerts yet"
            emptyDescription={isStaff ? 'No availability alerts have been recorded.' : 'We will record an alert here when one of your books becomes available.'}
            emptyIcon={Bell}
          />
        )}
      </section>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add a book to your wishlist" description="Search by title or author, then pick the book you want to be notified about." size="md">
        <form onSubmit={save} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <Field label="Search the catalogue" htmlFor="wishlist-book-search" hint="Type at least two characters. We will show up to 20 matches.">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                id="wishlist-book-search"
                type="search"
                className="field-input pl-9"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="e.g. The Library Book"
              />
            </div>
          </Field>

          <div className="max-h-64 overflow-y-auto rounded-xl border border-ink-200" aria-live="polite">
            {searching ? (
              <div className="flex justify-center py-8"><Spinner size={22} className="text-brand-700" /></div>
            ) : searchError ? (
              <p role="alert" className="px-4 py-3 text-sm text-red-700">{searchError}</p>
            ) : query.trim().length < 2 ? (
              <p className="px-4 py-3 text-sm text-ink-500">Start typing to see matching books.</p>
            ) : results.length === 0 ? (
              <p className="px-4 py-3 text-sm text-ink-500">No books matched that search.</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {results.map((book) => {
                  const selected = selectedBook?.id === book.id;
                  return (
                    <li key={book.id ?? book.book_id}>
                      <button
                        type="button"
                        onClick={() => { setSelectedBook(book); setManualId(''); setFormErrors({}); }}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${selected ? 'bg-brand-50' : 'hover:bg-ink-50'}`}
                        aria-pressed={selected}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-ink-900">{book.title || `Book #${book.id}`}</span>
                          <span className="block truncate text-xs text-ink-500">{book.author || 'Author not listed'} · ID {book.id}</span>
                        </span>
                        {selected && <CheckCircle2 size={18} className="shrink-0 text-brand-700" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Field label="Or enter a book ID" htmlFor="wishlist-book-id" error={formErrors.book_id} hint="You can add a title directly if you know its catalogue ID.">
            <input
              id="wishlist-book-id"
              type="number"
              min="1"
              step="1"
              className="field-input"
              value={manualId}
              onChange={(event) => { setManualId(event.target.value); setSelectedBook(null); }}
              placeholder="e.g. 42"
            />
          </Field>
          {selectedBook && (
            <p className="rounded-xl bg-brand-50 px-3.5 py-2.5 text-xs text-brand-800">
              Selected: <span className="font-bold">{selectedBook.title || `Book #${selectedBook.id}`}</span> (ID {selectedBook.id})
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Save to wishlist
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={remove}
        title="Remove this book?"
        message={`“${removeTarget?.title || 'This book'}” will be removed from your wishlist and you will no longer receive availability alerts for it.`}
        confirmLabel="Remove book"
        loading={removing}
      />
    </div>
  );
}
