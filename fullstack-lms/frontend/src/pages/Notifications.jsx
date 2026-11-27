import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, BookOpen, CalendarClock, CheckCircle2, CircleDollarSign, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, relativeTime } from '../utils/format.js';

const TYPE_ICONS = {
  loan: BookOpen,
  book: BookOpen,
  reservation: BookOpen,
  fine: CircleDollarSign,
  payment: CircleDollarSign,
  group: Users,
  circle: Users,
  lost: AlertTriangle,
  damaged: AlertTriangle,
  warning: AlertTriangle,
  due: CalendarClock,
  reminder: CalendarClock,
  return: CheckCircle2,
  success: CheckCircle2
};

const TONE_CLASSES = {
  warning: 'bg-red-50 text-red-600',
  money: 'bg-accent-50 text-accent-700',
  success: 'bg-emerald-50 text-emerald-700',
  default: 'bg-brand-50 text-brand-700'
};

function iconForType(type) {
  return TYPE_ICONS[String(type || '').toLowerCase()] || Bell;
}

function toneForType(type) {
  const key = String(type || '').toLowerCase();
  if (['lost', 'damaged', 'warning', 'alert'].includes(key)) return TONE_CLASSES.warning;
  if (['fine', 'payment', 'fee'].includes(key)) return TONE_CLASSES.money;
  if (['return', 'returned', 'success'].includes(key)) return TONE_CLASSES.success;
  return TONE_CLASSES.default;
}

export default function Notifications() {
  const { notify } = useToast();
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [unreadCount, setUnreadCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/notifications', { params: { page, limit: 20 } });
      setNotifications(unwrap(response));
      setPagination(response.pagination || { page, limit: 20, total: 0 });
      setUnreadCount(response.unread_count ?? response.unreadCount ?? 0);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const markRead = async (notification) => {
    setBusy(true);
    try {
      await api(`/notifications/${notification.id}/read`, { method: 'POST', body: {} });
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      const result = unwrap(await api('/notifications/read-all', { method: 'POST', body: {} }));
      const count = typeof result === 'object' && result !== null ? result.updated ?? result.count ?? 0 : 0;
      notify(count ? `${count} notification(s) marked as read.` : 'All notifications marked as read.', 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderItem = (notification) => {
    const Icon = iconForType(notification.type);
    const unread = !notification.read_at;
    return (
      <li key={notification.id} className={`flex items-start gap-3 px-5 py-4 transition-colors ${unread ? 'bg-brand-50/40' : ''}`}>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${toneForType(notification.type)}`}>
          <Icon size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold text-ink-900">{notification.title}</p>
            {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
            {!unread && <StatusBadge status="read" label="Read" />}
          </div>
          {notification.body && <p className="mt-1 text-sm leading-relaxed text-ink-600">{notification.body}</p>}
          <p className="mt-1.5 text-xs text-ink-500" title={formatDateTime(notification.created_at)}>
            {relativeTime(notification.created_at)}
            {notification.type ? ` · ${notification.type.replaceAll('_', ' ')}` : ''}
          </p>
        </div>
        {unread && (
          <button
            type="button"
            className="btn-ghost min-h-9 shrink-0 px-2"
            onClick={() => markRead(notification)}
            disabled={busy}
            aria-label={`Mark “${notification.title}” as read`}
            title="Mark as read"
          >
            <CheckCircle2 size={17} aria-hidden="true" />
            <span className="hidden sm:inline">Mark read</span>
          </button>
        )}
      </li>
    );
  };

  const unread = notifications.filter((item) => !item.read_at);
  const read = notifications.filter((item) => item.read_at);

  return (
    <div>
      <PageHeader
        eyebrow="Updates"
        title="Notifications"
        description="Keep up with loans, fines, and activity across the library."
        actions={
          <>
            {unreadCount > 0 && <span className="badge bg-brand-100 text-brand-800">{unreadCount} unread</span>}
            <button type="button" className="btn-secondary" onClick={markAllRead} disabled={busy || unreadCount === 0}>
              <CheckCircle2 size={16} aria-hidden="true" />
              Mark all read
            </button>
          </>
        }
      />

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : loading ? (
          <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : notifications.length === 0 ? (
          <EmptyState icon={Bell} title="You're all caught up" description="New notifications about your loans and account will appear here." />
        ) : (
          <>
            <section aria-labelledby="unread-notifications-heading">
              <div className="flex items-center justify-between gap-2 border-b border-ink-200 bg-ink-50/60 px-5 py-3">
                <h2 id="unread-notifications-heading" className="text-sm font-bold text-ink-900">Unread</h2>
                <span className="badge bg-brand-100 text-brand-800">{unread.length}</span>
              </div>
              {unread.length ? (
                <ul className="divide-y divide-ink-100">{unread.map(renderItem)}</ul>
              ) : (
                <p className="px-5 py-5 text-sm text-ink-500">No unread notifications on this page.</p>
              )}
            </section>

            <section aria-labelledby="read-notifications-heading" className="border-t border-ink-200">
              <div className="flex items-center justify-between gap-2 border-b border-ink-200 bg-ink-50/60 px-5 py-3">
                <h2 id="read-notifications-heading" className="text-sm font-bold text-ink-900">Earlier</h2>
                <span className="badge bg-ink-100 text-ink-700">{read.length}</span>
              </div>
              {read.length ? (
                <ul className="divide-y divide-ink-100">{read.map(renderItem)}</ul>
              ) : (
                <p className="px-5 py-5 text-sm text-ink-500">Read notifications will be kept here.</p>
              )}
            </section>

            <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
