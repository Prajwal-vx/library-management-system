import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as researchService from '../services/research.service.js';

export const listProjects = asyncHandler(async (req, res) => {
  sendSuccess(res, await researchService.listProjects(req.user.id));
});

export const createProject = asyncHandler(async (req, res) => {
  const project = await researchService.createProject({
    title: req.body.title,
    description: req.body.description,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, project, 201);
});

export const listSources = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await researchService.listSources(
    {
      project_id: req.query.project_id,
      verified: req.query.verified,
      status: req.query.status,
      q: req.query.q,
      all: req.query.all
    },
    req.user,
    { limit, offset }
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createSource = asyncHandler(async (req, res) => {
  const source = await researchService.createSource(
    {
      projectId: req.body.project_id,
      bookId: req.body.book_id,
      sourceType: req.body.source_type,
      title: req.body.title,
      authors: req.body.authors,
      year: req.body.publication_year,
      publisher: req.body.publisher,
      journal: req.body.journal,
      volume: req.body.volume,
      issue: req.body.issue,
      pages: req.body.pages,
      doi: req.body.doi,
      url: req.body.url,
      accessedAt: req.body.accessed_at,
      metadataSource: req.body.metadata_source
    },
    req.user,
    req.ip
  );
  sendSuccess(res, source, 201);
});

export const verifySource = asyncHandler(async (req, res) => {
  const source = await researchService.verifySource(
    {
      sourceId: req.params.sourceId,
      verifiedFields: req.body.verified_fields,
      metadataSource: req.body.metadata_source
    },
    req.user,
    req.ip
  );
  sendSuccess(res, source);
});

export const listNotes = asyncHandler(async (req, res) => {
  sendSuccess(res, await researchService.listNotes(
    { project_id: req.query.project_id, source_id: req.query.source_id },
    req.user
  ));
});

export const createNote = asyncHandler(async (req, res) => {
  const note = await researchService.createNote(
    {
      projectId: req.body.project_id,
      sourceId: req.body.source_id,
      title: req.body.title,
      body: req.body.body
    },
    req.user,
    req.ip
  );
  sendSuccess(res, note, 201);
});

export const listBookmarks = asyncHandler(async (req, res) => {
  sendSuccess(res, await researchService.listBookmarks(req.user.id));
});

export const createBookmark = asyncHandler(async (req, res) => {
  const bookmark = await researchService.createBookmark(
    {
      sourceId: req.body.source_id,
      bookId: req.body.book_id,
      title: req.body.title,
      url: req.body.url
    },
    req.user,
    req.ip
  );
  sendSuccess(res, bookmark, 201);
});

export const citation = asyncHandler(async (req, res) => {
  const result = await researchService.citationForSource(req.params.sourceId, req.query.style, req.user);
  // Incomplete metadata is an explicit result, never a partially fabricated citation.
  sendSuccess(res, result);
});

export const exportCitations = asyncHandler(async (req, res) => {
  const result = await researchService.exportCitations(
    { sourceIds: req.body.source_ids, style: req.body.style },
    req.user,
    req.ip
  );
  sendSuccess(res, result, 200, {
    summary: { exported: result.citations.length, incomplete: result.incomplete.length }
  });
});
