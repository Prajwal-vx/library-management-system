import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Award, BookOpen, History, RefreshCw, ShieldCheck, SlidersHorizontal, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  SearchField,
  Spinner,
  StatCard,
  StatusBadge
} from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_ADJUSTMENT = { sign: '+', points: '', reason: '' };

function clampPercent(value) {
  const numeric = Number(value) || 0;
  return Math.max(0, Math.min(100, numeric));
}

function tierProgress(record) {
  if (!record) return 0;
  const provided = record.progress ?? record.progress_percentage;
  if (provided !== undefined && provided !== null && provided !== '') {
    const number = Number(provided);
    return clampPercent(number > 0 && number <= 1 ? number * 100 : number);
  }
  const points = Number(record.points ?? 0);
  const remaining = Number(record.points_to_next ?? 0);
  if (remaining <= 0) return 100;
  return clampPercent((points / Math.max(1, points + remaining)) * 100);
}

function ProgressBar({ value, label }) {
  const percent = clampPercent(value);
  return (
    <div className="flex min-w-36 items-center gap-2">
      <div
        className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-500">{Math.round(percent)}%</span>
    </div>
  );
}

function eventLabel(event) {
  return event?.description || event?.label || event?.reason || titleCase(event?.event_type || event?.type || event?.action || 'event');
}

export default function Trust() {
  const { isStaff, isAdmin } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('mine');

  const [mine, setMine] = useState(null);
  const [mineLoading, setMineLoading] = useState(true);
  const [mineError, setMineError] = useState('');

  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');

  const [adjustMember, setAdjustMember] = useState(null);
  const [adjustment, setAdjustment] = useState(EMPTY_ADJUSTMENT);
  const [adjustmentErrors, setAdjustmentErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [recalculateOpen, setRecalculateOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError('');
    try {
      setMine(unwrap(await api('/trust/me')));
    } catch (requestError) {
      setMineError(requestError.message);
    } finally {
      setMineLoading(false);
    }
  }, []);

  const loadMembers = useCallback(async () => {
    setMembersLoading(true);
    setMembersError('');
    try {
      const response = await api('/trust/members', { params: { q: debouncedQuery, page, limit: 20 } });
      setMembers(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setMembersError(requestError.message);
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [debouncedQuery, page]);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!isStaff || tab !== 'members') return;
    loadMembers();
  }, [isStaff, tab, loadMembers]);

  const openAdjustment = (member) => {
    setAdjustMember(member);
    setAdjustment(EMPTY_ADJUSTMENT);
    setAdjustmentErrors({});
  };

  const saveAdjustment = async (event) => {
    event.preventDefault();
    const points = Number(adjustment.points);
    const errors = {};
    if (!Number.isInteger(points) || points <= 0) errors.points = 'Enter a whole number greater than zero.';
    if (!adjustment.reason.trim()) errors.reason = 'Give a short reason for the change.';
    setAdjustmentErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      const pointsDelta = adjustment.sign === '-' ? -points : points;
      await api(`/trust/members/${adjustMember.id}/adjust`, {
        method: 'POST',
        body: { points_delta: pointsDelta, reason: adjustment.reason.trim() }
      });
      notify(`Trust adjusted by ${pointsDelta > 0 ? '+' : ''}${pointsDelta} points.`, 'success');
      setAdjustMember(null);
      await Promise.all([loadMembers(), loadMine()]);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setAdjustmentErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const recalculate = async () => {
    setBusy(true);
    try {
      await api('/trust/recalculate', { method: 'POST' });
      notify('Trust scores recalculated for all members.', 'success');
      setRecalculateOpen(false);
      await Promise.all([loadMembers(), loadMine()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const eventColumns = [
    { key: 'event', label: 'Event', render: (row) => <span className="font-semibold text-ink-800">{eventLabel(row)}</span> },
    {
      key: 'points',
      label: 'Points',
      render: (row) => {
        const points = Number(row.points ?? row.points_delta ?? 0);
        return (
          <span className={`font-bold tabular-nums ${points < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            {points > 0 ? '+' : ''}{points}
          </span>
        );
      }
    },
    { key: 'created_at', label: 'When', render: (row) => <span className="text-xs text-ink-600">{formatDateTime(row.created_at)}</span> }
  ];

  const memberColumns = [
    {
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.name || row.member_name || 'Member'}</p>
          <p className="truncate text-xs text-ink-500">{row.membership_no || row.student_id || `#${row.id}`}</p>
        </div>
      )
    },
    { key: 'tier', label: 'Tier', render: (row) => <StatusBadge status={String(row.tier || 'member').toLowerCase()} label={titleCase(row.tier || 'member')} /> },
    { key: 'points', label: 'Points', render: (row) => <span className="font-bold tabular-nums text-ink-900">{Number(row.points ?? 0)}</span> },
    { key: 'progress', label: 'To next tier', render: (row) => <ProgressBar value={tierProgress(row)} label={`Tier progress for ${row.name || row.member_name || 'member'}`} /> },
    { key: 'limit', label: 'Borrow limit', render: (row) => <span className="tabular-nums text-ink-700">{Number(row.limit ?? row.borrow_limit ?? 0)}</span> },
    { key: 'remaining', label: 'Points needed', render: (row) => <span className="tabular-nums text-ink-600">{Number(row.points_to_next ?? 0)}</span> },
    {
      key: 'events',
      label: 'Events',
      render: (row) => <span className="tabular-nums text-ink-600">{Array.isArray(row.recent_events) ? row.recent_events.length : Number(row.recent_event_count ?? 0)}</span>
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openAdjustment(row)}>
          <SlidersHorizontal size={15} aria-hidden="true" />
          Adjust
        </button>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Trust & rewards"
        title="Library trust"
        description="Earn points through consistent borrowing. Higher tiers unlock a bigger borrow limit."
        actions={
          isStaff ? (
            <div className="flex items-center gap-2 rounded-xl bg-white p-1 shadow-sm" role="tablist" aria-label="Trust views">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'mine'}
                className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${tab === 'mine' ? 'bg-brand-700 text-white' : 'text-ink-600 hover:bg-ink-100'}`}
                onClick={() => setTab('mine')}
              >
                My trust
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'members'}
                className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${tab === 'members' ? 'bg-brand-700 text-white' : 'text-ink-600 hover:bg-ink-100'}`}
                onClick={() => setTab('members')}
              >
                Members
              </button>
            </div>
          ) : null
        }
      />

      {tab === 'mine' || !isStaff ? (
        <div className="space-y-5">
          {mineError ? (
            <div className="surface-card"><ErrorState message={mineError} onRetry={loadMine} /></div>
          ) : mineLoading ? (
            <div className="surface-card flex justify-center py-16"><Spinner size={26} className="text-brand-700" /></div>
          ) : !mine ? (
            <div className="surface-card"><EmptyState icon={Award} title="No trust record yet" description="Your trust profile will appear after your first library activity." /></div>
          ) : (
            <>
              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Your trust summary">
                <StatCard label="Points" value={Number(mine.points ?? 0)} icon={Award} tone="brand" hint="Earned from library activity" />
                <StatCard label="Current tier" value={<span className="text-xl font-bold">{titleCase(mine.tier || 'member')}</span>} icon={ShieldCheck} tone="green" hint={mine.next_tier ? `Next: ${titleCase(mine.next_tier)}` : 'Highest tier reached'} />
                <StatCard label="Borrow limit" value={Number(mine.limit ?? 0)} icon={BookOpen} tone="blue" hint="Books you can borrow at once" />
                <StatCard label="To next tier" value={Number(mine.points_to_next ?? 0)} icon={ArrowUpRight} tone="amber" hint="Points still needed" />
              </section>

              <section className="surface-card p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-bold text-ink-900">Your progress</h2>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {Number(mine.points_to_next ?? 0) > 0
                        ? `${mine.points_to_next} more point(s) until ${titleCase(mine.next_tier || 'the next tier')}.`
                        : 'You have reached the highest trust tier.'}
                    </p>
                  </div>
                  <span className="badge bg-brand-100 text-brand-800">{titleCase(mine.tier || 'member')}</span>
                </div>
                <div className="mt-4">
                  <ProgressBar value={tierProgress(mine)} label="Your progress to the next trust tier" />
                </div>
              </section>

              <section className="surface-card overflow-hidden" aria-labelledby="trust-events-heading">
                <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
                  <div>
                    <h2 id="trust-events-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                      <History size={18} className="text-brand-700" aria-hidden="true" />
                      Recent trust events
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-500">Returns, fines, and staff adjustments that changed your points.</p>
                  </div>
                </div>
                <DataTable
                  dense
                  columns={eventColumns}
                  rows={Array.isArray(mine.recent_events) ? mine.recent_events : []}
                  emptyTitle="No trust events yet"
                  emptyDescription="On-time returns and other activity will be recorded here."
                  emptyIcon={History}
                />
              </section>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Search members by name or membership no." className="sm:max-w-sm" />
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
              <span className="flex items-center gap-1.5"><Users size={15} aria-hidden="true" /> {pagination.total || 0} member(s)</span>
              {isAdmin && (
                <button type="button" className="btn-secondary min-h-9" onClick={() => setRecalculateOpen(true)}>
                  <RefreshCw size={15} aria-hidden="true" />
                  Recalculate trust
                </button>
              )}
            </div>
          </div>

          <section className="surface-card overflow-hidden" aria-label="Member trust levels">
            {membersError ? (
              <ErrorState message={membersError} onRetry={loadMembers} />
            ) : (
              <>
                <DataTable
                  columns={memberColumns}
                  rows={members}
                  loading={membersLoading}
                  emptyTitle="No members found"
                  emptyDescription="Try a different search term."
                  emptyIcon={Users}
                />
                {!membersLoading && (
                  <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
                )}
              </>
            )}
          </section>
        </div>
      )}

      <Modal
        open={Boolean(adjustMember)}
        onClose={() => setAdjustMember(null)}
        title={`Adjust trust · ${adjustMember?.name || adjustMember?.member_name || ''}`}
        description="Award or deduct points and record why the change was made."
        size="sm"
      >
        <form onSubmit={saveAdjustment} noValidate className="space-y-4">
          {adjustmentErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{adjustmentErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Action" htmlFor="trust-sign">
              <select id="trust-sign" className="field-input" value={adjustment.sign} onChange={(event) => setAdjustment({ ...adjustment, sign: event.target.value })}>
                <option value="+">Award points</option>
                <option value="-">Deduct points</option>
              </select>
            </Field>
            <Field label="Points" htmlFor="trust-points" error={adjustmentErrors.points} required>
              <input
                id="trust-points"
                type="number"
                min="1"
                step="1"
                className="field-input"
                value={adjustment.points}
                onChange={(event) => setAdjustment({ ...adjustment, points: event.target.value })}
                placeholder="10"
              />
            </Field>
          </div>
          <Field label="Reason" htmlFor="trust-reason" error={adjustmentErrors.reason} hint="Visible in the member's trust history." required>
            <textarea
              id="trust-reason"
              rows={3}
              className="field-input resize-y"
              value={adjustment.reason}
              onChange={(event) => setAdjustment({ ...adjustment, reason: event.target.value })}
              placeholder="e.g. Helped another student find a book"
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setAdjustMember(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Save adjustment
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={recalculateOpen}
        onClose={() => setRecalculateOpen(false)}
        onConfirm={recalculate}
        title="Recalculate trust?"
        message="Tier and borrow limits will be rebuilt from each member's loan and fine history. Manual adjustments are reviewed as part of the calculation."
        confirmLabel="Recalculate"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
