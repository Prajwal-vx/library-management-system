import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ClipboardCheck,
  Download,
  MapPin,
  Megaphone,
  Plus,
  Users
} from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_EVENT = {
  title: '',
  description: '',
  type: 'library_event',
  location: '',
  starts_at: '',
  ends_at: '',
  registration_deadline: '',
  capacity: 0,
  waitlist_enabled: true,
  status: 'published'
};
const EMPTY_ATTENDANCE = { user_id: '', status: 'attended', notes: '' };
const EMPTY_ANNOUNCEMENT = { title: '', body: '', published_at: '' };

const EVENT_TYPES = ['library_event', 'academic_workshop'];
const EVENT_STATUSES = ['draft', 'published', 'cancelled', 'completed'];
const CREATE_STATUSES = ['draft', 'published'];
const REGISTRATION_STATUSES = ['registered', 'waitlisted', 'attended', 'cancelled', 'no_show'];
const ACTIVE_REGISTRATION_STATUSES = ['registered', 'waitlisted', 'attended'];

const CAPACITY_TONES = {
  open: 'bg-emerald-100 text-emerald-800',
  waitlist: 'bg-accent-100 text-accent-700',
  full: 'bg-red-100 text-red-700',
  cancelled: 'bg-ink-100 text-ink-700'
};

function CapacityBadge({ status }) {
  const key = String(status || 'open').toLowerCase();
  return <span className={`badge ${CAPACITY_TONES[key] || 'bg-ink-100 text-ink-700'}`}>{titleCase(key)}</span>;
}

function toApiDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function fieldErrors(error, setErrors) {
  const next = {};
  (error?.details || []).forEach((item) => {
    if (item.field) next[item.field] = item.message;
  });
  setErrors({ ...next, form: error?.message || 'Something went wrong.' });
}

function confirmedCount(row) {
  const summary = row?.registration_summary || {};
  return Number(row?.confirmed_count ?? (Number(summary.registered || 0) + Number(summary.attended || 0)));
}

function capacityText(row) {
  const capacity = Number(row?.capacity || 0);
  if (!capacity) return 'Unlimited';
  return `${confirmedCount(row)} / ${capacity}`;
}

export default function Events() {
  const { user, isStaff } = useAuth();
  const { notify } = useToast();
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', status: '', type: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [eventForm, setEventForm] = useState(EMPTY_EVENT);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [registeringId, setRegisteringId] = useState(null);

  const [detailId, setDetailId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [attendanceForm, setAttendanceForm] = useState(EMPTY_ATTENDANCE);
  const [announcementForm, setAnnouncementForm] = useState(EMPTY_ANNOUNCEMENT);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/events', {
        params: {
          q: debouncedQuery,
          status: filters.status,
          type: filters.type,
          page,
          limit: 20
        }
      });
      setRows(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.status, filters.type, page]);

  useEffect(() => {
    load();
  }, [load]);

  const loadDetail = useCallback(async (id) => {
    setDetailId(id);
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      setDetail(unwrap(await api(`/events/${id}`)) || null);
      setAttendanceForm(EMPTY_ATTENDANCE);
      setAnnouncementForm(EMPTY_ANNOUNCEMENT);
    } catch (requestError) {
      setDetailError(requestError.message);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
    setDetailError('');
  };

  const reloadWithDetail = async () => {
    await load();
    if (detailId) await loadDetail(detailId);
  };

  const updateFilter = (name, value) => {
    setFilters((current) => ({ ...current, [name]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setEventForm(EMPTY_EVENT);
    setFormErrors({});
    setCreateOpen(true);
  };

  const submitEvent = async (event) => {
    event.preventDefault();
    const startsAt = toApiDateTime(eventForm.starts_at);
    const endsAt = toApiDateTime(eventForm.ends_at);
    const deadline = toApiDateTime(eventForm.registration_deadline);
    if (!eventForm.title.trim() || !startsAt || !endsAt) {
      setFormErrors({
        title: eventForm.title.trim() ? undefined : 'Title is required.',
        starts_at: startsAt ? undefined : 'Start date is required.',
        ends_at: endsAt ? undefined : 'End date is required.'
      });
      return;
    }
    if (new Date(endsAt) < new Date(startsAt)) {
      setFormErrors({ ends_at: 'End must be after the start.' });
      return;
    }

    setSaving(true);
    try {
      await api('/events', {
        method: 'POST',
        body: {
          title: eventForm.title.trim(),
          description: eventForm.description.trim() || null,
          type: eventForm.type,
          location: eventForm.location.trim() || null,
          starts_at: startsAt,
          ends_at: endsAt,
          registration_deadline: deadline,
          capacity: Number(eventForm.capacity) || 0,
          waitlist_enabled: eventForm.waitlist_enabled,
          status: eventForm.status
        }
      });
      notify('Event created.', 'success');
      setCreateOpen(false);
      setEventForm(EMPTY_EVENT);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setFormErrors);
    } finally {
      setSaving(false);
    }
  };

  const register = async (row) => {
    setRegisteringId(row.id);
    try {
      const result = unwrap(await api(`/events/${row.id}/register`, { method: 'POST' })) || {};
      notify(result.status === 'waitlisted' ? 'You joined the event waitlist.' : 'Registration confirmed.', 'success');
      await reloadWithDetail();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setRegisteringId(null);
    }
  };

  const submitAttendance = async (event) => {
    event.preventDefault();
    if (!attendanceForm.user_id) {
      notify('Select a participant first.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api(`/events/${detailId}/attendance`, {
        method: 'POST',
        body: {
          user_id: Number(attendanceForm.user_id),
          status: attendanceForm.status,
          notes: attendanceForm.notes.trim() || null
        }
      });
      notify('Attendance saved.', 'success');
      setAttendanceForm(EMPTY_ATTENDANCE);
      await reloadWithDetail();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitAnnouncement = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/events/${detailId}/announcements`, {
        method: 'POST',
        body: {
          title: announcementForm.title.trim(),
          body: announcementForm.body.trim(),
          published_at: toApiDateTime(announcementForm.published_at)
        }
      });
      notify('Announcement posted.', 'success');
      setAnnouncementForm(EMPTY_ANNOUNCEMENT);
      await loadDetail(detailId);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const downloadReport = async (id) => {
    try {
      await downloadCsv(`/events/${id}/report.csv`, {}, `event-${id}-report.csv`);
      notify('Event report downloaded.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const myRegistration = useMemo(
    () => (detail?.registrations || []).find((row) => row.user_id === user?.id),
    [detail, user?.id]
  );
  const myActiveRegistration = ACTIVE_REGISTRATION_STATUSES.includes(myRegistration?.status)
    ? myRegistration
    : null;

  const registrationLabel = (row, includeMine = false) => {
    if (includeMine && myActiveRegistration?.status === 'waitlisted') return 'On waitlist';
    if (includeMine && myActiveRegistration) return 'Registered';
    if (row?.capacity_status === 'waitlist') return 'Join waitlist';
    return 'Register';
  };

  const registrationDisabled = (row, includeMine = false) => {
    if (registeringId || (includeMine && myActiveRegistration)) return true;
    if (row?.status !== 'published') return true;
    return !['open', 'waitlist'].includes(row?.capacity_status);
  };

  const columns = useMemo(
    () => [
      {
        key: 'event',
        label: 'Event',
        render: (row) => (
          <div className="min-w-0">
            <p className="font-bold text-ink-900">{row.title}</p>
            <p className="mt-1 line-clamp-2 max-w-md text-xs text-ink-500">
              {row.description || 'No description provided.'}
            </p>
            {row.created_by_name && <p className="mt-1 text-xs text-ink-400">By {row.created_by_name}</p>}
          </div>
        )
      },
      { key: 'type', label: 'Type', render: (row) => <StatusBadge status={row.type} /> },
      {
        key: 'schedule',
        label: 'When',
        render: (row) => (
          <div className="min-w-0 text-xs text-ink-600">
            <p className="font-semibold text-ink-800">{formatDateTime(row.starts_at)}</p>
            <p>Until {formatDateTime(row.ends_at)}</p>
            {row.registration_deadline && <p>Register by {formatDateTime(row.registration_deadline)}</p>}
          </div>
        )
      },
      {
        key: 'location',
        label: 'Location',
        render: (row) => (
          <span className="inline-flex items-center gap-1 text-xs text-ink-600">
            <MapPin size={13} aria-hidden="true" />
            {row.location || 'To be announced'}
          </span>
        )
      },
      {
        key: 'capacity',
        label: 'Capacity',
        render: (row) => (
          <div className="min-w-0">
            <p className="text-xs font-semibold tabular-nums text-ink-800">{capacityText(row)}</p>
            <div className="mt-1">
              <CapacityBadge status={row.capacity_status} />
            </div>
          </div>
        )
      },
      {
        key: 'participants',
        label: 'Participants',
        render: (row) => {
          const summary = row.registration_summary || {};
          return (
            <div className="min-w-0 text-xs text-ink-600">
              <p className="font-semibold text-ink-800">{summary.total || 0} total</p>
              <p>{summary.registered || 0} registered · {summary.waitlisted || 0} waiting</p>
              <p>{summary.attended || 0} attended</p>
            </div>
          );
        }
      },
      { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
      {
        key: 'actions',
        label: 'Actions',
        headerClassName: 'text-right',
        className: 'text-right',
        render: (row) => (
          <div className="flex justify-end gap-1">
            <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => loadDetail(row.id)}>
              Details
            </button>
            {!isStaff && (
              <button
                type="button"
                className="btn-primary min-h-9 px-3 text-xs"
                onClick={() => register(row)}
                disabled={registrationDisabled(row)}
                title={
                  row.capacity_status === 'full'
                    ? 'This event is full'
                    : row.status !== 'published'
                      ? 'Registration is not open'
                      : undefined
                }
              >
                {registeringId === row.id && <Spinner size={14} />}
                {registeringId === row.id ? 'Working…' : row.capacity_status === 'waitlist' ? 'Join waitlist' : 'Register'}
              </button>
            )}
          </div>
        )
      }
    ],
    [isStaff, loadDetail, registeringId, register, myActiveRegistration]
  );

  const publishedCount = rows.filter((row) => row.status === 'published').length;
  const openCount = rows.filter((row) => row.capacity_status === 'open').length;
  const participantCount = rows.reduce((sum, row) => sum + Number(row.registration_summary?.total || 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Events & workshops"
        description="Browse library programmes, register your place, and manage attendance and event updates."
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              New event
            </button>
          )
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Events shown" value={pagination.total || 0} icon={CalendarDays} tone="brand" />
        <StatCard label="Published on page" value={publishedCount} icon={Megaphone} tone="green" />
        <StatCard label="Participants on page" value={participantCount} icon={Users} tone="blue" />
        <StatCard label="Open for registration" value={openCount} icon={ClipboardCheck} tone="amber" />
      </div>

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField
          value={filters.q}
          onChange={(value) => updateFilter('q', value)}
          placeholder="Search events"
          className="sm:max-w-xs"
        />
        <select
          className="field-input sm:w-48"
          aria-label="Filter by event status"
          value={filters.status}
          onChange={(event) => updateFilter('status', event.target.value)}
        >
          <option value="">All statuses</option>
          {EVENT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {titleCase(status)}
            </option>
          ))}
        </select>
        <select
          className="field-input sm:w-56"
          aria-label="Filter by event type"
          value={filters.type}
          onChange={(event) => updateFilter('type', event.target.value)}
        >
          <option value="">All types</option>
          {EVENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {titleCase(type)}
            </option>
          ))}
        </select>
        {(filters.q || filters.status || filters.type) && (
          <button
            type="button"
            className="btn-ghost self-start"
            onClick={() => {
              setFilters({ q: '', status: '', type: '' });
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              emptyTitle="No events found"
              emptyDescription="Try different filters, or check back for upcoming library programmes."
              emptyIcon={CalendarDays}
            />
            {!loading && (
              <Pagination
                page={pagination.page || page}
                limit={pagination.limit || 20}
                total={pagination.total || 0}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create an event or workshop"
        description="Published events are open for registration until their deadline."
        size="lg"
      >
        <form onSubmit={submitEvent} noValidate className="space-y-4">
          {formErrors.form && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {formErrors.form}
            </div>
          )}
          <Field label="Title" htmlFor="event-title" error={formErrors.title} required>
            <input
              id="event-title"
              className="field-input"
              value={eventForm.title}
              onChange={(event) => setEventForm({ ...eventForm, title: event.target.value })}
            />
          </Field>
          <Field label="Description" htmlFor="event-description" error={formErrors.description}>
            <textarea
              id="event-description"
              rows={3}
              className="field-input resize-y"
              value={eventForm.description}
              onChange={(event) => setEventForm({ ...eventForm, description: event.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="event-type" error={formErrors.type}>
              <select
                id="event-type"
                className="field-input"
                value={eventForm.type}
                onChange={(event) => setEventForm({ ...eventForm, type: event.target.value })}
              >
                {EVENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {titleCase(type)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status" htmlFor="event-status" error={formErrors.status}>
              <select
                id="event-status"
                className="field-input"
                value={eventForm.status}
                onChange={(event) => setEventForm({ ...eventForm, status: event.target.value })}
              >
                {CREATE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {titleCase(status)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Location" htmlFor="event-location" error={formErrors.location}>
              <input
                id="event-location"
                className="field-input"
                value={eventForm.location}
                onChange={(event) => setEventForm({ ...eventForm, location: event.target.value })}
              />
            </Field>
            <Field label="Capacity" htmlFor="event-capacity" error={formErrors.capacity} hint="Use 0 for unlimited places.">
              <input
                id="event-capacity"
                type="number"
                min="0"
                className="field-input"
                value={eventForm.capacity}
                onChange={(event) => setEventForm({ ...eventForm, capacity: event.target.value })}
              />
            </Field>
            <Field label="Starts at" htmlFor="event-starts" error={formErrors.starts_at} required>
              <input
                id="event-starts"
                type="datetime-local"
                className="field-input"
                value={eventForm.starts_at}
                onChange={(event) => setEventForm({ ...eventForm, starts_at: event.target.value })}
              />
            </Field>
            <Field label="Ends at" htmlFor="event-ends" error={formErrors.ends_at} required>
              <input
                id="event-ends"
                type="datetime-local"
                className="field-input"
                value={eventForm.ends_at}
                onChange={(event) => setEventForm({ ...eventForm, ends_at: event.target.value })}
              />
            </Field>
            <Field label="Registration deadline" htmlFor="event-deadline" error={formErrors.registration_deadline}>
              <input
                id="event-deadline"
                type="datetime-local"
                className="field-input"
                value={eventForm.registration_deadline}
                onChange={(event) => setEventForm({ ...eventForm, registration_deadline: event.target.value })}
              />
            </Field>
            <div className="flex items-end pb-2.5">
              <label htmlFor="event-waitlist" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-800">
                <input
                  id="event-waitlist"
                  type="checkbox"
                  className="h-4 w-4 accent-brand-700"
                  checked={eventForm.waitlist_enabled}
                  onChange={(event) => setEventForm({ ...eventForm, waitlist_enabled: event.target.checked })}
                />
                Allow waitlisting at capacity
              </label>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Create event
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        title={detail?.event?.title || 'Event details'}
        description={
          detail?.event
            ? `${titleCase(detail.event.type)} · ${formatDateTime(detail.event.starts_at)} · ${detail.event.location || 'Location TBA'}`
            : undefined
        }
        size="xl"
      >
        {detailError ? (
          <ErrorState message={detailError} onRetry={() => loadDetail(detailId)} />
        ) : detailLoading || !detail ? (
          <div className="flex justify-center py-12" aria-busy="true">
            <Spinner size={26} className="text-brand-700" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-ink-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Status</p>
                <div className="mt-2"><StatusBadge status={detail.event.status} /></div>
              </div>
              <div className="rounded-xl bg-ink-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Capacity</p>
                <p className="mt-2 font-bold text-ink-900">{capacityText(detail.event)}</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Availability</p>
                <div className="mt-2"><CapacityBadge status={detail.event.capacity_status} /></div>
              </div>
              <div className="rounded-xl bg-ink-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Registered</p>
                <p className="mt-2 font-bold text-ink-900">{detail.summary?.registered || 0}</p>
              </div>
            </div>

            {detail.event.description && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-700">{detail.event.description}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!isStaff && (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={registrationDisabled(detail.event, true)}
                  onClick={() => register(detail.event)}
                >
                  {registeringId === detail.event.id && <Spinner size={15} />}
                  {registrationLabel(detail.event, true)}
                </button>
              )}
              {myActiveRegistration && (
                <StatusBadge status={myActiveRegistration.status} label={`You: ${titleCase(myActiveRegistration.status)}`} />
              )}
              {isStaff && (
                <button type="button" className="btn-secondary" onClick={() => downloadReport(detail.event.id)}>
                  <Download size={16} aria-hidden="true" />
                  Export CSV
                </button>
              )}
            </div>

            {isStaff && (
              <div className="grid gap-5 lg:grid-cols-2">
                <form onSubmit={submitAttendance} className="space-y-3 rounded-2xl border border-ink-200 p-4">
                  <h3 className="text-sm font-bold text-ink-900">Record attendance</h3>
                  <Field label="Participant" htmlFor="attendance-user" required>
                    <select
                      id="attendance-user"
                      className="field-input"
                      value={attendanceForm.user_id}
                      onChange={(event) => setAttendanceForm({ ...attendanceForm, user_id: event.target.value })}
                    >
                      <option value="">Select a participant</option>
                      {(detail.registrations || []).map((row) => (
                        <option key={row.id} value={row.user_id}>
                          {row.user_name} · {row.user_email}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Status" htmlFor="attendance-status">
                    <select
                      id="attendance-status"
                      className="field-input"
                      value={attendanceForm.status}
                      onChange={(event) => setAttendanceForm({ ...attendanceForm, status: event.target.value })}
                    >
                      {['attended', 'no_show', 'cancelled'].map((status) => (
                        <option key={status} value={status}>
                          {titleCase(status)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Notes" htmlFor="attendance-notes">
                    <input
                      id="attendance-notes"
                      className="field-input"
                      value={attendanceForm.notes}
                      onChange={(event) => setAttendanceForm({ ...attendanceForm, notes: event.target.value })}
                    />
                  </Field>
                  <button type="submit" className="btn-primary min-h-10" disabled={saving}>
                    {saving && <Spinner size={15} />}
                    Save attendance
                  </button>
                </form>

                <form onSubmit={submitAnnouncement} className="space-y-3 rounded-2xl border border-ink-200 p-4">
                  <h3 className="text-sm font-bold text-ink-900">Post an update</h3>
                  <Field label="Title" htmlFor="announcement-title" required>
                    <input
                      id="announcement-title"
                      className="field-input"
                      value={announcementForm.title}
                      onChange={(event) => setAnnouncementForm({ ...announcementForm, title: event.target.value })}
                    />
                  </Field>
                  <Field label="Message" htmlFor="announcement-body" required>
                    <textarea
                      id="announcement-body"
                      rows={3}
                      className="field-input resize-y"
                      value={announcementForm.body}
                      onChange={(event) => setAnnouncementForm({ ...announcementForm, body: event.target.value })}
                    />
                  </Field>
                  <Field label="Publish at" htmlFor="announcement-published" hint="Leave blank to publish now.">
                    <input
                      id="announcement-published"
                      type="datetime-local"
                      className="field-input"
                      value={announcementForm.published_at}
                      onChange={(event) => setAnnouncementForm({ ...announcementForm, published_at: event.target.value })}
                    />
                  </Field>
                  <button type="submit" className="btn-primary min-h-10" disabled={saving}>
                    {saving && <Spinner size={15} />}
                    Post update
                  </button>
                </form>
              </div>
            )}

            {isStaff && (
              <section>
                <h3 className="mb-3 text-sm font-bold text-ink-900">Registrations</h3>
                <DataTable
                  columns={[
                    { key: 'user_name', label: 'Participant', render: (row) => (
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-800">{row.user_name}</p>
                        <p className="text-xs text-ink-500">{row.user_email}</p>
                        {row.membership_no && <p className="font-mono text-xs text-ink-400">{row.membership_no}</p>}
                      </div>
                    ) },
                    { key: 'user_role', label: 'Role', render: (row) => <StatusBadge status={row.user_role} /> },
                    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
                    { key: 'registered_at', label: 'Registered', render: (row) => formatDateTime(row.registered_at) },
                    { key: 'attended_at', label: 'Attended', render: (row) => formatDateTime(row.attended_at) }
                  ]}
                  rows={detail.registrations || []}
                  loading={false}
                  emptyTitle="No registrations yet"
                  emptyDescription="Participants will appear here once they register."
                  emptyIcon={Users}
                  dense
                />
              </section>
            )}

            <section>
              <h3 className="mb-3 text-sm font-bold text-ink-900">Announcements</h3>
              <div className="space-y-2">
                {(detail.announcements || []).map((announcement) => (
                  <article key={announcement.id} className="rounded-xl border border-ink-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-ink-900">{announcement.title}</h4>
                      <p className="text-xs text-ink-500">{formatDateTime(announcement.published_at)}</p>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm text-ink-700">{announcement.body}</p>
                    {announcement.created_by_name && (
                      <p className="mt-2 text-xs text-ink-500">Posted by {announcement.created_by_name}</p>
                    )}
                  </article>
                ))}
                {!detail.announcements?.length && (
                  <p className="rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-600">
                    No updates have been posted for this event.
                  </p>
                )}
              </div>
            </section>

            <div className="flex flex-wrap gap-2 border-t border-ink-200 pt-4 text-xs text-ink-600">
              {REGISTRATION_STATUSES.map((status) => (
                <span key={status} className="badge bg-ink-100 text-ink-700">
                  {titleCase(status)}: {detail.summary?.[status] || 0}
                </span>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
