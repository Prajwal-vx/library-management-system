import { withTransaction } from '../db/pool.js';
import * as syncModel from '../models/sync.model.js';

export async function getStatus(userId) {
  const received = await syncModel.countForUser(userId);
  return { serverTime: new Date().toISOString(), received };
}

export async function recordEvents({ userId, events }) {
  return withTransaction(async (connection) => {
    const stored = await syncModel.insertEvents(connection, userId, events);
    return { received: events.length, stored, duplicate: events.length - stored };
  });
}
