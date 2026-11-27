import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ClipboardList, Cloud, CloudOff, Plus, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import { ErrorState, Field, PageHeader, Spinner, StatCard } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const QUEUE_KEY = 'shelfwise.offline.queue';
const CATALOGUE_KEY = 'shelfwise.offline.catalogue';

function readStoredArray(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function newClientId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function Offline() {
  const { notify } = useToast();
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [queue, setQueue] = useState(() => readStoredArray(QUEUE_KEY));
  const [catalogueCount, setCatalogueCount] = useState(() => readStoredArray(CATALOGUE_KEY).length);
  const [syncStatus, setSyncStatus] = useState(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [caching, setCaching] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const persistQueue = (next) => {
    setQueue(next);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  };

  const loadStatus = useCallback(async () => {
    try {
      setSyncStatus(unwrap(await api('/sync/status')) || null);
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      loadStatus();
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadStatus]);

  const cacheCatalogue = async () => {
    setCaching(true);
    setError('');
    try {
      const books = unwrap(await api('/books', { params: { limit: 100 } })) || [];
      const minimal = books.map((book) => ({
        id: book.id,
        title: book.title,
        author: book.author,
        isbn: book.isbn,
        available_copies: book.available_copies
      }));
      localStorage.setItem(CATALOGUE_KEY, JSON.stringify(minimal));
      setCatalogueCount(minimal.length);
      notify(`${minimal.length} book(s) cached for offline browsing.`, 'success');
    } catch (requestError) {
      setError(requestError.message);
      notify(requestError.message, 'error');
    } finally {
      setCaching(false);
    }
  };

  const queueAction = (event) => {
    event.preventDefault();
    const action = {
      client_id: newClientId(),
      method: 'GET',
      path: `/books?q=${encodeURIComponent(query.trim())}`,
      body: null,
      occurred_at: new Date().toISOString()
    };
    persistQueue([...queue, action]);
    setQuery('');
    notify('Demo action added to the offline queue.', 'success');
  };

  const syncNow = async () => {
    if (!queue.length) {
      notify('There are no queued actions to sync.', 'info');
      return;
    }
    setSyncing(true);
    setError('');
    const replayed = [];
    const remaining = [];

    for (const action of queue) {
      try {
        const body = action.body ? (typeof action.body === 'string' ? JSON.parse(action.body) : action.body) : undefined;
        await api(action.path, { method: action.method || 'GET', body });
        replayed.push({
          client_id: action.client_id,
          method: action.method || 'GET',
          path: action.path,
          occurred_at: action.occurred_at
        });
      } catch {
        remaining.push(action);
      }
    }

    try {
      if (replayed.length) {
        await api('/sync/events', { method: 'POST', body: { events: replayed } });
      }
      persistQueue(remaining);
      await loadStatus();
      if (remaining.length) {
        notify(`${replayed.length} action(s) synced. ${remaining.length} failed and remain queued.`, 'warning');
      } else {
        notify(`${replayed.length} queued action(s) synced.`, 'success');
      }
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const clearData = () => {
    localStorage.removeItem(CATALOGUE_KEY);
    localStorage.removeItem(QUEUE_KEY);
    setCatalogueCount(0);
    setQueue([]);
    notify('Cached catalogue and queued actions cleared.', 'success');
  };

  const columns = [
    {
      key: 'method',
      label: 'Method',
      render: (row) => <span className="badge bg-brand-100 text-brand-800">{row.method || 'GET'}</span>
    },
    { key: 'path', label: 'Path', render: (row) => <span className="break-all font-mono text-xs text-ink-700">{row.path}</span> },
    {
      key: 'occurred_at',
      label: 'Queued at',
      render: (row) => <span className="whitespace-nowrap text-xs text-ink-600">{formatDateTime(row.occurred_at)}</span>
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="Offline & sync"
        description="Cache the catalogue for offline browsing and replay actions queued while disconnected."
      />

      <section className="surface-card mb-5 p-5" aria-labelledby="offline-explainer-heading">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
            {online ? <Cloud size={22} aria-hidden="true" /> : <CloudOff size={22} aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <h2 id="offline-explainer-heading" className="font-display text-lg font-bold text-ink-900">
              How offline mode works
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
              The app shell and a snapshot of the catalogue can be stored in your browser. While you are offline, actions are
              written to a local queue with a unique client ID. Once the connection returns, the queue is replayed to the server
              and each replayed action is logged for auditing. Nothing leaves this device until you sync.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="flex items-center gap-2 text-xs font-bold text-ink-800"><BookOpen size={15} aria-hidden="true" /> Cached catalogue</p>
                <p className="mt-1 text-xs text-ink-600">Browse recently cached titles without a connection.</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="flex items-center gap-2 text-xs font-bold text-ink-800"><ClipboardList size={15} aria-hidden="true" /> Local queue</p>
                <p className="mt-1 text-xs text-ink-600">Actions are kept in local storage until they are replayed.</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="flex items-center gap-2 text-xs font-bold text-ink-800"><RefreshCw size={15} aria-hidden="true" /> Verified sync</p>
                <p className="mt-1 text-xs text-ink-600">The server records each replayed action with its client ID.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Connection"
          value={online ? 'Online' : 'Offline'}
          hint={online ? 'Live requests are available' : 'Changes will be queued locally'}
          icon={online ? Wifi : WifiOff}
          tone={online ? 'green' : 'red'}
        />
        <StatCard label="Cached books" value={catalogueCount} hint="Titles stored on this device" icon={BookOpen} tone="brand" />
        <StatCard label="Queued actions" value={queue.length} hint="Waiting to be synced" icon={ClipboardList} tone="amber" />
        <StatCard label="Server received" value={syncStatus?.received ?? 0} hint="Replayed actions logged by the server" icon={RefreshCw} tone="blue" />
      </div>

      {error && (
        <div className="surface-card mb-5 overflow-hidden">
          <ErrorState message={error} onRetry={loadStatus} />
        </div>
      )}

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <section className="surface-card p-5" aria-labelledby="cache-heading">
          <h2 id="cache-heading" className="font-display text-lg font-bold text-ink-900">Catalogue snapshot</h2>
          <p className="mt-1 text-sm text-ink-600">Store up to 100 books so search and browsing still work without a network.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={cacheCatalogue} disabled={caching}>
              {caching ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden="true" />}
              Cache catalogue
            </button>
            <button type="button" className="btn-secondary" onClick={clearData}>
              <Trash2 size={16} aria-hidden="true" />
              Clear cached data
            </button>
          </div>
          <p className="mt-3 text-xs text-ink-500">
            Last sync check: {syncStatus?.serverTime ? formatDateTime(syncStatus.serverTime) : 'not available'}
          </p>
        </section>

        <section className="surface-card p-5" aria-labelledby="sync-heading">
          <h2 id="sync-heading" className="font-display text-lg font-bold text-ink-900">Sync queue</h2>
          <p className="mt-1 text-sm text-ink-600">Replay queued actions and log them on the server in one batch.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" onClick={syncNow} disabled={syncing || !queue.length}>
              {syncing ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden="true" />}
              Sync now
            </button>
            <span className="badge bg-ink-100 text-ink-700">{queue.length} pending</span>
          </div>
          <form onSubmit={queueAction} className="mt-4 rounded-xl border border-dashed border-brand-300 bg-brand-50/50 p-4">
            <p className="mb-2 text-sm font-bold text-brand-900">Add offline action</p>
            <Field label="Demo search query" htmlFor="offline-query" hint="Queues a demo GET /books request without contacting the server.">
              <input
                id="offline-query"
                className="field-input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="e.g. astronomy"
              />
            </Field>
            <button type="submit" className="btn-secondary mt-3">
              <Plus size={16} aria-hidden="true" />
              Add to queue
            </button>
          </form>
        </section>
      </div>

      <section className="surface-card overflow-hidden" aria-labelledby="queue-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="queue-heading" className="text-base font-bold text-ink-900">Queued actions</h2>
            <p className="mt-0.5 text-xs text-ink-500">Stored under {QUEUE_KEY} in local storage.</p>
          </div>
          <span className="badge bg-ink-100 text-ink-700">{titleCase(online ? 'online' : 'offline')}</span>
        </div>
        <DataTable
          columns={columns}
          rows={queue}
          rowKey={(row) => row.client_id}
          emptyTitle="Queue is empty"
          emptyDescription="Add a demo action above to see how offline changes are replayed."
          emptyIcon={ClipboardList}
        />
      </section>
    </div>
  );
}
