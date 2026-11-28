import { useCallback, useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, GraduationCap, ListChecks, Plus } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const ACADEMIC_ROLES = ['admin', 'librarian', 'faculty'];

const emptyCourse = { code: '', title: '', semester: '', program_id: '', credits: '3', description: '' };
const emptyList = { title: '', book_ids: '', list_kind: 'required', semester: '', chapter: '', description: '' };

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

export default function Courses() {
  const { user } = useAuth();
  const { notify } = useToast();
  const academic = ACADEMIC_ROLES.includes(user?.role);

  const [courses, setCourses] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [myBooks, setMyBooks] = useState([]);
  const [summary, setSummary] = useState({ total: 0, completed: 0, available: 0, completion_percent: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [tab, setTab] = useState('courses');
  const [busy, setBusy] = useState(false);

  const [courseModal, setCourseModal] = useState(false);
  const [listModal, setListModal] = useState(null);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(emptyCourse);
  const [listForm, setListForm] = useState(emptyList);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [coursePayload, booksPayload, programPayload] = await Promise.all([
        api('/courses', { params: { q: debouncedQuery, limit: 100 } }),
        api('/courses/me/books'),
        academic ? api('/courses/programs') : Promise.resolve(null)
      ]);
      setCourses(rowsOf(unwrap(coursePayload)));
      const books = unwrap(booksPayload);
      setMyBooks(rowsOf(books));
      setSummary(booksPayload?.summary || { total: 0, completed: 0, available: 0, completion_percent: 0 });
      setPrograms(rowsOf(unwrap(programPayload)));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [academic, debouncedQuery]);

  useEffect(() => {
    load();
  }, [load]);

  const openCourseForm = () => {
    setForm({ ...emptyCourse, semester: new Date().getFullYear().toString() });
    setErrors({});
    setCourseModal(true);
  };

  const saveCourse = async (event) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api('/courses', {
        method: 'POST',
        body: {
          code: form.code.trim(),
          title: form.title.trim(),
          semester: form.semester.trim(),
          program_id: form.program_id ? Number(form.program_id) : undefined,
          credits: Number(form.credits),
          description: form.description.trim() || undefined
        }
      });
      notify('Course created.', 'success');
      setCourseModal(false);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const enroll = async (course) => {
    setBusy(true);
    try {
      await api(`/courses/${course.id}/enroll`, { method: 'POST', body: {} });
      notify(`Enrolled in ${course.title}.`, 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (course) => {
    try {
      setDetail({ loading: true, course });
      const data = unwrap(await api(`/courses/${course.id}`));
      setDetail({ loading: false, course: data });
    } catch (requestError) {
      setDetail(null);
      notify(requestError.message, 'error');
    }
  };

  const openListForm = (course) => {
    setListForm({ ...emptyList, semester: course.semester });
    setErrors({});
    setListModal(course);
  };

  const saveList = async (event) => {
    event.preventDefault();
    const bookIds = listForm.book_ids
      .split(/[,\s]+/)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
    if (!bookIds.length) {
      setErrors({ book_ids: 'Enter at least one book ID.' });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await api(`/courses/${listModal.id}/reading-list`, {
        method: 'POST',
        body: {
          title: listForm.title.trim(),
          book_ids: bookIds,
          list_kind: listForm.list_kind,
          semester: listForm.semester.trim() || undefined,
          chapter: listForm.chapter.trim() || undefined,
          description: listForm.description.trim() || undefined
        }
      });
      notify('Course reading list saved.', 'success');
      setListModal(null);
      await load();
    } catch (requestError) {
      fieldErrors(requestError, setErrors);
    } finally {
      setBusy(false);
    }
  };

  const setProgress = async (row, status) => {
    setBusy(true);
    try {
      await api(`/courses/progress/${row.book_id}`, {
        method: 'PATCH',
        body: { list_id: row.list_id, status }
      });
      notify(status === 'completed' ? 'Marked as completed.' : 'Progress updated.', 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const enrolledIds = new Set(myBooks.map((row) => Number(row.course_id)));

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Academic services"
        title="Course reading lists"
        description="Browse courses, enrol for your programme, and track the books assigned to each semester."
        actions={academic && (
          <>
            <button type="button" className="btn-secondary" onClick={openCourseForm}>
              <GraduationCap size={16} /> New course
            </button>
            <button type="button" className="btn-secondary" onClick={() => setTab('reading')}>
              <ListChecks size={16} /> My reading
            </button>
          </>
        )}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Courses" value={courses.length} icon={GraduationCap} tone="brand" />
        <StatCard label="My assigned books" value={summary.total} icon={BookOpen} tone="teal" />
        <StatCard label="Available now" value={summary.available} icon={CheckCircle2} tone="green" />
        <StatCard label="Completion" value={`${summary.completion_percent}%`} hint={`${summary.completed} completed`} icon={ListChecks} tone="amber" />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={tab === 'courses' ? 'btn-primary' : 'btn-secondary'}
          onClick={() => setTab('courses')}
        >
          Courses
        </button>
        <button
          type="button"
          className={tab === 'reading' ? 'btn-primary' : 'btn-secondary'}
          onClick={() => setTab('reading')}
        >
          My reading ({myBooks.length})
        </button>
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : tab === 'courses' ? (
          <>
            <div className="border-b border-ink-200 p-4">
              <SearchField value={query} onChange={setQuery} placeholder="Search course title or code…" />
            </div>
            <DataTable
              loading={loading}
              rows={courses}
              emptyTitle="No courses yet"
              emptyDescription={academic ? 'Create the first course for your institution.' : 'No courses match your search.'}
              columns={[
                { key: 'code', label: 'Code', render: (row) => <span className="font-semibold text-ink-900">{row.code}</span> },
                { key: 'title', label: 'Course', render: (row) => <div><p className="font-medium text-ink-900">{row.title}</p><p className="text-xs text-ink-500">{row.program_name || 'No programme'} · {row.semester}</p></div> },
                { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
                { key: 'enrollment_count', label: 'Students', render: (row) => Number(row.enrollment_count || 0) },
                { key: 'lists', label: 'Lists', render: (row) => Number(row.reading_list_count || 0) },
                {
                  key: 'actions',
                  label: 'Actions',
                  render: (row) => (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn-ghost" onClick={() => openDetail(row)}>View</button>
                      {!enrolledIds.has(Number(row.id)) && (
                        <button type="button" className="btn-ghost" disabled={busy} onClick={() => enroll(row)}>Enrol</button>
                      )}
                      {academic && (
                        <button type="button" className="btn-ghost" onClick={() => openListForm(row)}>Add list</button>
                      )}
                    </div>
                  )
                }
              ]}
            />
          </>
        ) : (
          <DataTable
            loading={loading}
            rows={myBooks}
            emptyTitle="No assigned books"
            emptyDescription="Enrol in a course to see its required and recommended reading."
            columns={[
              { key: 'course', label: 'Course', render: (row) => <div><p className="font-medium text-ink-900">{row.course_title}</p><p className="text-xs text-ink-500">{row.course_code} · {row.semester}</p></div> },
              { key: 'book', label: 'Book', render: (row) => <div><p className="font-medium text-ink-900">{row.book_title}</p><p className="text-xs text-ink-500">{row.book_author}</p></div> },
              { key: 'kind', label: 'Type', render: (row) => <StatusBadge status={row.list_kind} label={titleCase(row.list_kind)} /> },
              { key: 'chapter', label: 'Chapter', render: (row) => row.chapter || '—' },
              { key: 'availability', label: 'Availability', render: (row) => <StatusBadge status={row.is_available ? 'available' : 'issued'} label={row.is_available ? `${row.available_copies} available` : 'On loan'} /> },
              { key: 'progress', label: 'Progress', render: (row) => <StatusBadge status={row.progress_status === 'completed' ? 'returned' : row.progress_status === 'in_progress' ? 'pending' : 'deactivated'} label={titleCase(row.progress_status)} /> },
              {
                key: 'actions',
                label: 'Update',
                render: (row) => (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-ghost" disabled={busy || row.progress_status === 'in_progress'} onClick={() => setProgress(row, 'in_progress')}>Reading</button>
                    <button type="button" className="btn-ghost" disabled={busy || row.progress_status === 'completed'} onClick={() => setProgress(row, 'completed')}>Done</button>
                  </div>
                )
              }
            ]}
          />
        )}
      </div>

      <Modal open={courseModal} onClose={() => setCourseModal(false)} title="Create course" description="Courses can be grouped by academic programme and semester.">
        <form onSubmit={saveCourse} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course code" htmlFor="course-code" required error={errors.code}>
              <input id="course-code" className="field-input" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} required />
            </Field>
            <Field label="Semester" htmlFor="course-semester" required error={errors.semester}>
              <input id="course-semester" className="field-input" placeholder="2026-Fall" value={form.semester} onChange={(event) => setForm({ ...form, semester: event.target.value })} required />
            </Field>
          </div>
          <Field label="Title" htmlFor="course-title" required error={errors.title}>
            <input id="course-title" className="field-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Programme" htmlFor="course-program" error={errors.program_id}>
              <select id="course-program" className="field-input" value={form.program_id} onChange={(event) => setForm({ ...form, program_id: event.target.value })}>
                <option value="">None</option>
                {programs.map((program) => <option key={program.id} value={program.id}>{program.name}</option>)}
              </select>
            </Field>
            <Field label="Credits" htmlFor="course-credits" error={errors.credits}>
              <input id="course-credits" type="number" min="0" max="30" className="field-input" value={form.credits} onChange={(event) => setForm({ ...form, credits: event.target.value })} />
            </Field>
          </div>
          <Field label="Description" htmlFor="course-description" error={errors.description}>
            <textarea id="course-description" className="field-input" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCourseModal(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Create course</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(listModal)} onClose={() => setListModal(null)} title="Assign course reading list" description="Books come from the catalogue; required and recommended lists extend the existing reading lists feature.">
        <form onSubmit={saveList} className="space-y-4">
          {errors.form && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{errors.form}</p>}
          <Field label="List title" htmlFor="list-title" required error={errors.title}>
            <input id="list-title" className="field-input" value={listForm.title} onChange={(event) => setListForm({ ...listForm, title: event.target.value })} required />
          </Field>
          <Field label="Book IDs" htmlFor="list-books" required error={errors.book_ids} hint="Comma-separated catalogue book IDs.">
            <input id="list-books" className="field-input" placeholder="12, 34, 56" value={listForm.book_ids} onChange={(event) => setListForm({ ...listForm, book_ids: event.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Kind" htmlFor="list-kind" error={errors.list_kind}>
              <select id="list-kind" className="field-input" value={listForm.list_kind} onChange={(event) => setListForm({ ...listForm, list_kind: event.target.value })}>
                <option value="required">Required</option>
                <option value="recommended">Recommended</option>
              </select>
            </Field>
            <Field label="Semester" htmlFor="list-semester" error={errors.semester}>
              <input id="list-semester" className="field-input" value={listForm.semester} onChange={(event) => setListForm({ ...listForm, semester: event.target.value })} />
            </Field>
            <Field label="Chapter" htmlFor="list-chapter" error={errors.chapter}>
              <input id="list-chapter" className="field-input" value={listForm.chapter} onChange={(event) => setListForm({ ...listForm, chapter: event.target.value })} />
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setListModal(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner size={16} />}Assign list</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.course?.title || 'Course'} description={detail?.course ? `${detail.course.code} · ${detail.course.semester}` : undefined} size="lg">
        {detail?.loading ? (
          <div className="flex items-center gap-2 text-sm text-ink-600"><Spinner /> Loading course…</div>
        ) : (
          <div className="space-y-5">
            <p className="text-sm leading-relaxed text-ink-600">{detail?.course?.description || 'No description provided.'}</p>
            <div className="rounded-xl bg-ink-50 p-4 text-sm text-ink-700">
              Created {formatDate(detail?.course?.created_at)} · {detail?.course?.enrollment_count || 0} enrolled · {detail?.course?.reading_list_count || 0} reading lists
            </div>
            <div>
              <h3 className="mb-2 text-sm font-bold text-ink-900">Reading lists</h3>
              {!detail?.course?.reading_lists?.length ? (
                <EmptyState icon={ListChecks} title="No reading lists" description="Academic staff can assign required or recommended books to this course." />
              ) : (
                <ul className="divide-y divide-ink-100 rounded-xl border border-ink-200">
                  {detail.course.reading_lists.map((list) => (
                    <li key={list.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div>
                        <p className="font-medium text-ink-900">{list.title}</p>
                        <p className="text-xs text-ink-500">{titleCase(list.list_kind)} · {list.semester || 'Any semester'}{list.chapter ? ` · ${list.chapter}` : ''}</p>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-ink-600">
                        <StatusBadge status={list.status} />
                        <span>{list.completed_count || 0}/{list.item_count || 0} complete</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm text-ink-700">
              Your progress: <strong>{detail?.course?.summary?.completion_percent || 0}%</strong> ({detail?.course?.summary?.completed || 0} of {detail?.course?.summary?.total || 0} books)
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
