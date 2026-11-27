import { useCallback, useEffect, useState } from 'react';
import { Award, BookOpen, CalendarDays, CheckCircle2, Clock, Gift, Pencil, Plus, Trophy, Users } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { ErrorState, Field, PageHeader, Spinner } from '../components/ui.jsx';
import { formatDate, toDateInputValue } from '../utils/format.js';

const EMPTY_FORM = { title: '', description: '', goal_books: 5, duration_days: 30, start_date: '', reward: '' };

const isEnrolled = (value) => (Array.isArray(value) ? value.length > 0 : Boolean(value));

const challengeId = (row) => row?.challenge?.id ?? row?.challenge_id ?? row?.id;

export default function Challenges() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [challenges, setChallenges] = useState([]);
  const [mine, setMine] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState(null);
  const [certificate, setCertificate] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listResponse, mineResponse] = await Promise.all([
        api('/challenges'),
        api('/challenges/mine').catch(() => ({ data: [] }))
      ]);
      setChallenges(unwrap(listResponse) || []);
      setMine(unwrap(mineResponse) || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const findProgress = (id) => mine.find((row) => String(challengeId(row)) === String(id));

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (challenge) => {
    setEditing(challenge);
    setForm({
      title: challenge.title || '',
      description: challenge.description || '',
      goal_books: challenge.goal_books ?? 5,
      duration_days: challenge.duration_days ?? 30,
      start_date: toDateInputValue(challenge.start_date),
      reward: challenge.reward || ''
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const saveChallenge = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = 'Title is required.';
    if (Number(form.goal_books) < 1) nextErrors.goal_books = 'Goal must be at least one book.';
    if (Number(form.duration_days) < 1) nextErrors.duration_days = 'Duration must be at least one day.';
    if (!form.start_date) nextErrors.start_date = 'Start date is required.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      goal_books: Number(form.goal_books),
      duration_days: Number(form.duration_days),
      start_date: form.start_date || null,
      reward: form.reward.trim() || null
    };

    setSaving(true);
    try {
      if (editing) {
        await api(`/challenges/${editing.id}`, { method: 'PATCH', body: payload });
        notify('Challenge updated.', 'success');
      } else {
        await api('/challenges', { method: 'POST', body: payload });
        notify('Challenge created.', 'success');
      }
      setModalOpen(false);
      await load();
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

  const openDetail = async (challenge) => {
    setDetail({ challenge, loading: true, data: null });
    try {
      const data = unwrap(await api(`/challenges/${challenge.id}`)) || {};
      setDetail({ challenge, loading: false, data });
    } catch (requestError) {
      notify(requestError.message, 'error');
      setDetail(null);
    }
  };

  const enroll = async (challenge) => {
    setBusyId(challenge.id);
    try {
      await api(`/challenges/${challenge.id}/enroll`, { method: 'POST', body: {} });
      notify(`You are enrolled in “${challenge.title}”.`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const claimCertificate = async (challenge) => {
    setBusyId(challenge.id);
    try {
      const data = unwrap(await api(`/challenges/${challenge.id}/certificate`, { method: 'POST', body: {} })) || {};
      setCertificate({ challenge, data });
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const detailRows = detail
    ? [
        { key: 'goal', label: 'Goal', value: `${detail.data.goal_books ?? detail.challenge.goal_books ?? '—'} books` },
        { key: 'duration', label: 'Duration', value: `${detail.data.duration_days ?? detail.challenge.duration_days ?? '—'} days` },
        { key: 'start', label: 'Starts', value: formatDate(detail.data.start_date ?? detail.challenge.start_date) },
        { key: 'reward', label: 'Reward', value: detail.data.reward ?? detail.challenge.reward ?? '—' },
        { key: 'enrollments', label: 'Enrollments', value: detail.data.enrollment_count ?? detail.challenge.enrollment_count ?? 0 }
      ]
    : [];

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Reading challenges"
        description="Set a reading goal, track your progress, and earn a certificate when you finish."
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              New challenge
            </button>
          )
        }
      />

      {error ? (
        <div className="surface-card overflow-hidden">
          <ErrorState message={error} onRetry={load} />
        </div>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className="surface-card h-80 animate-pulse bg-ink-50" />
          ))}
        </div>
      ) : challenges.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {challenges.map((challenge) => {
            const progress = findProgress(challenge.id);
            const rawPercent = progress?.percent ??
              (progress && progress.goal_books ? (Number(progress.progress_books || 0) / Number(progress.goal_books)) * 100 : 0);
            const percent = Math.min(100, Math.max(0, Number(rawPercent) || 0));
            const completed = Boolean(progress?.completed_at) || percent >= 100;
            const issued = Boolean(progress?.certificate_issued_at);
            const joined = isEnrolled(challenge.my_enrollment) || Boolean(progress);
            const daysRemaining = progress?.days_remaining;

            return (
              <article key={challenge.id} className="surface-card flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <Trophy size={20} aria-hidden="true" />
                  </span>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {completed && <span className="badge bg-emerald-100 text-emerald-700">Completed</span>}
                    {issued && <span className="badge bg-violet-100 text-violet-800">Certificate</span>}
                  </div>
                </div>

                <h2 className="mt-4 font-display text-lg font-bold leading-snug text-ink-900">{challenge.title}</h2>
                <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-ink-600">
                  {challenge.description || 'No description provided.'}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-ink-50 p-3 text-xs">
                  <div>
                    <dt className="flex items-center gap-1 text-ink-500"><BookOpen size={13} aria-hidden="true" /> Goal</dt>
                    <dd className="mt-0.5 font-bold tabular-nums text-ink-800">{challenge.goal_books ?? '—'} books</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-ink-500"><Clock size={13} aria-hidden="true" /> Duration</dt>
                    <dd className="mt-0.5 font-bold tabular-nums text-ink-800">{challenge.duration_days ?? '—'} days</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-ink-500"><CalendarDays size={13} aria-hidden="true" /> Starts</dt>
                    <dd className="mt-0.5 font-bold text-ink-800">{formatDate(challenge.start_date)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-ink-500"><Gift size={13} aria-hidden="true" /> Reward</dt>
                    <dd className="mt-0.5 truncate font-bold text-ink-800">{challenge.reward || '—'}</dd>
                  </div>
                </dl>

                {joined && (
                  <div className="mt-4">
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-ink-600">
                      <span className="font-semibold tabular-nums">
                        {progress?.progress_books ?? 0} / {progress?.goal_books ?? challenge.goal_books ?? 0} books
                      </span>
                      <span className="font-bold tabular-nums text-brand-700">{Math.round(percent)}%</span>
                    </div>
                    <div
                      className="h-2 w-full overflow-hidden rounded-full bg-ink-100"
                      role="progressbar"
                      aria-label={`Progress for ${challenge.title}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(percent)}
                    >
                      <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent}%` }} />
                    </div>
                    {daysRemaining !== undefined && daysRemaining !== null && (
                      <p className="mt-1.5 text-xs text-ink-500">
                        {Number(daysRemaining) > 0 ? `${daysRemaining} day(s) remaining` : 'Challenge ended'}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
                  <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-ink-500">
                    <Users size={14} aria-hidden="true" />
                    {challenge.enrollment_count ?? 0} enrolled
                  </span>
                  <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openDetail(challenge)}>
                    Details
                  </button>
                  {!isStaff && !joined && (
                    <button
                      type="button"
                      className="btn-primary min-h-9 px-3"
                      onClick={() => enroll(challenge)}
                      disabled={busyId === challenge.id}
                    >
                      {busyId === challenge.id ? <Spinner size={15} /> : <CheckCircle2 size={15} aria-hidden="true" />}
                      Enroll
                    </button>
                  )}
                  {!isStaff && joined && completed && (
                    <button
                      type="button"
                      className="btn-primary min-h-9 px-3"
                      onClick={() => claimCertificate(challenge)}
                      disabled={busyId === challenge.id}
                    >
                      {busyId === challenge.id ? <Spinner size={15} /> : <Award size={15} aria-hidden="true" />}
                      {issued ? 'View certificate' : 'Get certificate'}
                    </button>
                  )}
                  {isStaff && (
                    <button
                      type="button"
                      className="btn-ghost min-h-9 px-2"
                      onClick={() => openEdit(challenge)}
                      aria-label={`Edit ${challenge.title}`}
                      title="Edit challenge"
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <DataTable
            rows={[]}
            columns={[{ key: 'title', label: 'Challenge' }]}
            emptyTitle="No challenges yet"
            emptyDescription={isStaff ? 'Create a challenge to get members reading together.' : 'Check back soon for a new reading challenge.'}
            emptyIcon={Trophy}
            emptyAction={
              isStaff ? (
                <button type="button" className="btn-primary" onClick={openCreate}>
                  <Plus size={16} aria-hidden="true" />
                  New challenge
                </button>
              ) : null
            }
          />
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit challenge' : 'New reading challenge'}
        description={editing ? 'Update the goal and dates for this challenge.' : 'Create a challenge for members to join.'}
        size="lg"
      >
        <form onSubmit={saveChallenge} noValidate className="space-y-4">
          {formErrors.form && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {formErrors.form}
            </div>
          )}
          <Field label="Title" htmlFor="challenge-title" error={formErrors.title} required>
            <input
              id="challenge-title"
              className="field-input"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </Field>
          <Field label="Description" htmlFor="challenge-description" error={formErrors.description}>
            <textarea
              id="challenge-description"
              rows={3}
              className="field-input resize-y"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Goal (books)" htmlFor="challenge-goal" error={formErrors.goal_books} required>
              <input
                id="challenge-goal"
                type="number"
                min="1"
                max="365"
                className="field-input"
                value={form.goal_books}
                onChange={(event) => setForm({ ...form, goal_books: event.target.value })}
              />
            </Field>
            <Field label="Duration (days)" htmlFor="challenge-duration" error={formErrors.duration_days} required>
              <input
                id="challenge-duration"
                type="number"
                min="1"
                max="365"
                className="field-input"
                value={form.duration_days}
                onChange={(event) => setForm({ ...form, duration_days: event.target.value })}
              />
            </Field>
            <Field label="Start date" htmlFor="challenge-start" error={formErrors.start_date} required>
              <input
                id="challenge-start"
                type="date"
                className="field-input"
                value={form.start_date}
                onChange={(event) => setForm({ ...form, start_date: event.target.value })}
              />
            </Field>
            <Field label="Reward" htmlFor="challenge-reward" error={formErrors.reward}>
              <input
                id="challenge-reward"
                className="field-input"
                value={form.reward}
                onChange={(event) => setForm({ ...form, reward: event.target.value })}
                placeholder="Certificate, badge, or prize"
              />
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Create challenge'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.challenge?.title || 'Challenge details'}
        description="Goal, dates, and enrollment information."
        size="md"
      >
        {detail?.loading || !detail?.data ? (
          <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="space-y-5">
            <p className="text-sm leading-relaxed text-ink-600">
              {detail.data.description || detail.challenge.description || 'No description provided.'}
            </p>
            <DataTable
              dense
              rows={detailRows}
              columns={[
                { key: 'label', label: 'Detail', render: (row) => <span className="text-xs font-semibold text-ink-500">{row.label}</span> },
                { key: 'value', label: 'Value', render: (row) => <span className="text-sm font-semibold text-ink-800">{row.value}</span> }
              ]}
              emptyTitle="No details"
              emptyDescription="This challenge has no extra information."
            />
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(certificate)}
        onClose={() => setCertificate(null)}
        title="Reading certificate"
        description={certificate?.challenge?.title || undefined}
        size="md"
      >
        {certificate && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-6 text-center">
              <Award size={32} className="mx-auto text-brand-700" aria-hidden="true" />
              <p className="mt-3 text-xs font-bold uppercase tracking-[0.14em] text-brand-700">Certificate of achievement</p>
              <p className="mt-1.5 text-sm text-ink-700">
                Issued {formatDate(certificate.data?.certificate_issued_at) === '—' ? 'today' : formatDate(certificate.data?.certificate_issued_at)}
              </p>
            </div>
            <pre className="whitespace-pre-wrap break-words rounded-xl bg-ink-50 p-4 font-sans text-sm leading-relaxed text-ink-700">
              {certificate.data?.certificate_text || 'Your certificate will appear here once it has been generated.'}
            </pre>
            <div className="flex justify-end border-t border-ink-200 pt-4">
              <button type="button" className="btn-secondary" onClick={() => setCertificate(null)}>Close</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
