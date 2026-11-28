import { pool } from '../db/pool.js';
import { hashPassword } from '../utils/password.js';
import * as bookModel from '../models/book.model.js';

const seedPassword = process.env.SEED_PASSWORD;

if (!seedPassword || seedPassword.length < 12) {
  throw new Error('Set SEED_PASSWORD to a unique password of at least 12 characters before seeding.');
}

async function ensureUser({ name, email, studentId, role, password }) {
  const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length) return existing[0].id;
  const [result] = await pool.execute(
    `INSERT INTO users (name, email, student_id, password_hash, role, status)
     VALUES (?, ?, ?, ?, ?, 'active')`,
    [name, email, studentId || null, await hashPassword(password), role]
  );
  return result.insertId;
}

async function ensureMember(userId) {
  const [existing] = await pool.execute('SELECT id FROM members WHERE user_id = ?', [userId]);
  if (existing.length) return existing[0].id;
  const membershipNo = `MBR-${new Date().getUTCFullYear()}-${String(userId).padStart(6, '0')}`;
  const [result] = await pool.execute(
    'INSERT INTO members (user_id, membership_no, status) VALUES (?, ?, ?)',
    [userId, membershipNo, 'active']
  );
  return result.insertId;
}

async function ensureLookup(table, column, value, extraColumn, extraValue) {
  const [existing] = await pool.execute(`SELECT id FROM ${table} WHERE ${column} = ?`, [value]);
  if (existing.length) return existing[0].id;
  const [result] = extraColumn
    ? await pool.execute(`INSERT INTO ${table} (${column}, ${extraColumn}) VALUES (?, ?)`, [value, extraValue])
    : await pool.execute(`INSERT INTO ${table} (${column}) VALUES (?)`, [value]);
  return result.insertId;
}

async function ensureBook({
  title, author, isbn, categoryId, publisherId, shelfId, shelfLocation,
  shelfRow, shelfLevel, pages, price, tags, description, readingLevel, copies
}) {
  const [existing] = await pool.execute('SELECT id FROM books WHERE isbn = ?', [isbn]);
  let bookId = existing[0]?.id;
  if (!bookId) {
    const [result] = await pool.execute(
      `INSERT INTO books (title, author, isbn, category_id, publisher_id, shelf_id,
                          shelf_location, total_copies, available_copies)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [title, author, isbn, categoryId, publisherId, shelfId, shelfLocation, copies]
    );
    bookId = result.insertId;
  }

  await pool.execute(
    `UPDATE books
        SET shelf_row = ?, shelf_level = ?, pages = ?, price = ?, tags = ?,
            description = ?, reading_level = ?, language = 'English'
      WHERE id = ?`,
    [shelfRow || null, shelfLevel || null, pages || null, price || null,
      tags || null, description || null, readingLevel || null, bookId]
  );

  const [copyRows] = await pool.execute('SELECT id FROM book_copies WHERE book_id = ?', [bookId]);
  if (!copyRows.length) {
    const barcodes = Array.from({ length: copies }, (_, index) =>
      `SEED-${isbn.replace(/[^0-9]/g, '').slice(-6)}-${String(index + 1).padStart(3, '0')}`
    );
    await bookModel.insertCopies(pool, bookId, barcodes);
  }
  return bookId;
}

async function ensureShelfLocation(id, { floor, zone, aisle, mapRow, mapCol, description }) {
  await pool.execute(
    `UPDATE shelves
        SET floor = ?, zone = ?, aisle = ?, map_row = ?, map_col = ?, description = ?
      WHERE id = ?`,
    [floor, zone, aisle, mapRow, mapCol, description, id]
  );
}

async function ensurePreference(userId) {
  await pool.execute(
    `INSERT INTO user_preferences (user_id, theme, language) VALUES (?, 'light', 'en')
      ON DUPLICATE KEY UPDATE updated_at = updated_at`,
    [userId]
  );
}

async function ensureStreak(memberId) {
  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const isoDay = monday.toISOString().slice(0, 10);
  await pool.execute(
    `INSERT INTO reading_streaks (member_id, current_weeks, longest_weeks, total_active_weeks, last_active_week)
     VALUES (?, 4, 6, 11, ?)
      ON DUPLICATE KEY UPDATE current_weeks = GREATEST(current_weeks, 4), longest_weeks = GREATEST(longest_weeks, 6)`,
    [memberId, isoDay]
  );
  await pool.execute(
    `INSERT IGNORE INTO member_badges (member_id, badge_id)
     SELECT ?, id FROM badges WHERE badge_key IN ('first_week', 'bookworm', 'always_on_time')`,
    [memberId]
  );
}

async function ensureWishlist(memberId, bookId) {
  await pool.execute(
    'INSERT IGNORE INTO wishlists (member_id, book_id) VALUES (?, ?)',
    [memberId, bookId]
  );
}

async function ensureReadingList(createdByUserId, bookIds) {
  const [existing] = await pool.execute(
    'SELECT id FROM reading_lists WHERE title = ?',
    ['Semester 3 Must-Reads']
  );
  let listId = existing[0]?.id;
  if (!listId) {
    const [result] = await pool.execute(
      `INSERT INTO reading_lists (title, description, list_type, status, created_by_user_id)
       VALUES (?, ?, 'course_pack', 'active', ?)`,
      ['Semester 3 Must-Reads', 'Core texts for semester three, curated by the library.', createdByUserId]
    );
    listId = result.insertId;
  }
  for (const [index, bookId] of bookIds.entries()) {
    await pool.execute(
      `INSERT IGNORE INTO reading_list_items (list_id, book_id, sort_order, is_required)
       VALUES (?, ?, ?, TRUE)`,
      [listId, bookId, index + 1]
    );
  }
}

async function ensureCommunityBook(memberId) {
  const [existing] = await pool.execute(
    'SELECT id FROM community_books WHERE title = ?',
    ['The Little Book of Calm']
  );
  if (existing.length) return;
  await pool.execute(
    `INSERT INTO community_books
       (member_id, title, author, condition_grade, listing_type, description, status, decided_at)
     VALUES (?, ?, ?, 'good', 'donation', ?, 'approved', NOW())`,
    [memberId, 'The Little Book of Calm', 'Henry James', 'A gently used copy donated to the library shelves.']
  );
}

async function ensureDemoLoans(memberId, bookId, issuedByUserId) {
  const [copies] = await pool.execute(
    'SELECT id FROM book_copies WHERE book_id = ? ORDER BY id ASC LIMIT 2',
    [bookId]
  );
  if (copies.length < 2) return;

  const [active] = await pool.execute(
    'SELECT id FROM loans WHERE notes = ? LIMIT 1',
    ['Seed demo active loan']
  );
  if (!active.length) {
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await pool.execute(
      `INSERT INTO loans (member_id, book_id, copy_id, due_at, issued_by_user_id, status, notes)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
      [memberId, bookId, copies[0].id, due, issuedByUserId, 'Seed demo active loan']
    );
    await pool.execute("UPDATE book_copies SET status = 'issued' WHERE id = ?", [copies[0].id]);
    for (const offset of [3, 1, 0]) {
      const scheduled = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
      await pool.execute(
        `INSERT IGNORE INTO due_reminders (loan_id, member_id, offset_days, scheduled_for, status)
         VALUES (?, ?, ?, ?, 'pending')`,
        [result.insertId, memberId, offset, scheduled]
      );
    }
  }

  const [history] = await pool.execute(
    'SELECT id FROM loans WHERE notes = ? LIMIT 1',
    ['Seed reading history']
  );
  if (!history.length) {
    const issued = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const returned = new Date(Date.now() - 27 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const due = new Date(Date.now() - 26 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const [result] = await pool.execute(
      `INSERT INTO loans (member_id, book_id, copy_id, issued_at, due_at, returned_at, status,
                          return_condition, issue_condition, return_condition_grade, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'returned', 'good', 'good', 'good', ?)`,
      [memberId, bookId, copies[1].id, issued, due, returned, 'Seed reading history']
    );
    await pool.execute("UPDATE book_copies SET status = 'available' WHERE id = ?", [copies[1].id]);
    await pool.execute(
      `INSERT IGNORE INTO book_reviews (book_id, member_id, loan_id, rating, title, body, status)
       VALUES (?, ?, ?, 5, ?, ?, 'published')`,
      [bookId, memberId, result.insertId, 'A book worth keeping', 'Clear, thoughtful and genuinely useful. I finished it in a weekend.']
    );
  }
}

async function ensureChallenge(createdByUserId) {
  const [existing] = await pool.execute('SELECT id FROM reading_challenges WHERE title = ?', ['30-Day Reader Sprint']);
  if (existing.length) return;
  await pool.execute(
    `INSERT INTO reading_challenges
       (title, description, goal_books, duration_days, start_date, end_date, reward, status, created_by_user_id)
     VALUES (?, ?, ?, ?, CURRENT_DATE, DATE_ADD(CURRENT_DATE, INTERVAL 30 DAY), ?, 'active', ?)`,
    [
      '30-Day Reader Sprint',
      'Read five books in thirty days and earn a Shelfwise certificate.',
      5, 30, 'Certificate of reading achievement', createdByUserId
    ]
  );
}

async function ensureNotice(createdByUserId) {
  const [existing] = await pool.execute('SELECT id FROM notices WHERE title = ?', ['Welcome to Shelfwise']);
  if (existing.length) return;
  await pool.execute(
    `INSERT INTO notices (title, body, type, pinned, status, published_at, created_by_user_id)
     VALUES (?, ?, 'announcement', TRUE, 'published', NOW(), ?)`,
    [
      'Welcome to Shelfwise',
      'Explore the shelf locator, mood finder, digital card, and reading challenges from your library workspace.',
      createdByUserId
    ]
  );
}

try {
  const adminUserId = await ensureUser({ name: 'Alice Admin', email: 'admin@wcbt.edu', role: 'admin', password: seedPassword });
  await ensureUser({ name: 'Larry Librarian', email: 'librarian@wcbt.edu', role: 'librarian', password: seedPassword });
  const facultyUserId = await ensureUser({
    name: 'Fatima Faculty', email: 'faculty@wcbt.edu', studentId: 'FAC-1001', role: 'faculty', password: seedPassword
  });
  const memberUserId = await ensureUser({
    name: 'Maya Member', email: 'member@wcbt.edu', studentId: 'WCBT-1001', role: 'member', password: seedPassword
  });
  const facultyMemberId = await ensureMember(facultyUserId);
  const memberId = await ensureMember(memberUserId);

  const fiction = await ensureLookup('categories', 'name', 'Fiction');
  const technology = await ensureLookup('categories', 'name', 'Technology');
  const history = await ensureLookup('categories', 'name', 'History');
  const psychology = await ensureLookup('categories', 'name', 'Psychology');
  const pearson = await ensureLookup('publishers', 'name', 'Pearson');
  const penguin = await ensureLookup('publishers', 'name', 'Penguin Random House');
  const shelfA = await ensureLookup('shelves', 'name', 'Shelf A', 'code', 'A');
  const shelfB = await ensureLookup('shelves', 'name', 'Shelf B', 'code', 'B');
  const shelfC = await ensureLookup('shelves', 'name', 'Shelf C', 'code', 'C');
  const shelfD = await ensureLookup('shelves', 'name', 'Shelf D', 'code', 'D');

  await ensureShelfLocation(shelfA, { floor: 'Ground', zone: 'Main', aisle: 'A', mapRow: 2, mapCol: 2, description: 'Technology and reference' });
  await ensureShelfLocation(shelfB, { floor: 'Ground', zone: 'Main', aisle: 'B', mapRow: 2, mapCol: 5, description: 'Fiction and literature' });
  await ensureShelfLocation(shelfC, { floor: 'Ground', zone: 'Quiet', aisle: 'C', mapRow: 5, mapCol: 2, description: 'Study and calm reads' });
  await ensureShelfLocation(shelfD, { floor: 'Ground', zone: 'Quiet', aisle: 'D', mapRow: 5, mapCol: 5, description: 'History and ideas' });

  const cleanCodeId = await ensureBook({
    title: 'Clean Code', author: 'Robert C. Martin', isbn: '9780132350884',
    categoryId: technology, publisherId: pearson, shelfId: shelfA, shelfLocation: 'A-03',
    shelfRow: 'Row 3', shelfLevel: 'Level 2', pages: 464, price: 42.00,
    tags: 'learning, focus, technology, practice', description: 'A practical guide to readable, maintainable software.',
    readingLevel: 'standard', copies: 3
  });
  const mockingbirdId = await ensureBook({
    title: 'To Kill a Mockingbird', author: 'Harper Lee', isbn: '9780061120084',
    categoryId: fiction, publisherId: penguin, shelfId: shelfB, shelfLocation: 'B-12',
    shelfRow: 'Row 1', shelfLevel: 'Level 1', pages: 281, price: 18.50,
    tags: 'fiction, empathy, classic, short', description: 'A timeless story of justice and compassion.',
    readingLevel: 'standard', copies: 2
  });
  const oscarWaoId = await ensureBook({
    title: 'The Brief Wondrous Life of Oscar Wao', author: 'Junot Díaz', isbn: '9780143114963',
    categoryId: fiction, publisherId: penguin, shelfId: shelfB, shelfLocation: 'B-14',
    shelfRow: 'Row 2', shelfLevel: 'Level 3', pages: 352, price: 20.00,
    tags: 'fiction, adventure, family, culture', description: 'A lively, genre-blending family story.',
    readingLevel: 'advanced', copies: 1
  });
  const historyId = await ensureBook({
    title: 'A Short History of Nearly Everything', author: 'Bill Bryson', isbn: '9780767927543',
    categoryId: history, publisherId: penguin, shelfId: shelfD, shelfLocation: 'D-08',
    shelfRow: 'Row 4', shelfLevel: 'Level 1', pages: 544, price: 24.00,
    tags: 'science, history, learning, ideas', description: 'An accessible tour through science and the world.',
    readingLevel: 'standard', copies: 2
  });
  const workbookId = await ensureBook({
    title: 'The Anxiety and Phobia Workbook', author: 'Edmund J. Bourne', isbn: '9781626239792',
    categoryId: psychology, publisherId: penguin, shelfId: shelfC, shelfLocation: 'C-05',
    shelfRow: 'Row 2', shelfLevel: 'Level 2', pages: 480, price: 27.00,
    tags: 'calm, mindfulness, study, self-help', description: 'Practical exercises for managing exam stress and anxiety.',
    readingLevel: 'easy', copies: 2
  });

  await ensureChallenge(adminUserId);
  await ensureNotice(adminUserId);
  await ensurePreference(adminUserId);
  await ensurePreference(facultyUserId);
  await ensurePreference(memberUserId);
  await ensureStreak(memberId);
  await ensureWishlist(memberId, oscarWaoId);
  await ensureWishlist(memberId, historyId);
  await ensureReadingList(adminUserId, [cleanCodeId, mockingbirdId, historyId]);
  await ensureCommunityBook(memberId);
  await ensureDemoLoans(memberId, cleanCodeId, adminUserId);

  console.log('Seed complete.');
  console.log('Seed account passwords were supplied through SEED_PASSWORD.');
} catch (error) {
  console.error('Seed failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
