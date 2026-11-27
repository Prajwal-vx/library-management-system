import { withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import * as heatmapModel from '../models/heatmap.model.js';

function decorate(row, type) {
  const loans = Number(row.loans_30d || 0);
  const reservations = Number(row.reservations_active || 0);
  const wishlists = Number(row.wishlists || 0);
  return {
    type,
    id: type === 'category' ? row.category_id : row.book_id,
    category_id: row.category_id || null,
    book_id: row.book_id || null,
    label: row.label,
    author: row.author || null,
    category: row.category || null,
    loans_30d: loans,
    active_reservations: reservations,
    wishlists,
    demand_score: loans * 2 + reservations * 5 + wishlists * 3,
    suggested_extra_copies: reservations >= 3 ? 2 : reservations >= 1 ? 1 : 0
  };
}

const byDemand = (a, b) => b.demand_score - a.demand_score || String(a.label).localeCompare(String(b.label));

export async function getHeatmap(filters = {}) {
  const [categoryRows, bookRows] = await Promise.all([
    heatmapModel.categoryDemand(filters),
    heatmapModel.bookDemand(filters)
  ]);
  const limit = Math.min(50, Math.max(1, Number.parseInt(filters.limit, 10) || 20));
  return {
    categories: categoryRows.map((row) => decorate(row, 'category')).sort(byDemand).slice(0, limit),
    books: bookRows.map((row) => decorate(row, 'book')).sort(byDemand).slice(0, limit)
  };
}

export function snapshot(filters = {}, userId = null, ip = null) {
  return withTransaction(async (connection) => {
    const categoryRows = await heatmapModel.categoryDemand(filters, connection);
    const bookRows = await heatmapModel.bookDemand(filters, connection);
    const rows = [
      ...categoryRows.map((row) => decorate(row, 'category')),
      ...bookRows.map((row) => decorate(row, 'book'))
    ];
    const snapshotKey = new Date().toISOString().slice(0, 10);

    for (const row of rows) {
      const snapshot = { ...row, snapshotKey };
      await heatmapModel.deleteSnapshot(connection, snapshot);
      await heatmapModel.insertSnapshot(connection, snapshot);
    }

    await logAudit({
      connection,
      userId,
      action: 'HEATMAP_SNAPSHOT_CREATED',
      entityType: 'heatmap_snapshot',
      details: { snapshotKey, count: rows.length },
      ip
    });
    return { snapshot_key: snapshotKey, count: rows.length };
  });
}
