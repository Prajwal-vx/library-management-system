import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Eye, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const EMPTY_FORM = {
  title: '',
  author: '',
  isbn: '',
  category_id: '',
  publisher_id: '',
  shelf_id: '',
  shelf_location: '',
  shelf_row: '',
  shelf_level: '',
  cover_image_url: '',
  pages: '',
  price: '',
  tags: '',
  description: '',
  reading_level: '',
  language: 'English',
  total_copies: 1
};

export default function Books() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [books, setBooks] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [filters, setFilters] = useState({ q: '', category: '', available: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lookups, setLookups] = useState({ categories: [], publishers: [], shelves: [] });

  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [copiesBook, setCopiesBook] = useState(null);
  const [copiesOpen, setCopiesOpen] = useState(false);
  const [copiesLoading, setCopiesLoading] = useState(false);
  const [barcodes, setBarcodes] = useState('');
  const [copyToDelete, setCopyToDelete] = useState(null);
  const [bookToRetire, setBookToRetire] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/books', {
        params: {
          q: debouncedQuery,
          category: filters.category,
          available: filters.available,
          page,
          limit: 20
        }
      });
      setBooks(unwrap(response));
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.category, filters.available, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isStaff) return;
    Promise.all(['categories', 'publishers', 'shelves'].map((type) => api(`/lookups/${type}`)))
      .then((responses) =>
        setLookups({
          categories: unwrap(responses[0]),
          publishers: unwrap(responses[1]),
          shelves: unwrap(responses[2])
        })
      )
      .catch(() => {});
  }, [isStaff]);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setEditingBook(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setBookModalOpen(true);
  };

  const openEdit = (book) => {
    setEditingBook(book);
    setForm({
      title: book.title || '',
      author: book.author || '',
      isbn: book.isbn || '',
      category_id: book.category_id || '',
      publisher_id: book.publisher_id || '',
      shelf_id: book.shelf_id || '',
      shelf_location: book.shelf_location || '',
      shelf_row: book.shelf_row || '',
      shelf_level: book.shelf_level || '',
      cover_image_url: book.cover_image_url || '',
      pages: book.pages || '',
      price: book.price || '',
      tags: book.tags || '',
      description: book.description || '',
      reading_level: book.reading_level || '',
      language: book.language || 'English',
      total_copies: book.total_copies || 1
    });
    setFormErrors({});
    setBookModalOpen(true);
  };

  const saveBook = async (event) => {
    event.preventDefault();
    setFormErrors({});
    if (!form.title.trim() || !form.author.trim() || !form.isbn.trim()) {
      setFormErrors({ form: 'Title, author, and ISBN are required.' });
      return;
    }

    const payload = {
      title: form.title.trim(),
      author: form.author.trim(),
      isbn: form.isbn.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      publisher_id: form.publisher_id ? Number(form.publisher_id) : null,
      shelf_id: form.shelf_id ? Number(form.shelf_id) : null,
      shelf_location: form.shelf_location.trim() || null,
      shelf_row: form.shelf_row.trim() || null,
      shelf_level: form.shelf_level.trim() || null,
      cover_image_url: form.cover_image_url.trim() || null,
      pages: form.pages === '' ? null : Number(form.pages),
      price: form.price === '' ? null : Number(form.price),
      tags: form.tags.trim() || null,
      description: form.description.trim() || null,
      reading_level: form.reading_level.trim() || null,
      language: form.language.trim() || 'English',
      total_copies: Number(form.total_copies)
    };

    setSaving(true);
    try {
      if (editingBook) {
        delete payload.total_copies;
        await api(`/books/${editingBook.id}`, { method: 'PATCH', body: payload });
        notify('Book details updated.', 'success');
      } else {
        await api('/books', { method: 'POST', body: payload });
        notify('Book added to the catalogue.', 'success');
      }
      setBookModalOpen(false);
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

  const retireBook = async () => {
    if (!bookToRetire) return;
    setBusy(true);
    try {
      await api(`/books/${bookToRetire.id}`, { method: 'DELETE' });
      notify('Book retired. Its history is preserved.', 'success');
      setBookToRetire(null);
      await load();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const loadCopies = async (bookId) => {
    setCopiesLoading(true);
    try {
      setCopiesBook(unwrap(await api(`/books/${bookId}`)));
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setCopiesLoading(false);
    }
  };

  const openCopies = async (book) => {
    setCopiesOpen(true);
    setBarcodes('');
    await loadCopies(book.id);
  };

  const addCopies = async (event) => {
    event.preventDefault();
    const list = barcodes
      .split(/[\n,]+/)
      .map((barcode) => barcode.trim())
      .filter(Boolean);
    if (!list.length) {
      notify('Enter at least one barcode.', 'warning');
      return;
    }
    setBusy(true);
    try {
      await api(`/books/${copiesBook.id}/copies`, { method: 'POST', body: { barcodes: list } });
      notify(`${list.length} copy/copies added.`, 'success');
      setBarcodes('');
      await Promise.all([loadCopies(copiesBook.id), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateCopyStatus = async (copy, status) => {
    try {
      await api(`/books/${copiesBook.id}/copies/${copy.id}`, { method: 'PATCH', body: { status } });
      notify('Copy status updated.', 'success');
      await Promise.all([loadCopies(copiesBook.id), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const deleteCopy = async () => {
    if (!copyToDelete) return;
    setBusy(true);
    try {
      await api(`/books/${copiesBook.id}/copies/${copyToDelete.id}`, { method: 'DELETE' });
      notify('Copy removed.', 'success');
      setCopyToDelete(null);
      await Promise.all([loadCopies(copiesBook.id), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'title',
      label: 'Book',
      render: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          {row.cover_image_url ? (
            <img src={row.cover_image_url} alt="" className="h-11 w-9 shrink-0 rounded-md object-cover" loading="lazy" />
          ) : (
            <span className="grid h-11 w-9 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700">
              <BookOpen size={18} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-bold text-ink-900">{row.title}</p>
            <p className="truncate text-xs text-ink-500">{row.author}</p>
          </div>
        </div>
      )
    },
    { key: 'isbn', label: 'ISBN', render: (row) => <span className="font-mono text-xs text-ink-600">{row.isbn}</span> },
    { key: 'category_name', label: 'Category', render: (row) => <span className="text-ink-700">{row.category_name || 'Uncategorised'}</span> },
    {
      key: 'copies',
      label: 'Copies',
      render: (row) => (
        <span className="tabular-nums text-ink-700">
          <span className="font-bold">{row.available_copies}</span> / {row.total_copies}
        </span>
      )
    },
    {
      key: 'availability',
      label: 'Availability',
      render: (row) =>
        Number(row.available_copies) > 0 ? <StatusBadge status="available" /> : <StatusBadge status="issued" label="All on loan" />
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <button type="button" onClick={() => openCopies(row)} className="btn-ghost min-h-9 px-2" aria-label={`View copies of ${row.title}`} title="View copies">
            <Eye size={17} aria-hidden="true" />
          </button>
          {isStaff && (
            <>
              <button type="button" onClick={() => openEdit(row)} className="btn-ghost min-h-9 px-2" aria-label={`Edit ${row.title}`} title="Edit">
                <Pencil size={17} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setBookToRetire(row)} className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50" aria-label={`Retire ${row.title}`} title="Retire">
                <Trash2 size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Catalogue"
        title="Books"
        description="Search the collection, check availability, and manage individual copies."
        actions={
          isStaff && (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              Add book
            </button>
          )
        }
      />

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search title, author, or ISBN" className="sm:max-w-xs" />
        <select
          value={filters.category}
          onChange={(event) => updateFilter('category', event.target.value)}
          className="field-input sm:w-48"
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          {lookups.categories.map((category) => (
            <option key={category.id} value={category.name}>
              {category.name}
            </option>
          ))}
        </select>
        <select
          value={filters.available}
          onChange={(event) => updateFilter('available', event.target.value)}
          className="field-input sm:w-44"
          aria-label="Filter by availability"
        >
          <option value="">Any availability</option>
          <option value="true">Available now</option>
          <option value="false">All on loan</option>
        </select>
        {(filters.q || filters.category || filters.available) && (
          <button
            type="button"
            className="btn-ghost self-start"
            onClick={() => {
              setFilters({ q: '', category: '', available: '' });
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={books}
              loading={loading}
              emptyTitle="No books found"
              emptyDescription="Try a different search or add a title to the catalogue."
              emptyIcon={BookOpen}
              emptyAction={
                isStaff ? (
                  <button type="button" className="btn-primary" onClick={openCreate}>
                    <Plus size={16} aria-hidden="true" />
                    Add book
                  </button>
                ) : null
              }
            />
            {!loading && (
              <Pagination
                page={pagination.page || page}
                limit={pagination.limit || 20}
                total={pagination.total || 0}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <Modal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        title={editingBook ? 'Edit book' : 'Add a book'}
        description={editingBook ? 'Update catalogue details for this title.' : 'Add a title and its copies to the catalogue.'}
        size="lg"
      >
        <form onSubmit={saveBook} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="book-title" error={formErrors.title} required>
              <input id="book-title" className="field-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </Field>
            <Field label="Author" htmlFor="book-author" error={formErrors.author} required>
              <input id="book-author" className="field-input" value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })} />
            </Field>
            <Field label="ISBN" htmlFor="book-isbn" error={formErrors.isbn} required>
              <input id="book-isbn" className="field-input" value={form.isbn} onChange={(event) => setForm({ ...form, isbn: event.target.value })} placeholder="9780132350884" />
            </Field>
            <Field label="Total copies" htmlFor="book-copies" error={formErrors.total_copies} hint={editingBook ? 'Use the Copies panel to add or remove copies.' : undefined}>
              <input
                id="book-copies"
                type="number"
                min="1"
                className="field-input"
                value={form.total_copies}
                onChange={(event) => setForm({ ...form, total_copies: event.target.value })}
                disabled={Boolean(editingBook)}
              />
            </Field>
            <Field label="Category" htmlFor="book-category">
              <select id="book-category" className="field-input" value={form.category_id} onChange={(event) => setForm({ ...form, category_id: event.target.value })}>
                <option value="">None</option>
                {lookups.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Publisher" htmlFor="book-publisher">
              <select id="book-publisher" className="field-input" value={form.publisher_id} onChange={(event) => setForm({ ...form, publisher_id: event.target.value })}>
                <option value="">None</option>
                {lookups.publishers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Shelf" htmlFor="book-shelf">
              <select id="book-shelf" className="field-input" value={form.shelf_id} onChange={(event) => setForm({ ...form, shelf_id: event.target.value })}>
                <option value="">None</option>
                {lookups.shelves.map((item) => <option key={item.id} value={item.id}>{item.name} {item.code ? `(${item.code})` : ''}</option>)}
              </select>
            </Field>
            <Field label="Shelf location" htmlFor="book-location">
              <input id="book-location" className="field-input" value={form.shelf_location} onChange={(event) => setForm({ ...form, shelf_location: event.target.value })} placeholder="A-03" />
            </Field>
            <Field label="Shelf row" htmlFor="book-row">
              <input id="book-row" className="field-input" value={form.shelf_row} onChange={(event) => setForm({ ...form, shelf_row: event.target.value })} placeholder="Row 4" />
            </Field>
            <Field label="Shelf level" htmlFor="book-level">
              <input id="book-level" className="field-input" value={form.shelf_level} onChange={(event) => setForm({ ...form, shelf_level: event.target.value })} placeholder="Level 2" />
            </Field>
            <Field label="Pages" htmlFor="book-pages">
              <input id="book-pages" type="number" min="1" className="field-input" value={form.pages} onChange={(event) => setForm({ ...form, pages: event.target.value })} placeholder="240" />
            </Field>
            <Field label="Replacement price" htmlFor="book-price">
              <input id="book-price" type="number" min="0" step="0.01" className="field-input" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} placeholder="25.00" />
            </Field>
            <Field label="Reading level" htmlFor="book-reading-level">
              <select id="book-reading-level" className="field-input" value={form.reading_level} onChange={(event) => setForm({ ...form, reading_level: event.target.value })}>
                <option value="">Any level</option>
                <option value="easy">Easy</option>
                <option value="standard">Standard</option>
                <option value="advanced">Advanced</option>
              </select>
            </Field>
            <Field label="Language" htmlFor="book-language">
              <input id="book-language" className="field-input" value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })} placeholder="English" />
            </Field>
            <Field label="Tags" htmlFor="book-tags" className="sm:col-span-2" hint="Comma-separated moods and themes used by the book finder.">
              <input id="book-tags" className="field-input" value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} placeholder="motivation, self-help, short" />
            </Field>
            <Field label="Cover image URL" htmlFor="book-cover" className="sm:col-span-2" error={formErrors.cover_image_url}>
              <input id="book-cover" className="field-input" value={form.cover_image_url} onChange={(event) => setForm({ ...form, cover_image_url: event.target.value })} placeholder="https://… or /cover.jpg" />
            </Field>
            <Field label="Description" htmlFor="book-description" className="sm:col-span-2">
              <textarea id="book-description" rows={3} className="field-input resize-y" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Short summary for readers" />
            </Field>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setBookModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editingBook ? 'Save changes' : 'Add book'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={copiesOpen}
        onClose={() => {
          setCopiesOpen(false);
          setCopiesBook(null);
        }}
        title={copiesBook ? `Copies · ${copiesBook.title}` : 'Copies'}
        description="Track barcodes and availability for this title."
        size="lg"
      >
        {copiesLoading || !copiesBook ? (
          <div className="flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-ink-50 p-3 text-center">
                <p className="text-xs text-ink-500">Total</p>
                <p className="text-lg font-bold tabular-nums text-ink-900">{copiesBook.total_copies}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3 text-center">
                <p className="text-xs text-emerald-700">Available</p>
                <p className="text-lg font-bold tabular-nums text-emerald-800">{copiesBook.available_copies}</p>
              </div>
              <div className="rounded-xl bg-sky-50 p-3 text-center">
                <p className="text-xs text-sky-700">On loan</p>
                <p className="text-lg font-bold tabular-nums text-sky-800">{copiesBook.copies.filter((copy) => copy.status === 'issued').length}</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-ink-200">
              <DataTable
                dense
                rowKey={(row) => row.id}
                rows={copiesBook.copies}
                columns={[
                  { key: 'barcode', label: 'Barcode', render: (row) => <span className="font-mono text-xs text-ink-800">{row.barcode}</span> },
                  { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
                  { key: 'acquired_at', label: 'Acquired', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.acquired_at)}</span> },
                  {
                    key: 'actions',
                    label: 'Actions',
                    headerClassName: 'text-right',
                    className: 'text-right',
                    render: (row) => isStaff ? (
                      <div className="flex items-center justify-end gap-1">
                        <select
                          value={row.status}
                          onChange={(event) => updateCopyStatus(row, event.target.value)}
                          className="min-h-9 rounded-lg border border-ink-300 bg-white px-2 text-xs"
                          aria-label={`Change status for ${row.barcode}`}
                        >
                          {['available', 'issued', 'reserved', 'lost', 'damaged'].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => setCopyToDelete(row)}
                          disabled={row.status !== 'available'}
                          className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
                          aria-label={`Remove copy ${row.barcode}`}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null
                  }
                ]}
                emptyTitle="No copies recorded"
                emptyDescription="Add copies to make this title borrowable."
              />
            </div>

            {isStaff && (
              <form onSubmit={addCopies} className="rounded-xl border border-dashed border-brand-300 bg-brand-50/50 p-4">
                <p className="mb-2 flex items-center gap-2 text-sm font-bold text-brand-900"><Package size={16} aria-hidden="true" /> Add copies</p>
                <Field label="Barcodes" htmlFor="new-barcodes" hint="One barcode per line, or separate with commas.">
                  <textarea
                    id="new-barcodes"
                    rows={3}
                    value={barcodes}
                    onChange={(event) => setBarcodes(event.target.value)}
                    className="field-input resize-y"
                    placeholder={'BCK-12345678-A1-001\nBCK-12345678-A1-002'}
                  />
                </Field>
                <button type="submit" className="btn-primary mt-3" disabled={busy}>
                  {busy && <Spinner size={16} />}
                  Add copies
                </button>
              </form>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(bookToRetire)}
        onClose={() => setBookToRetire(null)}
        onConfirm={retireBook}
        title="Retire this book?"
        message={`“${bookToRetire?.title || ''}” will be hidden from the catalogue. Existing loan and fine history will be preserved.`}
        confirmLabel="Retire book"
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(copyToDelete)}
        onClose={() => setCopyToDelete(null)}
        onConfirm={deleteCopy}
        title="Remove this copy?"
        message={`Copy ${copyToDelete?.barcode || ''} will be removed. Only available copies can be removed.`}
        confirmLabel="Remove copy"
        loading={busy}
      />
    </div>
  );
}
