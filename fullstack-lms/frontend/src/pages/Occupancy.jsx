import { useCallback, useEffect, useState } from 'react';
import { Activity, Armchair, Camera, CheckCircle2, Download, RefreshCw, Users } from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, Field, PageHeader, StatCard } from '../components/ui.jsx';
import { titleCase } from '../utils/format.js';

const EMPTY_SENSOR = { room_id: '', sensor_ref: '', occupant_count: '', is_estimate: true, notes: '' };
const EMPTY_CHECKIN = { booking_id: '', notes: '' };

function roomsOf(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.rooms || payload.rows || payload.items || [];
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function OccupancyBar({ room }) {
  const percent = room.capacity > 0 ? Math.min(100, Math.round((number(room.occupied) / number(room.capacity)) * 100)) : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold text-ink-500">{number(room.occupied)} occupied / {number(room.capacity)} seats</span>
        <span className="font-bold tabular-nums text-ink-700">{percent}%</span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        aria-label={`Occupancy for ${room.room_name || 'room'}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={`h-full rounded-full ${percent >= 85 ? 'bg-red-500' : percent >= 60 ? 'bg-accent-500' : 'bg-emerald-500'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export default function Occupancy() {
  const { isStaff, isMember } = useAuth();
  const { notify } = useToast();
  const [data, setData] = useState({ rooms: [], summary: { rooms: 0, occupied: 0, available: 0, estimated: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sensorOpen, setSensorOpen] = useState(false);
  const [sensor, setSensor] = useState(EMPTY_SENSOR);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkIn, setCheckIn] = useState(EMPTY_CHECKIN);
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const payload = unwrap(await api('/occupancy'));
      const rooms = roomsOf(payload);
      setData({
        rooms,
        summary: payload?.summary || {
          rooms: rooms.length,
          occupied: rooms.reduce((sum, room) => sum + number(room.occupied), 0),
          available: rooms.reduce((sum, room) => sum + number(room.available), 0),
          estimated: rooms.filter((room) => room.estimate).length
        }
      });
    } catch (requestError) {
      setError(requestError.message);
      if (!silent) setData({ rooms: [], summary: { rooms: 0, occupied: 0, available: 0, estimated: 0 } });
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const openSensor = (roomId) => {
    setSensor({ ...EMPTY_SENSOR, room_id: roomId ? String(roomId) : String(data.rooms[0]?.id ?? data.rooms[0]?.room_id ?? '') });
    setSensorOpen(true);
  };

  const saveSensor = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/occupancy/sensors', {
        method: 'POST',
        body: {
          room_id: Number(sensor.room_id),
          sensor_ref: sensor.sensor_ref.trim(),
          occupant_count: Number(sensor.occupant_count),
          is_estimate: sensor.is_estimate,
          notes: sensor.notes.trim() || undefined
        }
      });
      notify('Anonymous sensor reading recorded.', 'success');
      setSensorOpen(false);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const snapshot = async (roomId) => {
    try {
      await api('/occupancy/snapshots', { method: 'POST', body: { room_id: Number(roomId) } });
      notify('Aggregate snapshot saved.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const saveCheckIn = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/occupancy/check-in', {
        method: 'POST',
        body: { booking_id: Number(checkIn.booking_id), notes: checkIn.notes.trim() || undefined }
      });
      notify('Check-in recorded. Availability is an aggregate estimate.', 'success');
      setCheckInOpen(false);
      setCheckIn(EMPTY_CHECKIN);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (roomId) => {
    try {
      setDetail(unwrap(await api(`/occupancy/${roomId}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const exportCsv = async () => {
    try {
      await downloadCsv('/occupancy/report.csv', {}, `occupancy-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Spaces"
        title="Occupancy intelligence"
        description="Live study-area availability from voluntary check-ins and anonymous sensors. Counts are aggregate only — no member names or booking IDs are exposed."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={() => load()} disabled={loading}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
            {isStaff && (
              <>
                <button type="button" className="btn-secondary" onClick={exportCsv}>
                  <Download size={16} aria-hidden="true" /> CSV
                </button>
                <button type="button" className="btn-primary" onClick={() => openSensor()}>
                  <Camera size={16} aria-hidden="true" /> Sensor reading
                </button>
              </>
            )}
            {isMember && (
              <button type="button" className="btn-primary" onClick={() => setCheckInOpen(true)}>
                <CheckCircle2 size={16} aria-hidden="true" /> Check in
              </button>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active rooms" value={data.summary.rooms} icon={Armchair} tone="brand" />
        <StatCard label="Occupied" value={data.summary.occupied} icon={Users} tone="amber" hint="Aggregate count" />
        <StatCard label="Available" value={data.summary.available} icon={Activity} tone="green" />
        <StatCard label="Estimated" value={data.summary.estimated} icon={Camera} tone="blue" hint="Derived from check-ins" />
      </div>

      {error ? (
        <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={() => load()} /></div>
      ) : loading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((index) => <div key={index} className="surface-card h-44 animate-pulse bg-ink-50" />)}
        </div>
      ) : data.rooms.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {data.rooms.map((room) => {
            const roomId = room.room_id ?? room.id;
            return (
              <article key={roomId} className="surface-card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-bold text-ink-900">{room.room_name || room.name || `Room ${roomId}`}</h2>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {room.sensor_count || 0} sensor reading(s) · {room.checkin_count || 0} check-in(s)
                    </p>
                  </div>
                  <span className={`badge ${room.source === 'sensor' ? 'bg-sky-100 text-sky-800' : 'bg-brand-100 text-brand-800'}`}>
                    {room.source === 'sensor' ? 'Sensor' : 'Check-ins'}
                  </span>
                </div>
                <div className="mt-5"><OccupancyBar room={room} /></div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
                  <span className={`badge ${room.estimate ? 'bg-accent-100 text-accent-700' : 'bg-emerald-100 text-emerald-700'}`}>
                    {room.estimate ? 'Estimated availability' : 'Sensor-verified count'}
                  </span>
                  <button type="button" className="btn-ghost min-h-9 px-3" onClick={() => openDetail(roomId)}>Details</button>
                  {isStaff && (
                    <>
                      <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openSensor(roomId)}>Add reading</button>
                      <button type="button" className="btn-ghost min-h-9 px-3" onClick={() => snapshot(roomId)}>Snapshot</button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <EmptyState icon={Armchair} title="No active study rooms" description="Add study rooms and seats before tracking occupancy." />
        </div>
      )}

      <p className="mt-4 text-xs text-ink-500">
        Availability refreshes automatically every 30 seconds. Check-in counts are voluntary, so they are labelled as estimates.
      </p>

      <Modal open={sensorOpen} onClose={() => setSensorOpen(false)} title="Record sensor reading" description="Store an anonymous occupancy count. Sensor details are staff-only.">
        <form onSubmit={saveSensor} className="space-y-4">
          <Field label="Room" htmlFor="sensor-room" required>
            <select id="sensor-room" className="field-input" value={sensor.room_id} onChange={(event) => setSensor({ ...sensor, room_id: event.target.value })} required>
              <option value="">Select a room</option>
              {data.rooms.map((room) => (
                <option key={room.room_id ?? room.id} value={room.room_id ?? room.id}>{room.room_name || room.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Sensor reference" htmlFor="sensor-ref" required hint="A device label or anonymous identifier — never a member name.">
            <input id="sensor-ref" className="field-input" value={sensor.sensor_ref} onChange={(event) => setSensor({ ...sensor, sensor_ref: event.target.value })} maxLength={80} required />
          </Field>
          <Field label="Occupant count" htmlFor="sensor-count" required>
            <input id="sensor-count" type="number" min="0" max="10000" className="field-input" value={sensor.occupant_count} onChange={(event) => setSensor({ ...sensor, occupant_count: event.target.value })} required />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" className="h-4 w-4" checked={sensor.is_estimate} onChange={(event) => setSensor({ ...sensor, is_estimate: event.target.checked })} />
            This count is an estimate
          </label>
          <Field label="Notes" htmlFor="sensor-notes">
            <textarea id="sensor-notes" className="field-input" rows="3" value={sensor.notes} onChange={(event) => setSensor({ ...sensor, notes: event.target.value })} maxLength={300} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setSensorOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Save reading</button>
          </div>
        </form>
      </Modal>

      <Modal open={checkInOpen} onClose={() => setCheckInOpen(false)} title="Check in to a study seat" description="Use your existing study booking ID. Your name is not included in occupancy responses.">
        <form onSubmit={saveCheckIn} className="space-y-4">
          <Field label="Booking ID" htmlFor="checkin-booking" required>
            <input id="checkin-booking" type="number" min="1" className="field-input" value={checkIn.booking_id} onChange={(event) => setCheckIn({ ...checkIn, booking_id: event.target.value })} required />
          </Field>
          <Field label="Notes" htmlFor="checkin-notes">
            <textarea id="checkin-notes" className="field-input" rows="3" value={checkIn.notes} onChange={(event) => setCheckIn({ ...checkIn, notes: event.target.value })} maxLength={300} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCheckInOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>Check in</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.room_name ? `Occupancy — ${detail.room_name}` : 'Room occupancy'} description="Aggregate snapshot only.">
        {detail && (
          <dl className="grid grid-cols-2 gap-4 text-sm">
            {[
              ['Source', titleCase(detail.source || 'checkin')],
              ['Occupied', detail.occupied],
              ['Capacity', detail.capacity],
              ['Available', detail.available],
              ['Occupancy', `${detail.occupancy_rate || 0}%`],
              ['Estimate', detail.estimate ? 'Yes' : 'No']
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-ink-50 p-3">
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</dt>
                <dd className="mt-1 font-bold text-ink-900">{value ?? '—'}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  );
}
