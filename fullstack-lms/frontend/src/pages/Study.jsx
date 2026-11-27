import { useCallback, useEffect, useMemo, useState } from 'react';
import { Armchair, CalendarCheck, CheckCircle2, Clock, LogIn, RefreshCw, Trash2, Unlock } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, titleCase, toDateInputValue } from '../utils/format.js';

const PAGE_SIZE = 15;
const STATUS_OPTIONS = ['booked', 'checked_in', 'completed', 'cancelled', 'expired', 'released'];

function bookingId(row) {
  return row?.id ?? row?.booking_id;
}

function rowsOf(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function buildSlots() {
  const slots = [];
  for (let minutes = 7 * 60; minutes <= 22 * 60; minutes += 30) {
    const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mins = String(minutes % 60).padStart(2, '0');
    slots.push(`${hours}:${mins}`);
  }
  return slots;
}

const SLOTS = buildSlots();

function seatStatus(seat) {
  const raw = String(seat?.status || seat?.availability || seat?.state || '').toLowerCase();
  if (raw.includes('maint') || raw.includes('closed') || raw.includes('unavail')) return 'maintenance';
  if (raw.includes('book') || raw.includes('occup') || raw.includes('reserved') || raw.includes('busy')) return 'booked';
  if (raw.includes('avail') || raw === 'free' || seat?.is_available === true || seat?.available === true) return 'available';
  return 'unknown';
}

function seatLabel(seat) {
  return seat?.code || seat?.label || seat?.seat_no || seat?.name || `Seat ${seat?.id ?? '?'}`;
}

export default function Study() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [date, setDate] = useState(toDateInputValue(new Date()));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [roomId, setRoomId] = useState('');

  const [rooms, setRooms] = useState([]);
  const [seats, setSeats] = useState([]);
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [seatsLoading, setSeatsLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');

  const [mine, setMine] = useState([]);
  const [mineLoading, setMineLoading] = useState(false);
  const [mineError, setMineError] = useState('');

  const [bookings, setBookings] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [page, setPage] = useState(1);
  const [staffStatus, setStaffStatus] = useState('');
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState('');

  const [booking, setBooking] = useState(false);
  const [checkInTarget, setCheckInTarget] = useState(null);
  const [checkInNotes, setCheckInNotes] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [releaseTarget, setReleaseTarget] = useState(null);
  const [expireOpen, setExpireOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const startAt = `${date}T${startTime}:00`;
  const endAt = `${date}T${endTime}:00`;

  const loadRooms = useCallback(async () => {
    setRoomsLoading(true);
    setAvailabilityError('');
    try {
      const payload = unwrap(await api('/study/rooms', { params: { from: startAt, to: endAt } })) || [];
      const list = rowsOf(payload, 'rooms', 'data');
      setRooms(list);
      setRoomId((current) => {
        if (current && list.some((room) => String(room.id) === String(current))) return current;
        return list.length ? String(list[0].id) : '';
      });
    } catch (requestError) {
      setAvailabilityError(requestError.message);
      setRooms([]);
    } finally {
      setRoomsLoading(false);
    }
  }, [startAt, endAt]);

  const loadSeats = useCallback(async () => {
    if (!roomId) {
      setSeats([]);
      return;
    }
    setSeatsLoading(true);
    setAvailabilityError('');
    try {
      const payload = unwrap(await api('/study/availability', { params: { start_at: startAt, end_at: endAt, room_id: roomId } }));
      const availability = rowsOf(payload, 'seats', 'items');
      const room = rooms.find((item) => String(item.id) === String(roomId));
      const baseSeats = rowsOf(room?.seats ?? room?.chairs, 'seats');
      const statusFor = (seat) => availability.find((item) => String(item.id ?? item.seat_id) === String(seat.id ?? seat.seat_id));
      // Prefer the selected room's own seat list, overlaying live availability.
      const source = baseSeats.length
        ? baseSeats.map((seat) => ({ ...seat, ...(statusFor(seat) || {}) }))
        : availability.filter((seat) => !seat.room_id || String(seat.room_id) === String(roomId));
      const merged = source.map((seat) => {
        const base = baseSeats.find((item) => String(item.id) === String(seat.id ?? seat.seat_id));
        return { ...(base || {}), ...seat, id: seat.id ?? seat.seat_id ?? base?.id };
      });
      setSeats(merged);
      setSelectedSeat((current) => {
        if (current && merged.some((seat) => String(seat.id) === String(current.id) && seatStatus(seat) === 'available')) return current;
        return null;
      });
    } catch (requestError) {
      setAvailabilityError(requestError.message);
      setSeats([]);
    } finally {
      setSeatsLoading(false);
    }
  }, [roomId, rooms, startAt, endAt]);

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError('');
    try {
      setMine(rowsOf(unwrap(await api('/study/mine')), 'bookings', 'items', 'rows'));
    } catch (requestError) {
      setMineError(requestError.message);
      setMine([]);
    } finally {
      setMineLoading(false);
    }
  }, []);

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    setStaffError('');
    try {
      const response = await api('/study', { params: { status: staffStatus, page, limit: PAGE_SIZE } });
      setBookings(rowsOf(unwrap(response), 'bookings', 'items', 'rows'));
      setPagination(response.pagination || { page, limit: PAGE_SIZE, total: 0 });
    } catch (requestError) {
      setStaffError(requestError.message);
      setBookings([]);
    } finally {
      setStaffLoading(false);
    }
  }, [staffStatus, page]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    loadSeats();
  }, [loadSeats]);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (isStaff) loadStaff();
  }, [isStaff, loadStaff]);

  const selectedRoom = rooms.find((room) => String(room.id) === String(roomId));
  const selectedRoomName = selectedRoom?.name || selectedRoom?.room_name || `Room ${roomId || '—'}`;

  const refreshAfterAction = () => Promise.all([loadSeats(), loadMine(), isStaff ? loadStaff() : Promise.resolve()]);

  const createBooking = async () => {
    if (!selectedSeat) {
      notify('Choose an available seat first.', 'error');
      return;
    }
    if (!date || !startTime || !endTime || startTime >= endTime) {
      notify('Choose a valid start and end time.', 'error');
      return;
    }
    setBooking(true);
    try {
      await api('/study/bookings', {
        method: 'POST',
        body: { seat_id: Number(selectedSeat.id), start_at: startAt, end_at: endAt }
      });
      notify(`Seat ${seatLabel(selectedSeat)} booked in ${selectedRoomName}.`, 'success');
      setSelectedSeat(null);
      await refreshAfterAction();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBooking(false);
    }
  };

  const checkIn = async (event) => {
    event.preventDefault();
    if (!checkInTarget) return;
    setBusy(true);
    try {
      await api(`/study/${bookingId(checkInTarget)}/check-in`, {
        method: 'POST',
        body: { notes: checkInNotes.trim() || undefined }
      });
      notify('Checked in. Enjoy your study session.', 'success');
      setCheckInTarget(null);
      setCheckInNotes('');
      await Promise.all([loadMine(), isStaff ? loadStaff() : Promise.resolve()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const simpleAction = async (path, label) => {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: {} });
      notify(label, 'success');
      await Promise.all([loadSeats(), loadMine(), isStaff ? loadStaff() : Promise.resolve()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = (row) => (
    <StatusBadge status={String(row.status || 'booked').toLowerCase()} label={titleCase(row.status || 'booked')} />
  );

  const seatClasses = useMemo(
    () => ({
      available: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-brand-500 hover:bg-brand-50',
      booked: 'border-ink-200 bg-ink-100 text-ink-500 cursor-not-allowed',
      maintenance: 'border-red-200 bg-red-50 text-red-600 cursor-not-allowed',
      unknown: 'border-ink-200 bg-white text-ink-600'
    }),
    []
  );

  const bookingColumns = [
    {
      key: 'booking',
      label: 'Booking',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.room_name || row.room?.name || `Room #${row.room_id ?? '—'}`}</p>
          <p className="truncate text-xs text-ink-500">Seat {row.seat_code || row.seat?.code || (row.seat_id ?? '—')}</p>
        </div>
      )
    },
    ...(isStaff
      ? [{ key: 'member', label: 'Member', render: (row) => <p className="truncate text-sm text-ink-700">{row.member_name || row.user_name || 'Member'}</p> }]
      : []),
    {
      key: 'when',
      label: 'When',
      render: (row) => (
        <div className="whitespace-nowrap text-xs text-ink-700">
          <p>{formatDateTime(row.start_at)}</p>
          <p className="text-ink-500">to {formatDateTime(row.end_at)}</p>
        </div>
      )
    },
    { key: 'status', label: 'Status', render: (row) => statusBadge(row) },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => {
        const status = String(row.status || '').toLowerCase();
        const active = !['cancelled', 'expired', 'completed', 'released'].includes(status);
        return (
          <div className="flex justify-end gap-1">
            {active && (
              <button
                type="button"
                className="btn-secondary min-h-9 px-3"
                onClick={() => {
                  setCheckInTarget(row);
                  setCheckInNotes('');
                }}
                disabled={busy}
              >
                <LogIn size={15} aria-hidden="true" /> Check in
              </button>
            )}
            {isStaff && active && (
              <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => setReleaseTarget(row)} disabled={busy} aria-label={`Release ${seatLabel(row.seat || {})}`} title="Release seat">
                <Unlock size={16} aria-hidden="true" />
              </button>
            )}
            {active && (
              <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => setCancelTarget(row)} disabled={busy} aria-label="Cancel booking" title="Cancel booking">
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      }
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Facilities"
        title="Silent study rooms"
        description="Reserve a quiet seat for a focused study session, check in on arrival, and manage bookings."
        actions={
          isStaff && (
            <button type="button" className="btn-secondary" onClick={() => setExpireOpen(true)} disabled={busy}>
              <Clock size={16} aria-hidden="true" />
              Expire finished bookings
            </button>
          )
        }
      />

      <section className="surface-card mb-5 p-5" aria-labelledby="booking-form-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="booking-form-heading" className="text-base font-bold text-ink-900">Find a seat</h2>
            <p className="mt-0.5 text-xs text-ink-500">Pick a room and time window to see live seat availability.</p>
          </div>
          <button type="button" className="btn-secondary min-h-9" onClick={() => { loadRooms(); loadSeats(); }} disabled={roomsLoading || seatsLoading}>
            <RefreshCw size={15} aria-hidden="true" /> Refresh
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Room" htmlFor="study-room">
            <select id="study-room" className="field-input" value={roomId} onChange={(event) => { setRoomId(event.target.value); setSelectedSeat(null); }}>
              {rooms.length ? rooms.map((room) => (
                <option key={room.id} value={room.id}>{room.name || room.room_name || `Room ${room.id}`}</option>
              )) : <option value="">No rooms available</option>}
            </select>
          </Field>
          <Field label="Date" htmlFor="study-date">
            <input id="study-date" type="date" className="field-input" value={date} onChange={(event) => { setDate(event.target.value); setSelectedSeat(null); }} />
          </Field>
          <Field label="Start time" htmlFor="study-start">
            <select id="study-start" className="field-input" value={startTime} onChange={(event) => { setStartTime(event.target.value); setSelectedSeat(null); }}>
              {SLOTS.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
            </select>
          </Field>
          <Field label="End time" htmlFor="study-end" error={startTime >= endTime ? 'End time must be after start time.' : undefined}>
            <select id="study-end" className="field-input" value={endTime} onChange={(event) => { setEndTime(event.target.value); setSelectedSeat(null); }}>
              {SLOTS.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
            </select>
          </Field>
        </div>

        <div className="mt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink-900">{selectedRoomName} · seat availability</h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-500">
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-emerald-200 bg-emerald-50" /> Available</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-ink-200 bg-ink-100" /> Taken</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-red-200 bg-red-50" /> Maintenance</span>
            </div>
          </div>
          {availabilityError ? (
            <ErrorState message={availabilityError} onRetry={() => { loadRooms(); loadSeats(); }} />
          ) : seatsLoading ? (
            <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
          ) : seats.length ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8" role="group" aria-label="Seats">
              {seats.map((seat) => {
                const status = seatStatus(seat);
                const isSelected = selectedSeat && String(selectedSeat.id) === String(seat.id);
                return (
                  <button
                    key={seat.id ?? seatLabel(seat)}
                    type="button"
                    disabled={status !== 'available'}
                    aria-pressed={Boolean(isSelected)}
                    aria-label={`${seatLabel(seat)}, ${status}`}
                    title={`${seatLabel(seat)} · ${status}`}
                    onClick={() => setSelectedSeat(seat)}
                    className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-colors ${seatClasses[status]} ${
                      isSelected ? 'ring-2 ring-brand-600 ring-offset-2' : ''
                    }`}
                  >
                    <Armchair size={16} aria-hidden="true" />
                    {seatLabel(seat)}
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Armchair} title="No seats to show" description="Try another room or time window." />
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-ink-200 pt-4">
          <p className="mr-auto text-xs text-ink-600" aria-live="polite">
            {selectedSeat ? `Selected: ${seatLabel(selectedSeat)} in ${selectedRoomName}` : 'Select an available seat above.'}
          </p>
          <button type="button" className="btn-primary min-h-10" onClick={createBooking} disabled={booking || !selectedSeat || startTime >= endTime}>
            {booking ? <Spinner size={16} /> : <CalendarCheck size={16} aria-hidden="true" />}
            Book seat
          </button>
        </div>
      </section>

      <section className="surface-card mb-5 overflow-hidden" aria-labelledby="mine-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="mine-heading" className="text-base font-bold text-ink-900">My bookings</h2>
            <p className="mt-0.5 text-xs text-ink-500">Your upcoming and recent study sessions.</p>
          </div>
          <button type="button" className="btn-secondary min-h-9" onClick={loadMine} disabled={mineLoading}>
            <RefreshCw size={15} aria-hidden="true" /> Refresh
          </button>
        </div>
        {mineError ? (
          <ErrorState message={mineError} onRetry={loadMine} />
        ) : (
          <>
            <DataTable
              columns={bookingColumns}
              rows={mine}
              loading={mineLoading}
              emptyTitle="No bookings yet"
              emptyDescription="Reserve a seat above to start a study session."
              emptyIcon={CalendarCheck}
            />
            {!mineLoading && mine.length > 0 && <p className="border-t border-ink-200 px-5 py-3 text-xs text-ink-500">Check in when you arrive. Cancelling frees the seat for someone else.</p>}
          </>
        )}
      </section>

      {isStaff && (
        <section className="surface-card overflow-hidden" aria-labelledby="all-bookings-heading">
          <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="all-bookings-heading" className="text-base font-bold text-ink-900">All bookings</h2>
              <p className="mt-0.5 text-xs text-ink-500">Release a seat early or expire sessions that have finished.</p>
            </div>
            <select className="field-input sm:w-44" value={staffStatus} onChange={(event) => { setStaffStatus(event.target.value); setPage(1); }} aria-label="Filter bookings by status">
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
            </select>
          </div>
          {staffError ? (
            <ErrorState message={staffError} onRetry={loadStaff} />
          ) : (
            <>
              <DataTable
                columns={bookingColumns}
                rows={bookings}
                loading={staffLoading}
                emptyTitle="No bookings found"
                emptyDescription="Try another status filter."
                emptyIcon={CalendarCheck}
              />
              {!staffLoading && <Pagination page={pagination.page || page} limit={pagination.limit || PAGE_SIZE} total={pagination.total || 0} onPageChange={setPage} />}
            </>
          )}
        </section>
      )}

      <Modal
        open={Boolean(checkInTarget)}
        onClose={() => setCheckInTarget(null)}
        title="Check in to your session"
        description={checkInTarget ? `${checkInTarget.room_name || `Room #${checkInTarget.room_id ?? ''}`} · seat ${checkInTarget.seat_code || (checkInTarget.seat_id ?? '')}` : undefined}
        size="sm"
      >
        <form onSubmit={checkIn} className="space-y-4">
          <Field label="Notes" htmlFor="study-checkin-notes" hint="Optional note for library staff.">
            <textarea
              id="study-checkin-notes"
              rows={3}
              className="field-input resize-y"
              value={checkInNotes}
              onChange={(event) => setCheckInNotes(event.target.value)}
              placeholder="e.g. Arrived a few minutes early"
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCheckInTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              <CheckCircle2 size={16} aria-hidden="true" />
              Check in
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (cancelTarget) await simpleAction(`/study/${bookingId(cancelTarget)}/cancel`, 'Booking cancelled. The seat is available again.');
          setCancelTarget(null);
        }}
        title="Cancel this booking?"
        message="The seat will be released and can be booked by another member."
        confirmLabel="Cancel booking"
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(releaseTarget)}
        onClose={() => setReleaseTarget(null)}
        onConfirm={async () => {
          if (releaseTarget) await simpleAction(`/study/${bookingId(releaseTarget)}/release`, 'Seat released.');
          setReleaseTarget(null);
        }}
        title="Release this seat?"
        message="The booking will be closed early and the seat will become available."
        confirmLabel="Release seat"
        destructive={false}
        loading={busy}
      />

      <ConfirmDialog
        open={expireOpen}
        onClose={() => setExpireOpen(false)}
        onConfirm={async () => {
          await simpleAction('/study/expire', 'Finished study bookings expired.');
          setExpireOpen(false);
        }}
        title="Expire finished bookings?"
        message="All sessions whose end time has passed will be marked expired and their seats freed."
        confirmLabel="Expire bookings"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
