import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, MessageSquare, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, titleCase } from '../utils/format.js';

const EMPTY_FORM = { book_id: '', book_label: '', loan_id: '', rating: 5, title: '', body: '' };
const PAGE_SIZE = 12;

function reviewId(row) {
  return row?.id ?? row?.review_id;
}

function starsOf(row) {
  return Number(row?.rating ?? row?.stars ?? 0) || 0;
}

function Stars({ value, size = 15 }) {
  const rating = Number(value) || 0;
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((number) => (
        <Star
          key={number}
          size={size}
          className={number <= Math.round(rating) ? 'fill-amber-400 text-amber-400' : 'text-ink-300'}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function StarInput({ value, onChange }) {
  const rating = Number(value) || 0;
  return (
    <div role="radiogroup" aria-labelledby="review-rating-label" className="flex items-center gap-1">
      <span id="review-rating-label" className="sr-only">Rating from 1 to 5 stars</span>
      {[1, 2, 3, 4, 5].map((number) => (
        <button
          key={number}
          type="button"
          role="radio"
          aria-checked={rating === number}
          aria-label={`${number} star${number === 1 ? '' : 's'}`}
          onClick={() => onChange(number)}
          className="rounded-lg p-1 transition-colors hover:bg-amber-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          <Star size={26} className={number <= rating ? 'fill-amber-400 text-amber-400' : 'text-ink-300'} aria-hidden="true" />
        </button>
      ))}
      <span className="ml-2 text-sm font-bold tabular-nums text-ink-700">{rating}/5</span>
    </div>
  );
}

function BookPicker({ value, label, onChange }) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api('/books', { params: { q: debouncedQuery, limit: 20 } })
      .then((response) => {
        if (active) setBooks(unwrap(response) || []);
      })
      .catch(() => {
        if (active) setBooks([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  return (
    <div className="space-y-2">
      <Field label="Choose a book" htmlFor="review-book-search" hint="Search the catalogue, or enter a book ID below.">
        <input
          id="review-book-search"
          type="search"
          className="field-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by title or author"
        />
      </Field>
      <div className="scrollbar-thin max-h-44 overflow-y-auto rounded-xl border border-ink-200 bg-white">
        {loading ? (
          <div className="flex justify-center py-6"><Spinner size={20} className="text-brand-700" /></div>
        ) : books.length ? (
          <ul className="divide-y divide-ink-100">
            {books.map((book) => (
              <li key={book.id}>
                <button
                  type="button"
                  onClick={() => onChange(String(book.id), book.title || `Book #${book.id}`)}
                  aria-pressed={String(value) === String(book.id)}
                  className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-brand-50 ${
                    String(value) === String(book.id) ? 'bg-brand-50' : ''
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink-900">{book.title || `Book #${book.id}`}</span>
                    <span className="block truncate text-xs text-ink-500">{book.author || 'Unknown author'}</span>
                  </span>
                  {String(value) === String(book.id) && <Star size={15} className="shrink-0 fill-brand-600 text-brand-600" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3 py-5 text-center text-xs text-ink-500">No books matched. Try another search or enter the ID manually.</p>
        )}
      </div>
      {value && (
        <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800" aria-live="polite">
          Selected: {label || `Book #${value}`} (ID {value})
        </p>
      )}
      <Field label="Or enter a book ID" htmlFor="review-book-id" hint="Use this when the book is not in the catalogue search.">
        <input
          id="review-book-id"
          type="number"
          min="1"
          className="field-input"
          value={value}
          onChange={(event) => onChange(event.target.value, label)}
          placeholder="e.g. 42"
        />
      </Field>
    </div>
  );
}

export default function Reviews() {
  const { user, isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('popular');

  const [popularRows, setPopularRows] = useState([]);
  const [popularSummary, setPopularSummary] = useState({});
  const [popularLoading, setPopularLoading] = useState(false);
  const [popularError, setPopularError] = useState('');

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0 });
  const [filters, setFilters] = useState({ q: '', status: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [mine, setMine] = useState([]);
  const [mineLoading, setMineLoading] = useState(false);
  const [mineError, setMineError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [statusTarget, setStatusTarget] = useState(null);
  const [statusForm, setStatusForm] = useState({ status: 'published', decision_notes: '' });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const loadPopular = useCallback(async () => {
    setPopularLoading(true);
    setPopularError('');
    try {
      const payload = unwrap(await api('/reviews/popular')) || {};
      const list = Array.isArray(payload)
        ? payload
        : payload.reviews || payload.books || payload.rows || payload.top || [];
      setPopularRows(Array.isArray(list) ? list : []);
      setPopularSummary(Array.isArray(payload) ? {} : payload.summary || payload);
    } catch (requestError) {
      setPopularError(requestError.message);
    } finally {
      setPopularLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/reviews', {
        params: { q: debouncedQuery, status: filters.status, page, limit: PAGE_SIZE }
      });
      setRows(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: PAGE_SIZE, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, filters.status, page]);

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError('');
    try {
      const payload = unwrap(await api('/reviews/mine')) || [];
      setMine(Array.isArray(payload) ? payload : payload.reviews || payload.rows || []);
    } catch (requestError) {
      setMineError(requestError.message);
      setMine([]);
    } finally {
      setMineLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'popular') loadPopular();
    if (tab === 'all') loadAll();
    if (tab === 'mine') loadMine();
  }, [tab, loadPopular, loadAll, loadMine]);

  const userKey = user?.id ?? user?.user_id;
  const isMine = (row) => {
    if (row?.is_mine || row?.mine || row?.owned_by_me) return true;
    if (userKey === undefined || userKey === null) return false;
    return [row?.member_id, row?.user_id, row?.created_by, row?.author_id].some(
      (value) => value !== undefined && value !== null && String(value) === String(userKey)
    );
  };

  const computedAverage = popularRows.length
    ? popularRows.reduce((sum, row) => sum + starsOf(row), 0) / popularRows.length
    : 0;
  const averageRating = Number(popularSummary.average_rating ?? popularSummary.avg_rating ?? computedAverage ?? 0) || 0;
  const totalReviews = Number(popularSummary.total_reviews ?? popularSummary.review_count ?? popularSummary.count ?? popularRows.length) || 0;

  const changeTab = (nextTab) => {
    setTab(nextTab);
    setPage(1);
  };

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (review) => {
    setEditing(review);
    setForm({
      book_id: String(review.book_id ?? review.book?.id ?? ''),
      book_label: review.book_title || review.book?.title || review.title || '',
      loan_id: review.loan_id ? String(review.loan_id) : '',
      rating: starsOf(review) || 5,
      title: review.title || review.review_title || review.headline || review.subject || '',
      body: review.body || review.content || review.text || ''
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const saveReview = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    const bookId = Number(form.book_id);
    const rating = Number(form.rating);
    if (!Number.isInteger(bookId) || bookId < 1) nextErrors.book_id = 'Choose a book first.';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) nextErrors.rating = 'Select a rating from 1 to 5 stars.';
    if (!form.body.trim()) nextErrors.body = 'Write a short review.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      book_id: bookId,
      rating,
      title: form.title.trim() || undefined,
      body: form.body.trim()
    };
    if (form.loan_id && Number.isInteger(Number(form.loan_id))) payload.loan_id = Number(form.loan_id);

    setSaving(true);
    try {
      if (editing) {
        await api(`/reviews/${reviewId(editing)}`, { method: 'PATCH', body: payload });
        notify('Review updated.', 'success');
      } else {
        await api('/reviews', { method: 'POST', body: payload });
        notify('Your review was published.', 'success');
      }
      setFormOpen(false);
      await Promise.all([loadPopular(), loadMine(), tab === 'all' ? loadAll() : Promise.resolve()]);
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

  const openStatus = (review) => {
    setStatusTarget(review);
    setStatusForm({
      status: String(review.status || 'published').toLowerCase() === 'hidden' ? 'hidden' : 'published',
      decision_notes: review.decision_notes || review.moderation_notes || ''
    });
  };

  const saveStatus = async (event) => {
    event.preventDefault();
    if (!statusTarget) return;
    setBusy(true);
    try {
      await api(`/reviews/${reviewId(statusTarget)}/status`, {
        method: 'PATCH',
        body: { status: statusForm.status, decision_notes: statusForm.decision_notes.trim() || undefined }
      });
      notify(`Review ${statusForm.status}.`, 'success');
      setStatusTarget(null);
      await Promise.all([loadPopular(), loadAll(), loadMine()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteReview = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api(`/reviews/${reviewId(deleteTarget)}`, { method: 'DELETE' });
      notify('Review deleted.', 'success');
      setDeleteTarget(null);
      await Promise.all([loadPopular(), loadMine(), tab === 'all' ? loadAll() : Promise.resolve()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reviewTitle = (row) => row.review_title || row.headline || row.subject || row.title || '';

  const allColumns = [
    {
      key: 'book',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.book_title || row.book?.title || `Book #${row.book_id ?? '—'}`}</p>
          <p className="truncate text-xs text-ink-500">{row.book_author || row.book?.author || 'Unknown author'}</p>
        </div>
      )
    },
    {
      key: 'review',
      label: 'Review',
      render: (row) => (
        <div className="min-w-0">
          {reviewTitle(row) && <p className="truncate font-semibold text-ink-800">{reviewTitle(row)}</p>}
          <p className="line-clamp-2 max-w-md text-xs text-ink-600">{row.body || row.content || '—'}</p>
        </div>
      )
    },
    { key: 'rating', label: 'Rating', render: (row) => <Stars value={starsOf(row)} /> },
    {
      key: 'member',
      label: 'By',
      render: (row) => (
        <span className="text-xs font-semibold text-ink-700">
          {row.member_name || row.user_name || row.author_name || (isMine(row) ? 'You' : 'Member')}
        </span>
      )
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={String(row.status || 'published').toLowerCase()} label={titleCase(row.status || 'published')} />
    },
    { key: 'created_at', label: 'Date', render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          {isStaff && (
            <button
              type="button"
              className="btn-ghost min-h-9 px-2"
              onClick={() => openStatus(row)}
              aria-label={`Change visibility of review for ${row.book_title || `book #${row.book_id}`}`}
              title="Change visibility"
            >
              {String(row.status || 'published').toLowerCase() === 'hidden' ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
            </button>
          )}
          {isMine(row) && (
            <>
              <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openEdit(row)} aria-label="Edit your review" title="Edit review">
                <Pencil size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
                onClick={() => setDeleteTarget(row)}
                aria-label="Delete your review"
                title="Delete review"
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )
    }
  ];

  const reviewCard = (row) => (
    <article key={reviewId(row) ?? row.book_id} className="surface-card flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold leading-snug text-ink-900">
            {row.book_title || row.book?.title || `Book #${row.book_id ?? '—'}`}
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">{row.book_author || row.book?.author || 'Unknown author'}</p>
        </div>
        <StatusBadge status={String(row.status || 'published').toLowerCase()} label={titleCase(row.status || 'published')} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Stars value={starsOf(row)} />
        {reviewTitle(row) && <p className="font-bold text-ink-800">{reviewTitle(row)}</p>}
      </div>
      <p className="mt-3 line-clamp-4 flex-1 text-sm leading-relaxed text-ink-600">{row.body || row.content || 'No review text provided.'}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
        <span className="mr-auto text-xs text-ink-500">
          {row.member_name || row.user_name || (isMine(row) ? 'You' : 'Member')} · {formatDate(row.created_at)}
        </span>
        {isStaff && (
          <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openStatus(row)}>
            {String(row.status || 'published').toLowerCase() === 'hidden' ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
            {String(row.status || 'published').toLowerCase() === 'hidden' ? 'Publish' : 'Hide'}
          </button>
        )}
        {isMine(row) && (
          <>
            <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openEdit(row)}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            <button
              type="button"
              className="btn-ghost min-h-9 px-2 text-red-600 hover:bg-red-50"
              onClick={() => setDeleteTarget(row)}
              aria-label={`Delete review for ${row.book_title || `book #${row.book_id}`}`}
              title="Delete review"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </article>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Community"
        title="Book reviews"
        description="Share what you thought of a book, discover highly rated reads, and moderate community feedback."
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            Write a review
          </button>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Review views">
        {[
          { id: 'popular', label: 'Most Loved' },
          { id: 'all', label: 'All Reviews' },
          { id: 'mine', label: 'My Reviews' }
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => changeTab(item.id)}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === item.id ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'popular' && (
        <div className="space-y-5">
          <section className="grid gap-4 sm:grid-cols-2" aria-label="Review highlights">
            <StatCard
              label="Average rating"
              value={<span className="inline-flex items-center gap-2">{averageRating.toFixed(1)} <Stars value={averageRating} size={18} /></span>}
              icon={Star}
              tone="amber"
              hint="Across highlighted reviews"
            />
            <StatCard label="Reviews counted" value={totalReviews} icon={MessageSquare} tone="brand" hint="Community ratings so far" />
          </section>
          {popularError ? (
            <div className="surface-card overflow-hidden"><ErrorState message={popularError} onRetry={loadPopular} /></div>
          ) : popularLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((index) => <div key={index} className="surface-card h-56 animate-pulse bg-ink-50" />)}
            </div>
          ) : popularRows.length ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{popularRows.map(reviewCard)}</div>
          ) : (
            <div className="surface-card overflow-hidden">
              <EmptyState icon={Star} title="No highlighted reviews yet" description="Highly rated books will appear here once members start reviewing." />
            </div>
          )}
        </div>
      )}

      {tab === 'all' && (
        <div className="space-y-5">
          <div className="surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <SearchField value={filters.q} onChange={(value) => updateFilter('q', value)} placeholder="Search reviews or books" className="sm:max-w-xs" />
            <select
              className="field-input sm:w-44"
              value={filters.status}
              onChange={(event) => updateFilter('status', event.target.value)}
              aria-label="Filter by review status"
            >
              <option value="">All statuses</option>
              {['published', 'hidden'].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
            </select>
            {(filters.q || filters.status) && (
              <button type="button" className="btn-ghost self-start" onClick={() => setFilters({ q: '', status: '' })}>Clear filters</button>
            )}
          </div>
          <div className="surface-card overflow-hidden">
            {error ? (
              <ErrorState message={error} onRetry={loadAll} />
            ) : (
              <>
                <DataTable
                  columns={allColumns}
                  rows={rows}
                  loading={loading}
                  emptyTitle="No reviews found"
                  emptyDescription="Try another search, or be the first to write a review."
                  emptyIcon={MessageSquare}
                  emptyAction={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" /> Write a review</button>}
                />
                {!loading && <Pagination page={pagination.page || page} limit={pagination.limit || PAGE_SIZE} total={pagination.total || 0} onPageChange={setPage} />}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'mine' && (
        <div className="space-y-5">
          {mineError ? (
            <div className="surface-card overflow-hidden"><ErrorState message={mineError} onRetry={loadMine} /></div>
          ) : mineLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((index) => <div key={index} className="surface-card h-56 animate-pulse bg-ink-50" />)}
            </div>
          ) : mine.length ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{mine.map(reviewCard)}</div>
          ) : (
            <div className="surface-card overflow-hidden">
              <EmptyState
                icon={MessageSquare}
                title="You have not reviewed a book yet"
                description="Write a review after finishing a book to share your thoughts with the community."
                action={<button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} aria-hidden="true" /> Write a review</button>}
              />
            </div>
          )}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit your review' : 'Write a review'}
        description={editing ? 'Update your rating or thoughts.' : 'Rate a book and tell other readers what you thought.'}
        size="lg"
      >
        <form onSubmit={saveReview} noValidate className="space-y-4">
          {formErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formErrors.form}</div>}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-ink-800">Book <span className="ml-0.5 text-danger" aria-hidden="true">*</span></p>
            {formErrors.book_id && <p className="mb-1.5 text-xs font-medium text-red-600" role="alert">{formErrors.book_id}</p>}
            <BookPicker
              value={form.book_id}
              label={form.book_label}
              onChange={(id, label) => setForm((current) => ({ ...current, book_id: id, book_label: label }))}
            />
          </div>
          <Field label="Rating" htmlFor="review-rating-label" error={formErrors.rating} required>
            <StarInput value={form.rating} onChange={(rating) => setForm((current) => ({ ...current, rating }))} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Headline" htmlFor="review-title" error={formErrors.title} hint="Optional short summary.">
              <input
                id="review-title"
                className="field-input"
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                placeholder="A quiet, thoughtful read"
              />
            </Field>
            <Field label="Loan ID" htmlFor="review-loan" error={formErrors.loan_id} hint="Optional link to a completed loan.">
              <input
                id="review-loan"
                type="number"
                min="1"
                className="field-input"
                value={form.loan_id}
                onChange={(event) => setForm((current) => ({ ...current, loan_id: event.target.value }))}
                placeholder="e.g. 18"
              />
            </Field>
          </div>
          <Field label="Your review" htmlFor="review-body" error={formErrors.body} required>
            <textarea
              id="review-body"
              rows={5}
              className="field-input resize-y"
              value={form.body}
              onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))}
              placeholder="What did you enjoy? Who would you recommend it to?"
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              {editing ? 'Save changes' : 'Publish review'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title="Moderate review"
        description={statusTarget ? `Review of ${statusTarget.book_title || `book #${statusTarget.book_id}`}` : undefined}
        size="sm"
      >
        <form onSubmit={saveStatus} className="space-y-4">
          <Field label="Visibility" htmlFor="review-status" required>
            <select
              id="review-status"
              className="field-input"
              value={statusForm.status}
              onChange={(event) => setStatusForm({ ...statusForm, status: event.target.value })}
            >
              <option value="published">Published</option>
              <option value="hidden">Hidden</option>
            </select>
          </Field>
          <Field label="Decision notes" htmlFor="review-notes" hint="Optional note explaining the moderation decision.">
            <textarea
              id="review-notes"
              rows={3}
              className="field-input resize-y"
              value={statusForm.decision_notes}
              onChange={(event) => setStatusForm({ ...statusForm, decision_notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setStatusTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner size={16} />}
              Save visibility
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={deleteReview}
        title="Delete this review?"
        message={`Your review of “${deleteTarget?.book_title || `book #${deleteTarget?.book_id ?? ''}`}” will be permanently removed.`}
        confirmLabel="Delete review"
        loading={busy}
      />
    </div>
  );
}
