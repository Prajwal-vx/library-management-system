import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Clock, Compass, Flame, Library, Medal, RefreshCw, Trophy } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import { EmptyState, ErrorState, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const BADGE_ICONS = {
  flame: Flame,
  trophy: Trophy,
  medal: Medal,
  compass: Compass,
  clock: Clock,
  book: BookOpen,
  book_open: BookOpen,
  'book-open': BookOpen,
  library: Library
};

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
}

const PROGRESS_DEFAULTS = { active_weeks: 1, streak_weeks: 4, on_time_returns: 5, genres: 3, books_read: 100 };
const PROGRESS_FIELDS = { active_weeks: 'total_active_weeks', streak_weeks: 'longest_weeks' };

// Older deployments may not return a progress array; derive bars from badge criteria instead.
function deriveProgress(streak, badges) {
  return badges
    .filter((badge) => !badge.earned && PROGRESS_DEFAULTS[badge.criteria?.type])
    .map((badge) => {
      const type = badge.criteria.type;
      const target = Number(badge.criteria.value ?? badge.criteria.threshold ?? PROGRESS_DEFAULTS[type]);
      return {
        key: badge.badge_key,
        label: badge.label || titleCase(badge.badge_key || 'Badge'),
        current: Number(streak[PROGRESS_FIELDS[type]] ?? 0),
        target: target > 0 ? target : PROGRESS_DEFAULTS[type],
        earned: false
      };
    });
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// The catalogue and leaderboard may be exposed at the router root or under /streaks.
// Try both so either backend mounting works without changing shared files.
async function fetchFirst(paths, options) {
  let lastError = null;
  for (const path of paths) {
    try {
      return await api(path, options);
    } catch (requestError) {
      lastError = requestError;
      if (requestError.status !== 404) throw requestError;
    }
  }
  throw lastError || new Error('This endpoint is not available.');
}

function BadgeIcon({ icon, size = 20 }) {
  const key = String(icon || '').toLowerCase();
  const Icon = BADGE_ICONS[key] || (key.includes('book') ? BookOpen : Medal);
  return <Icon size={size} aria-hidden="true" />;
}

function ProgressBar({ value, label }) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="flex min-w-48 items-center gap-3">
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
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-ink-500">{Math.round(percent)}%</span>
    </div>
  );
}

export default function Streaks() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  const [catalog, setCatalog] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  const [month, setMonth] = useState(currentMonth);
  const [leaders, setLeaders] = useState([]);
  const [leaderLoading, setLeaderLoading] = useState(true);
  const [leaderError, setLeaderError] = useState('');

  const [recalculateOpen, setRecalculateOpen] = useState(false);
  const [recalculating, setRecalculating] = useState(false);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError('');
    try {
      const response = await fetchFirst(['/streaks', '/streaks/me']);
      const data = unwrap(response);
      setOverview(data && !Array.isArray(data) ? data : {});
    } catch (requestError) {
      setOverviewError(requestError.message);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError('');
    try {
      setCatalog(toArray(unwrap(await fetchFirst(['/badges', '/streaks/badges']))));
    } catch (requestError) {
      setCatalogError(requestError.message);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setLeaderLoading(true);
    setLeaderError('');
    try {
      setLeaders(toArray(unwrap(await fetchFirst(['/leaderboard', '/streaks/leaderboard'], { params: { month } }))));
    } catch (requestError) {
      setLeaderError(requestError.message);
    } finally {
      setLeaderLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadOverview();
    loadCatalog();
  }, [loadOverview, loadCatalog]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const streak = overview?.streak || {};
  const earnedBadges = toArray(overview?.badges);
  const apiProgress = toArray(overview?.progress);
  const progress = apiProgress.length
    ? apiProgress
    : deriveProgress(streak, catalog.length ? catalog : earnedBadges);

  const badgeCards = useMemo(() => {
    const source = catalog.length ? catalog : earnedBadges;
    return source.map((item) => {
      const match = earnedBadges.find(
        (earned) =>
          earned.badge_key === item.badge_key ||
          (item.id != null && earned.id === item.id) ||
          earned.label === item.label
      );
      const awardedAt = item.awarded_at ?? match?.awarded_at ?? null;
      return { ...item, earned: Boolean(item.earned ?? awardedAt ?? match), awarded_at: awardedAt };
    });
  }, [catalog, earnedBadges]);

  const recalculate = async () => {
    setRecalculating(true);
    try {
      await api('/streaks/recalculate', { method: 'POST', body: {} });
      notify('Reading streaks and badges were recalculated.', 'success');
      setRecalculateOpen(false);
      await Promise.all([loadOverview(), loadCatalog(), loadLeaderboard()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setRecalculating(false);
    }
  };

  const leaderColumns = [
    {
      key: 'rank',
      label: 'Rank',
      render: (row, index) => {
        const rank = Number(row.rank ?? index + 1);
        const Icon = rank === 1 ? Trophy : rank <= 3 ? Medal : null;
        return (
          <span className={`inline-flex items-center gap-1.5 font-bold tabular-nums ${rank <= 3 ? 'text-brand-700' : 'text-ink-600'}`}>
            {Icon && <Icon size={15} aria-hidden="true" />}#{rank}
          </span>
        );
      }
    },
    {
      key: 'member',
      label: 'Member',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.name || row.member_name || 'Member'}</p>
          <p className="truncate text-xs text-ink-500">{row.membership_no || `#${row.member_id ?? row.id ?? '—'}`}</p>
        </div>
      )
    },
    { key: 'current', label: 'Current streak', render: (row) => <span className="font-bold tabular-nums text-brand-700">{Number(row.current_weeks ?? 0)} wk</span> },
    { key: 'longest', label: 'Longest', render: (row) => <span className="tabular-nums text-ink-700">{Number(row.longest_weeks ?? 0)} wk</span> },
    { key: 'badges', label: 'Badges', render: (row) => <span className="tabular-nums text-ink-700">{Number(row.badges_count ?? toArray(row.badges).length ?? 0)}</span> }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Reading streaks"
        title={isStaff ? 'Reading streaks & badges' : 'Your reading streak'}
        description="Keep borrowing and returning books each week to build a streak, earn badges, and climb the monthly board."
        actions={
          isStaff ? (
            <button type="button" className="btn-secondary" onClick={() => setRecalculateOpen(true)}>
              <RefreshCw size={16} aria-hidden="true" />
              Recalculate streaks
            </button>
          ) : null
        }
      />

      {overviewError ? (
        <div className="surface-card"><ErrorState message={overviewError} onRetry={loadOverview} /></div>
      ) : overviewLoading ? (
        <div className="surface-card flex justify-center py-16"><Spinner size={26} className="text-brand-700" /></div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Streak summary">
          <div className="surface-card flex items-center gap-4 bg-gradient-to-br from-brand-700 to-brand-900 p-5 text-white sm:col-span-2 xl:col-span-1">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/15">
              <Flame size={28} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Current streak</p>
              <p className="font-display text-4xl font-bold leading-tight tabular-nums">{Number(streak.current_weeks ?? 0)}</p>
              <p className="text-xs text-white/80">consecutive active week(s)</p>
            </div>
          </div>
          <StatCard label="Longest streak" value={`${Number(streak.longest_weeks ?? 0)} wk`} icon={Trophy} tone="amber" hint="Your personal best" />
          <StatCard label="Active weeks" value={Number(streak.total_active_weeks ?? 0)} icon={BookOpen} tone="blue" hint="Weeks with library activity" />
          <StatCard label="Last active" value={<span className="text-base font-bold">{formatDate(streak.last_active_week)}</span>} icon={Clock} tone="green" hint="Most recent participating week" />
        </section>
      )}

      <section className="surface-card mt-5 p-5" aria-labelledby="streak-progress-heading">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="streak-progress-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Compass size={18} className="text-brand-700" aria-hidden="true" />
              Next badge progress
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Each milestone brings you closer to your next badge.</p>
          </div>
          <span className="badge bg-brand-100 text-brand-800">{progress.filter((item) => item.earned).length}/{progress.length} earned</span>
        </div>
        {overviewLoading ? (
          <div className="flex justify-center py-8"><Spinner size={22} className="text-brand-700" /></div>
        ) : progress.length === 0 ? (
          <EmptyState icon={Compass} title="No milestones yet" description="Borrow a book and return it on time to start making progress toward a badge." />
        ) : (
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {progress.map((item, index) => {
              const current = Number(item.current ?? 0);
              const target = Number(item.target ?? 0);
              const percent = item.earned ? 100 : target > 0 ? (current / target) * 100 : 0;
              return (
                <li key={item.key ?? item.label ?? index} className="rounded-xl border border-ink-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-ink-900">{item.label || titleCase(item.key || 'Milestone')}</p>
                    <StatusBadge status={item.earned ? 'paid' : 'pending'} label={item.earned ? 'Earned' : 'In progress'} />
                  </div>
                  <div className="mt-3">
                    <ProgressBar value={percent} label={`Progress for ${item.label || item.key || 'milestone'}`} />
                  </div>
                  <p className="mt-2 text-xs text-ink-500">{current} of {target || '—'} completed</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="surface-card mt-5 overflow-hidden" aria-labelledby="badges-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="badges-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Library size={18} className="text-brand-700" aria-hidden="true" />
              Badge catalogue
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Earned badges are highlighted; the rest show what is still locked.</p>
          </div>
          <span className="badge bg-ink-100 text-ink-700">{badgeCards.filter((item) => item.earned).length}/{badgeCards.length} earned</span>
        </div>
        {catalogError ? (
          <ErrorState message={catalogError} onRetry={loadCatalog} />
        ) : catalogLoading ? (
          <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {badgeCards.length === 0 ? (
              <div className="sm:col-span-2 xl:col-span-3">
                <EmptyState icon={Medal} title="No badges available yet" description="Badges will appear here once the library configures its badge catalogue." />
              </div>
            ) : (
              badgeCards.map((badge, index) => (
                <article
                  key={badge.id ?? badge.badge_key ?? badge.label ?? index}
                  className={`flex gap-4 rounded-xl border p-4 ${badge.earned ? 'border-brand-200 bg-brand-50/60' : 'border-ink-200 bg-white'}`}
                >
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${badge.earned ? 'bg-brand-100 text-brand-700' : 'bg-ink-100 text-ink-400'}`}>
                    <BadgeIcon icon={badge.icon ?? badge.badge_key} size={21} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-ink-900">{badge.label || titleCase(badge.badge_key || 'Badge')}</h3>
                      <StatusBadge status={badge.earned ? 'paid' : 'pending'} label={badge.earned ? 'Earned' : 'Locked'} />
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-600">{badge.description || 'Keep reading to unlock this badge.'}</p>
                    <p className="mt-2 text-xs text-ink-500">{badge.awarded_at ? `Awarded ${formatDate(badge.awarded_at)}` : 'Not awarded yet'}</p>
                  </div>
                </article>
              ))
            )}
          </div>
        )}
      </section>

      <section className="surface-card mt-5 overflow-hidden" aria-labelledby="leaderboard-heading">
        <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="leaderboard-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Trophy size={18} className="text-brand-700" aria-hidden="true" />
              Monthly leaderboard
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Top readers for the selected month, ranked by current streak.</p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="leaderboard-month" className="text-xs font-semibold text-ink-600">Month</label>
            <input
              id="leaderboard-month"
              type="month"
              className="field-input w-44"
              value={month}
              onChange={(event) => setMonth(event.target.value || currentMonth())}
            />
          </div>
        </div>
        {leaderError ? (
          <ErrorState message={leaderError} onRetry={loadLeaderboard} />
        ) : (
          <>
            <DataTable
              columns={leaderColumns}
              rows={leaders}
              loading={leaderLoading}
              emptyTitle="No rankings for this month"
              emptyDescription="Try another month or check back after members have logged some reading activity."
              emptyIcon={Trophy}
            />
            {!leaderLoading && (
              <p className="border-t border-ink-200 px-5 py-3 text-xs text-ink-500">
                Showing {leaders.length} ranked member(s) for {month}.
              </p>
            )}
          </>
        )}
      </section>

      <ConfirmDialog
        open={recalculateOpen}
        onClose={() => setRecalculateOpen(false)}
        onConfirm={recalculate}
        title="Recalculate reading streaks?"
        message="All member streaks, badge awards, and leaderboard positions will be rebuilt from the latest library activity."
        confirmLabel="Recalculate"
        destructive={false}
        loading={recalculating}
      />
    </div>
  );
}
