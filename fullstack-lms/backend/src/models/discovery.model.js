import { query, queryOne } from '../db/pool.js';

const MOOD_SELECT = `id, mood_key, label, description, icon, rules_json, sort_order`;

export function listActiveMoods() {
  return query(
    `SELECT ${MOOD_SELECT} FROM mood_profiles WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
  );
}

export function findMoodByKey(moodKey) {
  return queryOne(
    `SELECT ${MOOD_SELECT}
       FROM mood_profiles
      WHERE is_active = 1 AND (mood_key = ? OR LOWER(label) = LOWER(?))
      ORDER BY CASE WHEN mood_key = ? THEN 0 ELSE 1 END, sort_order ASC, id ASC
      LIMIT 1`,
    [moodKey, moodKey, moodKey]
  );
}

/**
 * Score books from parsed mood rules. All user/rule supplied text is bound as a
 * LIKE parameter; nothing is interpolated into the SQL string.
 */
export function recommendBooks({ tags = [], categories = [], minPages = null, maxPages = null } = {}, limit = 10) {
  const scoreParts = [];
  const params = [];

  for (const tag of tags) {
    const like = `%${tag}%`;
    scoreParts.push('(CASE WHEN b.tags LIKE ? OR b.description LIKE ? OR b.title LIKE ? THEN 3 ELSE 0 END)');
    params.push(like, like, like);
  }
  for (const category of categories) {
    scoreParts.push('(CASE WHEN c.name LIKE ? THEN 2 ELSE 0 END)');
    params.push(`%${category}%`);
  }
  scoreParts.push('(CASE WHEN b.available_copies > 0 THEN 1 ELSE 0 END)');

  const where = ['b.is_active = 1'];
  if (minPages !== null) {
    where.push('b.pages >= ?');
    params.push(minPages);
  }
  if (maxPages !== null) {
    where.push('b.pages <= ?');
    params.push(maxPages);
  }

  const scoreSql = scoreParts.join('\n        + ');
  params.push(limit);

  return query(
    `SELECT b.id, b.title, b.author, b.isbn, b.cover_image_url, b.pages, b.tags, b.description,
            b.available_copies, b.total_copies, b.reading_level,
            c.name AS category_name,
            (${scoreSql}) AS score
       FROM books b
       LEFT JOIN categories c ON c.id = b.category_id
      WHERE ${where.join(' AND ')}
     HAVING score > 0
      ORDER BY score DESC, b.available_copies DESC, b.title ASC, b.id ASC
      LIMIT ?`,
    params
  );
}
