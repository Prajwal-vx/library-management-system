import { pool, query, queryOne } from '../db/pool.js';

const SOURCE_SELECT = `rs.id, rs.project_id, rs.owner_user_id, rs.book_id, rs.source_type,
  rs.title, rs.authors, rs.publication_year, rs.publisher, rs.journal, rs.volume, rs.issue,
  rs.pages, rs.doi, rs.url, rs.accessed_at, rs.metadata_source, rs.metadata_verified,
  rs.verified_fields, rs.verified_by_user_id, rs.verified_at, rs.status,
  rs.created_at, rs.updated_at, rp.title AS project_title`;

const SOURCE_FROM = 'FROM research_sources rs JOIN research_projects rp ON rp.id = rs.project_id';

export function listProjects(userId, connection = pool) {
  return connection.execute(
    `SELECT id, user_id, title, description, status, created_at, updated_at,
            (SELECT COUNT(*) FROM research_sources s WHERE s.project_id = p.id) AS source_count,
            (SELECT COUNT(*) FROM research_notes n WHERE n.project_id = p.id) AS note_count
       FROM research_projects p
      WHERE p.user_id = ?
      ORDER BY p.updated_at DESC, p.id DESC`,
    [userId]
  ).then(([rows]) => rows);
}

export function findProject(id, userId, connection = pool) {
  return connection.execute(
    'SELECT id, user_id, title, description, status, created_at FROM research_projects WHERE id = ? AND user_id = ? LIMIT 1',
    [id, userId]
  ).then(([rows]) => rows[0] || null);
}

export function findAnyProject(id, connection = pool) {
  return connection.execute(
    'SELECT id, user_id, title, status FROM research_projects WHERE id = ? LIMIT 1',
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function createProject(connection, data) {
  return connection.execute(
    'INSERT INTO research_projects (user_id, title, description, status) VALUES (?, ?, ?, ?)',
    [data.userId, data.title, data.description || null, data.status || 'active']
  ).then(([result]) => result.insertId);
}

export async function listSources(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.owner_user_id) {
    where.push('rs.owner_user_id = ?');
    params.push(filters.owner_user_id);
  }
  if (filters.project_id) {
    where.push('rs.project_id = ?');
    params.push(filters.project_id);
  }
  if (filters.verified === 'true' || filters.verified === true) {
    where.push('rs.metadata_verified = TRUE');
  }
  if (filters.verified === 'false' || filters.verified === false) {
    where.push('rs.metadata_verified = FALSE');
  }
  if (filters.status) {
    where.push('rs.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(rs.title LIKE ? OR rs.authors LIKE ?)');
    params.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await query(
    `SELECT ${SOURCE_SELECT} ${SOURCE_FROM} ${clause}
      ORDER BY rs.updated_at DESC, rs.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  const row = await queryOne(`SELECT COUNT(*) AS total ${SOURCE_FROM} ${clause}`, params);
  return { rows, total: Number(row?.total || 0) };
}

export function findSource(id, connection = pool) {
  return connection.execute(`SELECT ${SOURCE_SELECT} ${SOURCE_FROM} WHERE rs.id = ? LIMIT 1`, [id])
    .then(([rows]) => rows[0] || null);
}

export function findBookMetadata(bookId, connection = pool) {
  return connection.execute(
    `SELECT b.id, b.title, b.author AS authors, p.name AS publisher
       FROM books b LEFT JOIN publishers p ON p.id = b.publisher_id
      WHERE b.id = ? AND b.is_active = TRUE LIMIT 1`,
    [bookId]
  ).then(([rows]) => rows[0] || null);
}

export function createSource(connection, data) {
  return connection.execute(
    `INSERT INTO research_sources
       (project_id, owner_user_id, book_id, source_type, title, authors, publication_year,
        publisher, journal, volume, issue, pages, doi, url, accessed_at,
        metadata_source, metadata_verified, verified_fields, verified_by_user_id, verified_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.projectId,
      data.ownerId,
      data.bookId || null,
      data.sourceType || 'book',
      data.title || null,
      data.authors || null,
      data.year || null,
      data.publisher || null,
      data.journal || null,
      data.volume || null,
      data.issue || null,
      data.pages || null,
      data.doi || null,
      data.url || null,
      data.accessedAt || null,
      data.metadataSource || null,
      data.metadataVerified ? 1 : 0,
      data.verifiedFields ? JSON.stringify(data.verifiedFields) : null,
      data.verifiedBy || null,
      data.verifiedAt || null,
      data.status || 'active'
    ]
  ).then(([result]) => result.insertId);
}

export function verifySource(connection, id, data) {
  return connection.execute(
    `UPDATE research_sources
        SET metadata_verified = TRUE, verified_fields = ?, metadata_source = ?,
            verified_by_user_id = ?, verified_at = NOW()
      WHERE id = ?`,
    [JSON.stringify(data.verifiedFields), data.metadataSource || null, data.verifiedBy, id]
  ).then(([result]) => result.affectedRows > 0);
}

export function listNotes(filters = {}, connection = pool) {
  const where = [];
  const params = [];
  if (filters.user_id) {
    where.push('n.user_id = ?');
    params.push(filters.user_id);
  }
  if (filters.project_id) {
    where.push('n.project_id = ?');
    params.push(filters.project_id);
  }
  if (filters.source_id) {
    where.push('n.source_id = ?');
    params.push(filters.source_id);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return connection.execute(
    `SELECT n.id, n.project_id, n.source_id, n.user_id, n.title, n.body, n.created_at, n.updated_at,
            s.title AS source_title, s.metadata_verified AS source_verified
       FROM research_notes n
       LEFT JOIN research_sources s ON s.id = n.source_id
       ${clause}
      ORDER BY n.updated_at DESC, n.id DESC LIMIT 100`,
    params
  ).then(([rows]) => rows);
}

export function createNote(connection, data) {
  return connection.execute(
    'INSERT INTO research_notes (project_id, source_id, user_id, title, body) VALUES (?, ?, ?, ?, ?)',
    [data.projectId, data.sourceId || null, data.userId, data.title || null, data.body]
  ).then(([result]) => result.insertId);
}

export function findNoteProject(noteId, connection = pool) {
  return connection.execute('SELECT id, project_id, user_id FROM research_notes WHERE id = ? LIMIT 1', [noteId])
    .then(([rows]) => rows[0] || null);
}

export function listBookmarks(userId, connection = pool) {
  return connection.execute(
    `SELECT rb.id, rb.source_id, rb.book_id, rb.title, rb.url, rb.metadata_verified, rb.created_at,
            s.title AS source_title, b.title AS book_title, b.author AS book_author
       FROM research_bookmarks rb
       LEFT JOIN research_sources s ON s.id = rb.source_id
       LEFT JOIN books b ON b.id = rb.book_id
      WHERE rb.user_id = ?
      ORDER BY rb.created_at DESC, rb.id DESC LIMIT 100`,
    [userId]
  ).then(([rows]) => rows);
}

export function findBookmarkForSource(userId, sourceId, connection = pool) {
  return connection.execute(
    'SELECT id FROM research_bookmarks WHERE user_id = ? AND source_id = ? LIMIT 1',
    [userId, sourceId]
  ).then(([rows]) => rows[0] || null);
}

export function findBookmarkForBook(userId, bookId, connection = pool) {
  return connection.execute(
    'SELECT id FROM research_bookmarks WHERE user_id = ? AND book_id = ? LIMIT 1',
    [userId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export function createBookmark(connection, data) {
  return connection.execute(
    `INSERT INTO research_bookmarks (user_id, source_id, book_id, title, url, metadata_verified)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.userId, data.sourceId || null, data.bookId || null, data.title || null, data.url || null, data.metadataVerified ? 1 : 0]
  ).then(([result]) => result.insertId);
}
