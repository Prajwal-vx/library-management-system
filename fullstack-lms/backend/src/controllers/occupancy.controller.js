import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, sendSuccess } from '../utils/response.js';
import { toCsv } from '../utils/csv.js';
import * as occupancyService from '../services/occupancy.service.js';

export const overview = asyncHandler(async (req, res) => {
  const rooms = await occupancyService.currentSummaries();
  const summary = rooms.reduce((acc, room) => ({
    rooms: acc.rooms + 1,
    occupied: acc.occupied + room.occupied,
    available: acc.available + room.available,
    estimated: acc.estimated + (room.estimate ? 1 : 0)
  }), { rooms: 0, occupied: 0, available: 0, estimated: 0 });
  sendSuccess(res, { rooms, summary, disclosure: 'Aggregate counts only. No member names or booking IDs are exposed.' });
});

export const room = asyncHandler(async (req, res) => {
  sendSuccess(res, await occupancyService.roomSummary(req.params.roomId));
});

export const checkIn = asyncHandler(async (req, res) => {
  const result = await occupancyService.checkIn({
    bookingId: req.body.booking_id,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const recordSensor = asyncHandler(async (req, res) => {
  const reading = await occupancyService.recordSensor({
    roomId: req.body.room_id,
    sensorRef: req.body.sensor_ref,
    occupantCount: req.body.occupant_count,
    isEstimate: req.body.is_estimate !== false,
    recordedAt: req.body.recorded_at || null,
    notes: req.body.notes || null,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, reading, 201);
});

export const createSnapshot = asyncHandler(async (req, res) => {
  const snapshot = await occupancyService.createSnapshot({
    roomId: req.body.room_id,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, snapshot, 201);
});

export const reportCsv = asyncHandler(async (req, res) => {
  const { rows, pagination } = await occupancyService.snapshots({
    room_id: req.query.room_id,
    source: req.query.source,
    page: req.query.page,
    limit: req.query.limit
  });
  const csv = toCsv(rows, [
    { label: 'Snapshot ID', key: 'id' },
    { label: 'Room ID', key: 'room_id' },
    { label: 'Source', key: 'source' },
    { label: 'Occupied', key: 'occupied' },
    { label: 'Capacity', key: 'capacity' },
    { label: 'Available', key: 'available' },
    { label: 'Occupancy %', key: 'occupancy_rate' },
    { label: 'Estimate', value: (row) => (row.estimate ? 'true' : 'false') },
    { label: 'Check-ins', key: 'checkin_count' },
    { label: 'Sensor readings', key: 'sensor_count' },
    { label: 'Captured at', key: 'captured_at' }
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="occupancy-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  res.setHeader('X-Total-Count', String(pagination.total));
  res.send(csv);
});
