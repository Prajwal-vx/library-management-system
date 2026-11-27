import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, CheckCircle2, GraduationCap, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { titleCase } from '../utils/format.js';

const EMPTY_FORM = { title: '', description: '', list_type: 'reading_list', status: 'published' };
const LIST_TYPES = ['reading_list', 'course_pack'];

function listId(row) {
  return row?.id ?? row?.reading_list_id;
}

function itemId(item) {
  return item?.id ?? item?.item_id;
}

function itemsOf(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  return payload.items || payload.books || payload.rows || [];
}

export default function ReadingLists() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [lists, setLists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [managing, setManaging] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [bookQuery, setBookQuery] = useState('');
  const [debouncedBookQuery, setDebouncedBookQuery] = useState('');
  const [bookResults, setBookResults] = useState([]);
  const [bookSearchLoading, setBookSearchLoading] = useState(false);
  const [bookIdInput, setBookIdInput] = useState('');
  const [requiredInput, setRequiredInput] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedBookQuery(bookQuery), 250);
    return () => window.clearTimeout(timer);
  }, [bookQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = unwrap(await api('/reading-lists')) || [];
      setLists(Array.isArray(payload) ? payload : payload.lists || payload.rows || []);
    } catch (requestError) {
      setError(requestError.message);
      setLists([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!managing) return undefined;
    let active = true;
    setBookSearchLoading(true);
    api('/books', { params: { q: debouncedBookQuery, limit: 20 } })
      .then((response) => {
        if (active) setBookResults(unwrap(response) || []);
      })
      .catch(() => {
        if (active) setBookResults([]);
      })
      .finally(() => {
        if (active) setBookSearchLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedBookQuery, managing]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (list) => {
    setEditing(list);
    setForm({
      title: list.title || '',
      description: list.description || '',
      list_type: String(list.list_type || 'reading_list').toLowerCase() === 'course_pack' ? 'course_pack' : 'reading_list',
      status: list.status || 'published'
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const saveList = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) {
      setFormErrors({ title: 'Title is required.' });
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      list_type: form.list_type,
      status: form.status
    };
    setSaving(true);
    try {
      if (editing) {
        await api(`/reading-lists/${listId(editing)}`, { method: 'PATCH', body: payload });
        notify('List updated.', 'success');
      } else {
        await api('/reading-lists', { method: 'POST', body: payload });
        notify('List created.', 'success');
      }
      setFormOpen(false);
      await load();
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setFormErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setSaving(false);
    }
  };

  const loadDetail = useCallback(async (list) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const payload = unwrap(await api(`/reading-lists/${listId(list)}`)) || {};
      const data = Array.isArray(payload) ? { items: payload } : payload;
      setManaging({ ...list, ...data, items: itemsOf(data) });
    } catch (requestError) {
      setDetailError(requestError.message);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const openManage = (list) => {
    setBookQuery('');
    setBookIdInput('');
    setRequiredInput(false);
    setManaging({ ...list, items: itemsOf(list) });
    loadDetail(list);
  };

  const addItem = async (newBookId) => {
    const id = Number(newBookId);
    if (!managing || !Number.isInteger(id) || id < 1) {
      notify('Enter a valid book ID.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/reading-lists/${listId(managing)}/items`, {
        method: 'POST',
        body: { book_id: id, sort_order: managing.items.length + 1, is_required: requiredInput }
      });
      notify('Book added to the list.', 'success');
      setBookIdInput('');
      await Promise.all([loadDetail(managing), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (item) => {
    if (!managing) return;
    setBusy(true);
    try {
      await api(`/reading-lists/${listId(managing)}/items/${itemId(item)}`, { method: 'DELETE' });
      notify('Book removed from the list.', 'success');
      await Promise.all([loadDetail(managing), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const moveItem = async (index, direction) => {
    if (!managing) return;
    const items = managing.items || [];
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const item = items[index];
    const newOrder = target + 1;
    setBusy(true);
    try {
      try {
        await api(`/reading-lists/${listId(managing)}/items/${itemId(item)}`, {
          method: 'PATCH',
          body: { sort_order: newOrder }
        });
      } catch (requestError) {
        if (![404, 405].includes(requestError.status)) throw requestError;
        await api(`/reading-lists/${listId(managing)}/items/${itemId(item)}`, { method: 'DELETE' });
        await api(`/reading-lists/${listId(managing)}/items`, {
          method: 'POST',
          body: { book_id: item.book_id ?? item.book?.id, sort_order: newOrder, is_required: Boolean(item.is_required) }
        });
      }
      notify('Item order updated.', 'success');
      await Promise.all([loadDetail(managing), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reserveAll = async (list) => {
    setBusy(true);
    try {
      const result = unwrap(await api(`/reading-lists/${listId(list)}/reserve-all`, { method: 'POST', body: {} })) || {};
      const reserved = Number(result.reserved_count ?? result.reserved ?? result.count ?? 0);
      notify(reserved ? `${reserved} book(s) reserved for you.` : 'Reservation request submitted.', 'success');
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const countOf = (list) => {
    const raw = list.item_count ?? list.items_count ?? list.total_items ?? (Array.isArray(list.items) ? list.items.length : 0);
    return Number(raw) || 0;
  };

  const availableOf = (list) => {
    const raw = list.available_count ?? list.available_items ?? list.items_available ?? list.availability_count ?? 0;
    return Number(raw) || 0;
  };

  const filtered = lists.filter((list) => {
    if (!debouncedQuery) return true;
    const haystack = `${list.title || ''} ${list.description || ''}`.toLowerCase();
    return haystack.includes(debouncedQuery.toLowerCase());
  });

  const itemRows = (managing?.items || []).map((item, index) => ({
    ...item,
    _index: index,
    _title: item.book_title || item.book?.title || `Book #${item.book_id ?? '—'}`
  }));

  const itemColumns = [
    { key: 'order', label: '#', render: (row) => <span className="font-bold tabular-nums text-ink-500">{row.sort_order ?? row._index + 1}</span> },
    { key: 'book', label: 'Book', render: (row) => <span className="font-bold text-ink-900">{row._title}</span> },
    {
      key: 'required',
      label: 'Required',
      render: (row) => <span className={`badge ${row.is_required ? 'bg-accent-100 text-accent-700' : 'bg-ink-100 text-ink-700'}`}>{row.is_required ? 'Required' : 'Optional'}</span>
    },
    {
      key: 'availability',
      label: 'Availability',
      render: (row) => <span className="text-xs text-ink-600">{row.available === true || row.is_available === true ? 'Available' : row.available === false || row.is_available === false ? 'Not available' : '—'}</span>
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => moveItem(row._index, -1)} disabled={busy || row._index === 0} aria-label={`Move ${row._title} up`} title="Move up">
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => moveItem(row._index, 1)} disabled={busy || row._index === itemRows.length - 1} aria-label={`Move ${row._title} down`} title="Move down">
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(row)} disabled={busy} aria-label={`Remove ${row._title}`} title="Remove book">
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Smart reading"
        title="Reading lists & course packs"
        description="Curated book sets for classes and reading groups. Reserve every available title in one step."
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              New list
            </button>
          )
        }
      />

      <div className="surface-card mb-5 p-4">
        <SearchField value={query} onChange={setQuery} placeholder="Search reading lists" className="sm:max-w-sm" label="Search reading lists" />
      </div>

      {error ? (
        <div className="surface-card overflow-hidden"><ErrorState message={error} onRetry={load} /></div>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((index) => <div key={index} className="surface-card h-64 animate-pulse bg-ink-50" />)}
        </div>
      ) : filtered.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((list) => {
            const isPack = String(list.list_type || '').toLowerCase() === 'course_pack';
            const count = countOf(list);
            const available = availableOf(list);
            return (
              <article key={listId(list)} className="surface-card flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    {isPack ? <GraduationCap size={20} aria-hidden="true" /> : <ListChecks size={20} aria-hidden="true" />}
                  </span>
                  <StatusBadge status={String(list.status || 'published').toLowerCase()} label={titleCase(list.status || 'published')} />
                </div>
                <h2 className="mt-4 font-display text-lg font-bold leading-snug text-ink-900">{list.title}</h2>
                <p className="mt-1.5 line-clamp-3 flex-1 text-sm leading-relaxed text-ink-600">{list.description || 'No description provided.'}</p>
                <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-ink-50 p-3 text-xs">
                  <div>
                    <dt className="text-ink-500">Type</dt>
                    <dd className="mt-0.5 font-bold text-ink-800">{isPack ? 'Course pack' : 'Reading list'}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Books</dt>
                    <dd className="mt-0.5 font-bold tabular-nums text-ink-800">{count}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="flex items-center gap-1 text-ink-500"><BookOpen size={13} aria-hidden="true" /> Available to reserve</dt>
                    <dd className="mt-0.5 font-bold tabular-nums text-ink-800">{available} of {count} title(s)</dd>
                  </div>
                </dl>
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
                  <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openManage(list)}>
                    View items
                  </button>
                  {!isStaff && (
                    <button type="button" className="btn-primary min-h-9 px-3" onClick={() => reserveAll(list)} disabled={busy || available === 0}>
                      <CheckCircle2 size={15} aria-hidden="true" />
                      Reserve all
                    </button>
                  )}
                  {isStaff && (
                    <>
                      <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openEdit(list)}>
                        <Pencil size={15} aria-hidden="true" /> Edit
                      </button>
                      <button type="button" className="btn-primary min-h-9 px-3" onClick={() => openManage(list)}>
                        <ListChecks size={15} aria-hidden="true" /> Manage items
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <EmptyState
            icon={ListChecks}
            title="No reading lists found"
            description={isStaff ? 'Create a reading list or course pack to get started.' : 'Try another search — new lists are added regularly.'}
            action={isStaff ? <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" /> New list</button> : null}
          />
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit reading list' : 'New reading list'}
        description={editing ? 'Update the title, description, or status.' : 'Create a curated set for readers or a class.'}
        size="md"
      >
        <form onSubmit={saveList} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <Field label="Title" htmlFor="readinglist-title" error={formErrors.title} required>
            <input id="readinglist-title" className="field-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </Field>
          <Field label="Description" htmlFor="readinglist-description" error={formErrors.description}>
            <textarea id="readinglist-description" rows={3} className="field-input resize-y" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="List type" htmlFor="readinglist-type" error={formErrors.list_type}>
              <select id="readinglist-type" className="field-input" value={form.list_type} onChange={(event) => setForm({ ...form, list_type: event.target.value })}>
                {LIST_TYPES.map((type) => <option key={type} value={type}>{type === 'course_pack' ? 'Course pack' : 'Reading list'}</option>)}
              </select>
            </Field>
            <Field label="Status" htmlFor="readinglist-status" error={formErrors.status}>
              <select id="readinglist-status" className="field-input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                {['draft', 'published', 'archived'].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Create list'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(managing)}
        onClose={() => setManaging(null)}
        title={`Items · ${managing?.title || ''}`}
        description="Add, reorder, and remove books in this list."
        size="xl"
      >
        {detailError ? (
          <ErrorState message={detailError} onRetry={() => managing && loadDetail(managing)} />
        ) : (
          <div className="space-y-5">
            {isStaff && (
              <section className="rounded-xl border border-ink-200 p-4" aria-labelledby="add-item-heading">
                <h3 id="add-item-heading" className="text-sm font-bold text-ink-900">Add a book</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                  <Field label="Search catalogue" htmlFor="readinglist-book-search">
                    <input id="readinglist-book-search" type="search" className="field-input" value={bookQuery} onChange={(event) => setBookQuery(event.target.value)} placeholder="Title or author" />
                  </Field>
                  <Field label="Or book ID" htmlFor="readinglist-book-id">
                    <input id="readinglist-book-id" type="number" min="1" className="field-input sm:w-32" value={bookIdInput} onChange={(event) => setBookIdInput(event.target.value)} placeholder="ID" />
                  </Field>
                  <button type="button" className="btn-primary min-h-10" onClick={() => addItem(bookIdInput)} disabled={busy}>
                    {busy ? <Spinner size={16} /> : <Plus size={16} aria-hidden="true" />}
                    Add
                  </button>
                </div>
                <label htmlFor="readinglist-required" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-ink-800">
                  <input id="readinglist-required" type="checkbox" className="h-4 w-4 accent-brand-700" checked={requiredInput} onChange={(event) => setRequiredInput(event.target.checked)} />
                  Mark new items as required
                </label>
                <div className="scrollbar-thin mt-3 max-h-44 overflow-y-auto rounded-xl border border-ink-200">
                  {bookSearchLoading ? (
                    <div className="flex justify-center py-5"><Spinner size={20} className="text-brand-700" /></div>
                  ) : bookResults.length ? (
                    <ul className="divide-y divide-ink-100">
                      {bookResults.map((book) => (
                        <li key={book.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink-900">{book.title || `Book #${book.id}`}</p>
                            <p className="truncate text-xs text-ink-500">{book.author || 'Unknown author'} · ID {book.id}</p>
                          </div>
                          <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => addItem(book.id)} disabled={busy}>Add</button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-3 py-4 text-center text-xs text-ink-500">No books matched your search.</p>
                  )}
                </div>
              </section>
            )}

            <section className="surface-card overflow-hidden" aria-label="Books in this list">
              {detailLoading ? (
                <DataTable columns={itemColumns} rows={[]} loading />
              ) : (
                <>
                  <DataTable
                    dense
                    columns={isStaff ? itemColumns : itemColumns.slice(0, 4)}
                    rows={itemRows}
                    emptyTitle="No items yet"
                    emptyDescription={isStaff ? 'Add a book using the search above.' : 'This list does not have any books yet.'}
                    emptyIcon={BookOpen}
                  />
                  {isStaff && <p className="border-t border-ink-200 px-5 py-3 text-xs text-ink-500">Use the arrows to reorder. Remove will delete the item from the list.</p>}
                </>
              )}
            </section>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) await removeItem(deleteTarget);
          setDeleteTarget(null);
        }}
        title="Remove this book?"
        message={`“${deleteTarget?._title || ''}” will be removed from “${managing?.title || ''}”.`}
        confirmLabel="Remove book"
        loading={busy}
      />
    </div>
  );
}
