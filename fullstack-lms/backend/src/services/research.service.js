import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { isStaffRole } from '../middleware/roles.js';
import { buildCitation, CITATION_STYLES, validateCitationMetadata } from '../utils/citations.js';
import * as researchModel from '../models/research.model.js';

export { buildCitation, CITATION_STYLES, validateCitationMetadata };

const VERIFIABLE_FIELDS = [
  'title', 'authors', 'publication_year', 'publisher', 'journal', 'volume', 'issue',
  'pages', 'doi', 'url', 'accessed_at'
];

function parseVerifiedFields(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function citationInput(row) {
  return {
    ...row,
    verified_fields: parseVerifiedFields(row?.verified_fields),
    publication_year: row?.publication_year ?? null
  };
}

function assertProjectOwner(project, user) {
  if (!project) throw notFound('Research project not found');
  if (project.user_id !== user.id) throw forbidden('This project belongs to another user');
}

function assertSourceAccess(source, user) {
  if (!source) throw notFound('Research source not found');
  if (source.owner_user_id !== user.id && !isStaffRole(user.role)) {
    throw forbidden('This source belongs to another user');
  }
}

export function listProjects(userId) {
  return researchModel.listProjects(userId);
}

export function createProject({ title, description, status, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await researchModel.createProject(connection, { title, description, status, userId });
    await logAudit({
      connection,
      userId,
      action: 'RESEARCH_PROJECT_CREATED',
      entityType: 'research_project',
      entityId: id,
      details: { title },
      ip
    });
    return researchModel.findProject(id, userId, connection);
  });
}

export async function listSources(filters, user, pagination) {
  const safeFilters = {
    status: filters.status,
    verified: filters.verified,
    q: filters.q
  };
  const canSeeAll = Boolean(filters.all) && isStaffRole(user.role);
  if (!canSeeAll) {
    safeFilters.owner_user_id = user.id;
    if (filters.project_id) {
      assertProjectOwner(await researchModel.findProject(filters.project_id, user.id), user);
      safeFilters.project_id = filters.project_id;
    }
  } else if (filters.project_id) {
    safeFilters.project_id = filters.project_id;
  }
  return researchModel.listSources(safeFilters, pagination);
}

export function createSource(data, user, ip = null) {
  return withTransaction(async (connection) => {
    const project = await researchModel.findProject(data.projectId, user.id, connection);
    assertProjectOwner(project, user);

    if (data.bookId) {
      if (data.title || data.authors || data.year || data.publisher || data.pages || data.doi || data.url) {
        throw badRequest('Catalog sources cannot be overridden with user-entered bibliographic fields');
      }
      const book = await researchModel.findBookMetadata(data.bookId, connection);
      if (!book) throw notFound('Active book not found');
      const verifiedFields = ['title', 'authors', 'publisher'].filter((field) =>
        Boolean(book[field]) || (field === 'publisher' && Boolean(book.publisher))
      );
      // The catalogue has no publication year or page range: leave them null, never infer them.
      const id = await researchModel.createSource(connection, {
        projectId: data.projectId,
        ownerId: user.id,
        bookId: data.bookId,
        sourceType: 'book',
        title: book.title,
        authors: book.authors,
        publisher: book.publisher || null,
        metadataSource: `catalog:books:${data.bookId}`,
        metadataVerified: true,
        verifiedFields: verifiedFields.filter((field) => Boolean(book[field])),
        verifiedBy: user.id,
        verifiedAt: new Date(),
        status: 'active'
      });
      await logAudit({
        connection,
        userId: user.id,
        action: 'RESEARCH_SOURCE_CREATED_FROM_CATALOG',
        entityType: 'research_source',
        entityId: id,
        details: { projectId: data.projectId, bookId: data.bookId, verifiedFields },
        ip
      });
      return researchModel.findSource(id, connection);
    }

    const id = await researchModel.createSource(connection, {
      projectId: data.projectId,
      ownerId: user.id,
      sourceType: data.sourceType || 'other',
      title: data.title,
      authors: data.authors,
      year: data.year,
      publisher: data.publisher,
      journal: data.journal,
      volume: data.volume,
      issue: data.issue,
      pages: data.pages,
      doi: data.doi,
      url: data.url,
      accessedAt: data.accessedAt,
      metadataSource: data.metadataSource,
      // User-entered metadata always starts unverified, regardless of client input.
      metadataVerified: false,
      status: 'active'
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'RESEARCH_SOURCE_CREATED',
      entityType: 'research_source',
      entityId: id,
      details: { projectId: data.projectId, metadataVerified: false },
      ip
    });
    return researchModel.findSource(id, connection);
  });
}

export function verifySource({ sourceId, verifiedFields, metadataSource }, user, ip = null) {
  if (!Array.isArray(verifiedFields) || !verifiedFields.length) {
    throw badRequest('verified_fields must be a non-empty array');
  }
  const fields = [...new Set(verifiedFields.map((field) => String(field).trim()))];
  const invalid = fields.filter((field) => !VERIFIABLE_FIELDS.includes(field));
  if (invalid.length) throw badRequest('Unsupported verified field', invalid);

  return withTransaction(async (connection) => {
    const source = await researchModel.findSource(sourceId, connection);
    if (!source) throw notFound('Research source not found');
    const emptyFields = fields.filter((field) => !String(source[field] ?? '').trim());
    if (emptyFields.length) {
      throw badRequest('Cannot verify fields that have no value', emptyFields);
    }
    await researchModel.verifySource(connection, sourceId, {
      verifiedFields: fields,
      metadataSource,
      verifiedBy: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'RESEARCH_SOURCE_VERIFIED',
      entityType: 'research_source',
      entityId: sourceId,
      details: { verifiedFields: fields, metadataSource },
      ip
    });
    return researchModel.findSource(sourceId, connection);
  });
}

export async function citationForSource(sourceId, style, user) {
  const normalizedStyle = String(style || 'apa').toLowerCase();
  if (!CITATION_STYLES.includes(normalizedStyle)) throw badRequest('Unsupported citation style');
  const source = await researchModel.findSource(sourceId);
  assertSourceAccess(source, user);
  const result = buildCitation(citationInput(source), normalizedStyle);
  return { source_id: sourceId, ...result };
}

export function exportCitations({ sourceIds, style }, user, ip = null) {
  const normalizedStyle = String(style || 'apa').toLowerCase();
  if (!CITATION_STYLES.includes(normalizedStyle)) throw badRequest('Unsupported citation style');
  const ids = [...new Set(sourceIds.map(Number))];
  return withTransaction(async (connection) => {
    const citations = [];
    const incomplete = [];
    for (const sourceId of ids) {
      const source = await researchModel.findSource(sourceId, connection);
      if (!source) {
        incomplete.push({ source_id: sourceId, status: 'not_found', missing_fields: ['source'] });
        continue;
      }
      if (source.owner_user_id !== user.id && !isStaffRole(user.role)) {
        incomplete.push({ source_id: sourceId, status: 'forbidden', missing_fields: [] });
        continue;
      }
      const result = buildCitation(citationInput(source), normalizedStyle);
      if (result.ok) citations.push({ source_id: sourceId, ...result });
      else incomplete.push({ source_id: sourceId, ...result });
    }
    await logAudit({
      connection,
      userId: user.id,
      action: 'RESEARCH_CITATIONS_EXPORTED',
      entityType: 'research_source',
      entityId: null,
      details: { style: normalizedStyle, sourceIds: ids, exported: citations.length, incomplete: incomplete.length },
      ip
    });
    return { style: normalizedStyle, citations, incomplete };
  });
}

export function listNotes(filters, user) {
  return researchModel.listNotes({ ...filters, user_id: user.id });
}

export function createNote({ projectId, sourceId, title, body }, user, ip = null) {
  return withTransaction(async (connection) => {
    const project = await researchModel.findProject(projectId, user.id, connection);
    assertProjectOwner(project, user);
    if (sourceId) {
      const source = await researchModel.findSource(sourceId, connection);
      assertSourceAccess(source, user);
      if (Number(source.project_id) !== Number(projectId)) {
        throw badRequest('Source does not belong to this project');
      }
    }
    const id = await researchModel.createNote(connection, {
      projectId,
      sourceId,
      userId: user.id,
      title,
      body
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'RESEARCH_NOTE_CREATED',
      entityType: 'research_note',
      entityId: id,
      details: { projectId, sourceId: sourceId || null },
      ip
    });
    const notes = await researchModel.listNotes({ user_id: user.id }, connection);
    return notes.find((note) => Number(note.id) === Number(id)) || { id };
  });
}

export function listBookmarks(userId) {
  return researchModel.listBookmarks(userId);
}

export function createBookmark({ sourceId, bookId, title, url }, user, ip = null) {
  return withTransaction(async (connection) => {
    let metadataVerified = false;
    let resolvedTitle = title || null;
    let resolvedUrl = url || null;

    if (sourceId) {
      const source = await researchModel.findSource(sourceId, connection);
      assertSourceAccess(source, user);
      if (await researchModel.findBookmarkForSource(user.id, sourceId, connection)) {
        throw conflict('Source is already bookmarked');
      }
      metadataVerified = Boolean(source.metadata_verified);
      resolvedTitle = resolvedTitle || source.title || null;
      resolvedUrl = resolvedUrl || source.url || null;
    } else if (bookId) {
      const book = await researchModel.findBookMetadata(bookId, connection);
      if (!book) throw notFound('Active book not found');
      if (await researchModel.findBookmarkForBook(user.id, bookId, connection)) {
        throw conflict('Book is already bookmarked');
      }
      // Catalogue metadata is trusted; no bibliographic fields are invented.
      metadataVerified = true;
      resolvedTitle = resolvedTitle || book.title || null;
    } else if (!resolvedUrl) {
      throw badRequest('Provide source_id, book_id, or a URL');
    }

    const id = await researchModel.createBookmark(connection, {
      userId: user.id,
      sourceId: sourceId || null,
      bookId: bookId || null,
      title: resolvedTitle,
      url: resolvedUrl,
      metadataVerified
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'RESEARCH_BOOKMARK_CREATED',
      entityType: 'research_bookmark',
      entityId: id,
      details: { sourceId: sourceId || null, bookId: bookId || null, metadataVerified },
      ip
    });
    const bookmarks = await researchModel.listBookmarks(user.id, connection);
    return bookmarks.find((bookmark) => Number(bookmark.id) === Number(id)) || { id };
  });
}
