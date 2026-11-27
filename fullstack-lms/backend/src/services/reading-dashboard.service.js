import { withTransaction } from '../db/pool.js';
import { badRequest } from '../utils/errors.js';
import { buildSimplePdf } from './pdf.service.js';
import * as readingDashboardModel from '../models/reading-dashboard.model.js';

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export async function getReport(memberId, year) {
  if (!memberId) throw badRequest('Member profile required');
  const safeYear = Number(year);
  const start = `${safeYear}-01-01 00:00:00`;
  const end = `${safeYear + 1}-01-01 00:00:00`;
  const rows = await readingDashboardModel.returnedLoansForYear(memberId, start, end);

  const monthly = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, count: 0 }));
  const genreCounts = new Map();
  const ratings = [];
  let pagesRead = 0;
  let onTime = 0;

  for (const row of rows) {
    const month = Number.parseInt(String(row.returned_at).slice(5, 7), 10);
    if (month >= 1 && month <= 12) monthly[month - 1].count += 1;

    const category = row.category || 'Uncategorized';
    genreCounts.set(category, (genreCounts.get(category) || 0) + 1);
    pagesRead += Number(row.pages || 0);
    if (Number(row.on_time)) onTime += 1;
    if (row.rating !== null && row.rating !== undefined) ratings.push(Number(row.rating));
  }

  const genres = [...genreCounts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  const summary = {
    books_read: rows.length,
    pages_read: pagesRead,
    favorite_genre: genres[0]?.category || null,
    avg_rating: ratings.length ? round2(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) : 0,
    on_time_rate: rows.length ? round2((onTime / rows.length) * 100) : 0
  };

  const books = rows.map((row) => ({
    loan_id: row.loan_id,
    book_id: row.book_id,
    title: row.title,
    author: row.author,
    category: row.category || 'Uncategorized',
    pages: Number(row.pages || 0),
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    returned_at: row.returned_at,
    on_time: Boolean(Number(row.on_time))
  }));

  return { year: safeYear, summary, monthly, genres, books };
}

export async function getPdfReport(memberId, year) {
  const report = await getReport(memberId, year);
  const lines = [
    `Books read: ${report.summary.books_read}`,
    `Pages read: ${report.summary.pages_read}`,
    `Favorite genre: ${report.summary.favorite_genre || 'n/a'}`,
    `Average rating: ${report.summary.avg_rating}`,
    `On-time returns: ${report.summary.on_time_rate}%`,
    '',
    'Monthly counts'
  ];
  report.monthly.forEach((entry) => lines.push(`  Month ${entry.month}: ${entry.count}`));
  lines.push('', 'Genres');
  report.genres.forEach((entry) => lines.push(`  ${entry.category}: ${entry.count}`));
  lines.push('', 'Books');
  report.books.forEach((book, index) => {
    lines.push(
      `  ${index + 1}. ${book.title} - ${book.author} (${book.category}) ` +
      `- ${book.pages} pages - rating ${book.rating ?? 'n/a'}`
    );
  });

  const buffer = buildSimplePdf(lines, `Reading Report ${report.year}`);
  await withTransaction((connection) =>
    readingDashboardModel.recordExport(connection, memberId, report.year, 'pdf')
  );
  return { buffer, filename: `reading-report-${report.year}.pdf` };
}
