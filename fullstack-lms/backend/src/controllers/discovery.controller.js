import { asyncHandler } from '../utils/async-handler.js';
import { notFound } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as discoveryModel from '../models/discovery.model.js';

function parseRules(value) {
  if (!value) return {};
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function stringList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function includesText(haystack, needle) {
  const value = String(haystack ?? '').toLowerCase();
  return value.includes(String(needle).toLowerCase());
}

export const moods = asyncHandler(async (req, res) => {
  const rows = await discoveryModel.listActiveMoods();
  sendSuccess(res, rows.map((row) => ({
    id: row.id,
    mood_key: row.mood_key,
    label: row.label,
    description: row.description,
    icon: row.icon,
    sort_order: row.sort_order,
    rules: parseRules(row.rules_json)
  })));
});

export const recommendations = asyncHandler(async (req, res) => {
  const moodKey = req.query.mood;
  const mood = await discoveryModel.findMoodByKey(moodKey);
  if (!mood) throw notFound(`Mood '${moodKey}' not found`);

  const rules = parseRules(mood.rules_json);
  const tags = stringList(rules.tags);
  const categories = stringList(rules.categories);
  const minPages = numberOrNull(rules.min_pages);
  const maxPages = numberOrNull(rules.max_pages);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

  const books = await discoveryModel.recommendBooks({ tags, categories, minPages, maxPages }, limit);
  const data = books.map((book) => {
    const matchedTags = tags.filter((tag) =>
      includesText(book.tags, tag) || includesText(book.description, tag) || includesText(book.title, tag)
    );
    const matchedCategories = categories.filter((category) => includesText(book.category_name, category));
    const reasons = [];
    if (matchedTags.length) reasons.push(`Matches: ${matchedTags.join(', ')}`);
    if (matchedCategories.length) reasons.push(`Category: ${matchedCategories.join(', ')}`);
    if (Number(book.available_copies) > 0) reasons.push('Available now');

    return { ...book, reason: reasons.join('; ') || 'Recommended for you' };
  });

  sendSuccess(res, data);
});
