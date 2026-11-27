import { accrueAllLateFines } from '../services/fine.service.js';
import { expireReadyReservations } from '../services/reservation.service.js';
import { pool } from '../db/pool.js';

try {
  const fines = await accrueAllLateFines();
  const reservations = await expireReadyReservations();
  console.log('Fine accrual:', fines);
  console.log('Reservation expiry:', reservations);
} catch (error) {
  console.error('Maintenance job failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
