import { useCallback, useEffect, useState } from 'react';
import { BookMarked, FileText, Library, Plus, Quote, ShieldCheck, StickyNote } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, Field, PageHeader, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const ACADEMIC_ROLES = ['admin', 'librarian', 'faculty'];
const VERIFIABLE = ['title', 'authors', 'publication_year', 'publisher', 'journal', 'volume', 'issue', 'pages', 'doi', 'url'];

const emptyProject = { title: '', description: '' };
const emptySource = {
  fromCatalog: false, book_id: '', source_type: 'book', title: '', authors: '', publication_year: '',
  publisher: '', journal: '', volume: '', issue: '', pages: '', doi: '', url: '', metadata_source: ''
};
const emptyNote = { project_id: '', source_id: '', title: '', body: '' };
const emptyBookmark = { kind: 'book', book_id: '', source_id: '', title: '', url: '' };

function rowsOf(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.rows)) return value.rows;
  return [];
}

function fieldErrors(error, setErrors) {
  const next = {};
  (error.details || []).forEach((detail) => {
    if (detail.field) next[detail.field] = detail.message;
  });
  setErrors({ ...next, form: error.message });
}

export default function Research() {
  const { user } = useAuth();
  const { notify } = useToast();
  const academic = ACADEMIC_ROLES.includes(user?.role);

  const [tab, setTab] = useState('sources');
  const [projects, setProjects] = useState([]);
  const [sources, setSources] = useState([]);
  const [notes, setNotes] = useState([]);
  const [bookmarks, setBookmarks] = useState([]);
  const [style, setStyle] = useState('apa');
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyProject);
  const [sourceForm, setSourceForm] = useState(emptySource);
  const [noteForm, setNoteForm] = useState(emptyNote);
  const [bookmarkForm, setBookmarkForm] = useState(emptyBookmark);
  const [verifyForm, setVerifyForm] = useState({ source: null, fields: [] });
  const [citation, setCitation] = useState(null);
  const [errors, setErrors] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [projectPayload, sourcePayload, notePayload, bookmarkPayload] = await Promise.all([
        api('/research/projects'),
        api('/research/sources', { params: { limit: 100 } }),
        api('/research/notes'),
        api('/research/bookmarks')
      ]);
      setProjects(rowsOf(unwrap(projectPayload)));
      setSources(rowsOf(unwrap(sourcePayload)));
      setNotes(rowsOf(unwrap(notePayload)));
      setBookmarks(rowsOf(unwrap(bookmarkPayload)));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openProject = () => {
    setForm(emptyProject);
    setErrors({});
    setModal('project');
  };

  const saveProject = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/research/projects', { method: 'POST', body: { title: form.title.trim(), description: form.description.trim() || undefined } });
      notify('Project created.', 'success');
      setModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const openSource = () => {
    setSourceForm({ ...emptySource, project_id: projects[0]?.id || '' });
    setErrors({});
    setModal('source');
  };

  const saveSource = async (event) => {
    event.preventDefault();
    const body = { project_id: Number(sourceForm.project_id) };
    if (sourceForm.fromCatalog) {
      body.book_id = Number(sourceForm.book_id);
    } else {
      Object.assign(body, {
        source_type: sourceForm.source_type,
        title: sourceForm.title.trim(),
        authors: sourceForm.authors.trim() || undefined,
        publication_year: sourceForm.publication_year ? Number(sourceForm.publication_year) : undefined,
        publisher: sourceForm.publisher.trim() || undefined,
        journal: sourceForm.journal.trim() || undefined,
        volume: sourceForm.volume.trim() || undefined,
        issue: sourceForm.issue.trim() || undefined,
        pages: sourceForm.pages.trim() || undefined,
        doi: sourceForm.doi.trim() || undefined,
        url: sourceForm.url.trim() || undefined,
        metadata_source: sourceForm.metadata_source.trim() || undefined
      });
    }
    setBusy(true);
    try {
      await api('/research/sources', { method: 'POST', body });
      notify(sourceForm.fromCatalog ? 'Catalogue source saved with verified metadata.' : 'Source saved. Metadata is unverified until reviewed.', 'success');
      setModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const openVerify = (source) => {
    const present = VERIFIABLE.filter((field) => Boolean(source[field]));
    setVerifyForm({ source, fields: present });
    setErrors({});
    setModal('verify');
  };

  const saveVerify = async (event) => {
    event.preventDefault();
    if (!verifyForm.fields.length) {
      setErrors({ form: 'Select at least one field to verify.' });
      return;
    }
    setBusy(true);
    try {
      await api(`/research/sources/${verifyForm.source.id}/verify`, {
        method: 'PATCH',
        body: { verified_fields: verifyForm.fields }
      });
      notify('Metadata verified. Citations can now use these fields.', 'success');
      setModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const showCitation = async (source) => {
    try {
      setBusy(true);
      const result = unwrap(await api(`/research/citations/${source.id}`, { params: { style } }));
      setCitation({ source, result });
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportCitations = async () => {
    if (!selected.length) {
      notify('Select at least one source.', 'error');
      return;
    }
    setBusy(true);
    try {
      const result = unwrap(await api('/research/citations/export', {
        method: 'POST',
        body: { source_ids: selected, style }
      }));
      const completed = result.citations || [];
      notify(`${completed.length} citation(s) ready; ${result.incomplete?.length || 0} with incomplete metadata.`, completed.length ? 'success' : 'error');
      setCitation({ source: null, result: { citations: completed, incomplete: result.incomplete || [] } });
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openNote = () => {
    setNoteForm({ ...emptyNote, project_id: projects[0]?.id || '' });
    setErrors({});
    setModal('note');
  };

  const saveNote = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/research/notes', {
        method: 'POST',
        body: {
          project_id: Number(noteForm.project_id),
          source_id: noteForm.source_id ? Number(noteForm.source_id) : undefined,
          title: noteForm.title.trim() || undefined,
          body: noteForm.body.trim()
        }
      });
      notify('Note saved.', 'success');
      setModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const openBookmark = () => {
    setBookmarkForm(emptyBookmark);
    setErrors({});
    setModal('bookmark');
  };

  const saveBookmark = async (event) => {
    event.preventDefault();
    const body = { ...bookmarkForm };
    if (body.kind === 'book') {
      body.book_id = Number(body.book_id);
      delete body.source_id;
      delete body.url;
    } else if (body.kind === 'source') {
      body.source_id = Number(body.source_id);
      delete body.book_id;
      delete body.url;
    } else {
      body.url = body.url.trim();
      delete body.book_id;
      delete body.source_id;
    }
    delete body.kind;
    setBusy(true);
    try {
      await api('/research/bookmarks', { method: 'POST', body });
      notify('Bookmark saved.', 'success');
      setModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (sourceId) => {
    setSelected((current) => current.includes(sourceId)
      ? current.filter((id) => id !== sourceId)
      : [...current, sourceId]);
  };

  const verifiedCount = sources.filter((source) => source.metadata_verified).length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Academic services"
        title="Research workspace"
        description="Collect sources, attach notes, and export citations only from metadata you have verified."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={openBookmark}><BookMarked size={16} /> Bookmark</button>
            <button type="button" className="btn-secondary" onClick={openNote}><StickyNote size={16} /> New note</button>
            <button type="button" className="btn-primary" onClick={openSource}><Plus size={16} /> Add source</button>
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Projects" value={projects.length} icon={Library} tone="brand" />
        <StatCard label="Sources" value={sources.length} icon={FileText} tone="teal" />
        <StatCard label="Verified" value={verifiedCount} icon={ShieldCheck} tone="green" />
        <StatCard label="Notes" value={notes.length} icon={StickyNote} tone="amber" />
      </div>

      <div className="surface-card mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap gap-2">
          {['sources', 'notes', 'bookmarks'].map((key) => (
            <button key={key} type="button" className={tab === key ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(key)}>
              {titleCase(key)}
            </button>
          ))}
          <button type="button" className="btn-secondary" onClick={openProject}>New project</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="citation-style" className="text-xs font-semibold text-ink-600">Style</label>
          <select id="citation-style" className="field-input w-auto" value={style} onChange={(event) => setStyle(event.target.value)}>
            <option value="apa">APA</option>
            <option value="mla">MLA</option>
            <option value="ieee">IEEE</option>
          </select>
          <button type="button" className="btn-secondary" disabled={busy || !selected.length} onClick={exportCitations}>Export selected</button>
        </div>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} onRetry={load} /></div>}

      <div className="surface-card overflow-hidden">
        {tab === 'sources' ? (
          <DataTable
            loading={loading}
            rows={sources}
            emptyTitle="No sources yet"
            emptyDescription="Add a book from the catalogue or record your own reference for verification."
            columns={[
              { key: 'select', label: '', render: (row) => <input type="checkbox" aria-label={`Select ${row.title || row.id}`} checked={selected.includes(row.id)} onChange={() => toggleSelected(row.id)} /> },
              { key: 'title', label: 'Source', render: (row) => <div><p className="font-medium text-ink-900">{row.title || 'Untitled source'}</p><p className="text-xs text-ink-500">{row.authors || 'No author recorded'} · {row.publication_year || 'year not recorded'}</p></div> },
              { key: 'type', label: 'Type', render: (row) => <StatusBadge status={row.source_type} label={titleCase(row.source_type)} /> },
              { key: 'verified', label: 'Metadata', render: (row) => <StatusBadge status={row.metadata_verified ? 'available' : 'pending'} label={row.metadata_verified ? 'Verified' : 'Unverified'} /> },
              { key: 'date', label: 'Added', render: (row) => formatDate(row.created_at) },
              {
                key: 'actions',
                label: 'Actions',
                render: (row) => (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-ghost" disabled={busy} onClick={() => showCitation(row)}><Quote size={14} /> Cite</button>
                    {academic && !row.metadata_verified && (
                      <button type="button" className="btn-ghost" onClick={() => openVerify(row)}><ShieldCheck size={14} /> Verify</button>
                    )}
                  </div>
                )
              }
            ]}
          />
        ) : tab === 'notes' ? (
          <DataTable
            loading={loading}
            rows={notes}
            emptyTitle="No notes yet"
            emptyDescription="Notes keep your own analysis beside a project or a specific source."
            columns={[
              { key: 'title', label: 'Title', render: (row) => <p className="font-medium text-ink-900">{row.title || 'Untitled note'}</p> },
              { key: 'source', label: 'Source', render: (row) => row.source_title || 'General' },
              { key: 'body', label: 'Note', render: (row) => <p className="max-w-xl truncate text-ink-600">{row.body}</p> },
              { key: 'updated', label: 'Updated', render: (row) => formatDate(row.updated_at) }
            ]}
          />
        ) : (
          <DataTable
            loading={loading}
            rows={bookmarks}
            emptyTitle="No bookmarks yet"
            emptyDescription="Save a catalogue book, a research source, or a trusted URL."
            columns={[
              { key: 'title', label: 'Material', render: (row) => <div><p className="font-medium text-ink-900">{row.title || row.book_title || row.source_title || row.url}</p><p className="text-xs text-ink-500">{row.book_author || ''}</p></div> },
              { key: 'type', label: 'Type', render: (row) => <StatusBadge status={row.book_id ? 'book' : row.source_id ? 'source' : 'web'} label={row.book_id ? 'Book' : row.source_id ? 'Source' : 'Web'} /> },
              { key: 'verified', label: 'Metadata', render: (row) => <StatusBadge status={row.metadata_verified ? 'available' : 'pending'} label={row.metadata_verified ? 'Catalogue' : 'User entry'} /> },
              { key: 'created', label: 'Saved', render: (row) => formatDate(row.created_at) }
            ]}
          />
        )}
      </div>

      {!projects.length && !loading && (
        <p className="mt-4 text-sm text-ink-500">Create a project first; sources and notes belong to a project.</p>
      )}

      <Modal open={modal === 'project'} onClose={() => setModal(null)} title="New research project">
        <form onSubmit={saveProject} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <Field label="Project title" htmlFor="project-title" required error={errors.title}>
            <input id="project-title" className="field-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required />
          </Field>
          <Field label="Description" htmlFor="project-description" error={errors.description}>
            <textarea id="project-description" className="field-input" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Create project</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'source'} onClose={() => setModal(null)} title="Add research source" size="lg" description="Catalogue sources copy verified book metadata; manual fields stay unverified until reviewed.">
        <form onSubmit={saveSource} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project" htmlFor="source-project" required error={errors.project_id}>
              <select id="source-project" className="field-input" value={sourceForm.project_id} onChange={(event) => setSourceForm({ ...sourceForm, project_id: event.target.value })} required>
                <option value="">Select…</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
            </Field>
            <Field label="Source origin" htmlFor="source-origin">
              <select id="source-origin" className="field-input" value={sourceForm.fromCatalog ? 'catalog' : 'manual'} onChange={(event) => setSourceForm({ ...sourceForm, fromCatalog: event.target.value === 'catalog' })}>
                <option value="manual">Manual reference</option>
                <option value="catalog">Catalogue book</option>
              </select>
            </Field>
          </div>
          {sourceForm.fromCatalog ? (
            <Field label="Book ID" htmlFor="source-book" required error={errors.book_id} hint="Catalogue title, author and publisher are copied; year/page ranges are never guessed.">
              <input id="source-book" type="number" min="1" className="field-input" value={sourceForm.book_id} onChange={(event) => setSourceForm({ ...sourceForm, book_id: event.target.value })} required />
            </Field>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Title" htmlFor="source-title" required error={errors.title}>
                  <input id="source-title" className="field-input" value={sourceForm.title} onChange={(event) => setSourceForm({ ...sourceForm, title: event.target.value })} required />
                </Field>
                <Field label="Authors" htmlFor="source-authors" error={errors.authors} hint="Separate multiple authors with semicolons.">
                  <input id="source-authors" className="field-input" value={sourceForm.authors} onChange={(event) => setSourceForm({ ...sourceForm, authors: event.target.value })} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Type" htmlFor="source-type" error={errors.source_type}>
                  <select id="source-type" className="field-input" value={sourceForm.source_type} onChange={(event) => setSourceForm({ ...sourceForm, source_type: event.target.value })}>
                    {['book', 'article', 'web', 'other'].map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
                  </select>
                </Field>
                <Field label="Year" htmlFor="source-year" error={errors.publication_year}>
                  <input id="source-year" type="number" min="1500" max="2100" className="field-input" value={sourceForm.publication_year} onChange={(event) => setSourceForm({ ...sourceForm, publication_year: event.target.value })} />
                </Field>
                <Field label="Publisher" htmlFor="source-publisher" error={errors.publisher}>
                  <input id="source-publisher" className="field-input" value={sourceForm.publisher} onChange={(event) => setSourceForm({ ...sourceForm, publisher: event.target.value })} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Journal" htmlFor="source-journal" error={errors.journal}>
                  <input id="source-journal" className="field-input" value={sourceForm.journal} onChange={(event) => setSourceForm({ ...sourceForm, journal: event.target.value })} />
                </Field>
                <Field label="Volume" htmlFor="source-volume" error={errors.volume}>
                  <input id="source-volume" className="field-input" value={sourceForm.volume} onChange={(event) => setSourceForm({ ...sourceForm, volume: event.target.value })} />
                </Field>
                <Field label="Pages" htmlFor="source-pages" error={errors.pages} hint="Only a verified page range, never a total page count.">
                  <input id="source-pages" className="field-input" placeholder="10-20" value={sourceForm.pages} onChange={(event) => setSourceForm({ ...sourceForm, pages: event.target.value })} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Issue" htmlFor="source-issue" error={errors.issue}>
                  <input id="source-issue" className="field-input" value={sourceForm.issue} onChange={(event) => setSourceForm({ ...sourceForm, issue: event.target.value })} />
                </Field>
                <Field label="DOI" htmlFor="source-doi" error={errors.doi}>
                  <input id="source-doi" className="field-input" value={sourceForm.doi} onChange={(event) => setSourceForm({ ...sourceForm, doi: event.target.value })} />
                </Field>
                <Field label="URL" htmlFor="source-url" error={errors.url}>
                  <input id="source-url" className="field-input" value={sourceForm.url} onChange={(event) => setSourceForm({ ...sourceForm, url: event.target.value })} />
                </Field>
              </div>
              <Field label="Metadata source" htmlFor="source-meta" error={errors.metadata_source} hint="Where these details were checked.">
                <input id="source-meta" className="field-input" value={sourceForm.metadata_source} onChange={(event) => setSourceForm({ ...sourceForm, metadata_source: event.target.value })} />
              </Field>
            </>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Save source</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'verify'} onClose={() => setModal(null)} title="Verify source metadata" description="Only select fields you have checked against a reliable source.">
        <form onSubmit={saveVerify} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {VERIFIABLE.filter((field) => Boolean(verifyForm.source?.[field])).map((field) => (
              <label key={field} className="flex items-center gap-2 rounded-lg border border-ink-200 p-3 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={verifyForm.fields.includes(field)}
                  onChange={() => setVerifyForm((current) => ({
                    ...current,
                    fields: current.fields.includes(field)
                      ? current.fields.filter((item) => item !== field)
                      : [...current.fields, field]
                  }))}
                />
                <span><strong>{titleCase(field)}:</strong> {String(verifyForm.source[field])}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Verify fields</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'note'} onClose={() => setModal(null)} title="New research note">
        <form onSubmit={saveNote} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project" htmlFor="note-project" required error={errors.project_id}>
              <select id="note-project" className="field-input" value={noteForm.project_id} onChange={(event) => setNoteForm({ ...noteForm, project_id: event.target.value })} required>
                <option value="">Select…</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
            </Field>
            <Field label="Source (optional)" htmlFor="note-source" error={errors.source_id}>
              <select id="note-source" className="field-input" value={noteForm.source_id} onChange={(event) => setNoteForm({ ...noteForm, source_id: event.target.value })}>
                <option value="">General note</option>
                {sources.map((source) => <option key={source.id} value={source.id}>{source.title || `Source ${source.id}`}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Title" htmlFor="note-title" error={errors.title}>
            <input id="note-title" className="field-input" value={noteForm.title} onChange={(event) => setNoteForm({ ...noteForm, title: event.target.value })} />
          </Field>
          <Field label="Note" htmlFor="note-body" required error={errors.body}>
            <textarea id="note-body" className="field-input" rows="6" value={noteForm.body} onChange={(event) => setNoteForm({ ...noteForm, body: event.target.value })} required />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Save note</button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'bookmark'} onClose={() => setModal(null)} title="Bookmark material">
        <form onSubmit={saveBookmark} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <Field label="Bookmark type" htmlFor="bookmark-kind">
            <select id="bookmark-kind" className="field-input" value={bookmarkForm.kind} onChange={(event) => setBookmarkForm({ ...bookmarkForm, kind: event.target.value })}>
              <option value="book">Catalogue book</option>
              <option value="source">Research source</option>
              <option value="url">Web link</option>
            </select>
          </Field>
          {bookmarkForm.kind === 'book' && (
            <Field label="Book ID" htmlFor="bookmark-book" required error={errors.book_id}>
              <input id="bookmark-book" type="number" min="1" className="field-input" value={bookmarkForm.book_id} onChange={(event) => setBookmarkForm({ ...bookmarkForm, book_id: event.target.value })} required />
            </Field>
          )}
          {bookmarkForm.kind === 'source' && (
            <Field label="Source" htmlFor="bookmark-source" required error={errors.source_id}>
              <select id="bookmark-source" className="field-input" value={bookmarkForm.source_id} onChange={(event) => setBookmarkForm({ ...bookmarkForm, source_id: event.target.value })} required>
                <option value="">Select…</option>
                {sources.map((source) => <option key={source.id} value={source.id}>{source.title || `Source ${source.id}`}</option>)}
              </select>
            </Field>
          )}
          {bookmarkForm.kind === 'url' && (
            <>
              <Field label="URL" htmlFor="bookmark-url" required error={errors.url}>
                <input id="bookmark-url" type="url" className="field-input" value={bookmarkForm.url} onChange={(event) => setBookmarkForm({ ...bookmarkForm, url: event.target.value })} required />
              </Field>
              <Field label="Title" htmlFor="bookmark-title" error={errors.title}>
                <input id="bookmark-title" className="field-input" value={bookmarkForm.title} onChange={(event) => setBookmarkForm({ ...bookmarkForm, title: event.target.value })} />
              </Field>
            </>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Save bookmark</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(citation)} onClose={() => setCitation(null)} title="Citation result" size="lg">
        {citation?.result?.ok ? (
          <div className="space-y-4">
            <blockquote className="rounded-xl bg-brand-50 p-4 font-serif text-base leading-relaxed text-ink-900">
              {citation.result.citation}
            </blockquote>
            <p className="text-xs text-ink-500">Generated from verified fields only: {citation.result.used_fields?.join(', ')}.</p>
          </div>
        ) : citation?.result?.citations ? (
          <div className="space-y-4">
            {citation.result.citations.map((item) => (
              <blockquote key={item.source_id} className="rounded-xl bg-brand-50 p-4 text-sm text-ink-900">{item.citation}</blockquote>
            ))}
            {citation.result.incomplete.map((item) => (
              <p key={item.source_id} className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                Source {item.source_id}: {item.status === 'incomplete_metadata' ? `missing ${item.missing_fields?.join(', ')}` : item.status}
              </p>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
            <p className="font-semibold">Incomplete metadata — no citation was invented.</p>
            <p className="mt-1">Missing: {citation?.result?.missing_fields?.join(', ') || 'metadata_verified'}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
