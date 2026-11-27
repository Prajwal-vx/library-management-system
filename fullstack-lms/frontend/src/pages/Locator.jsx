import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Map, MapPin, Search, X } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import DataTable from '../components/DataTable.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatusBadge } from '../components/ui.jsx';

const GRID_COLUMNS = 8;
const EMPTY_FILTERS = { q: '', isbn: '', shelf_id: '' };

function present(value) {
  return value === undefined || value === null || value === '' ? null : String(value);
}

function availableCount(shelf) {
  return Number(shelf?.available_count ?? 0);
}

function locationText(book, shelves) {
  const shelf = shelves.find((item) => String(item.id) === String(book?.shelf_id)) || {};
  const floor = present(book.floor ?? shelf.floor);
  const zone = present(book.zone ?? shelf.zone);
  const aisle = present(book.aisle ?? shelf.aisle);
  const code = present(book.shelf_code ?? shelf.code ?? shelf.name);
  const row = present(book.map_row ?? shelf.map_row);
  const level = present(book.map_col ?? shelf.map_col);
  return [floor, zone, aisle, code, row ? `Row ${row}` : null, level ? `Level ${level}` : null]
    .filter(Boolean)
    .join(' · ') || 'Location not recorded';
}

export default function Locator() {
  const [shelves, setShelves] = useState([]);
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [shelvesError, setShelvesError] = useState('');

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [results, setResults] = useState([]);
  const [resultsLoading, setResultsLoading] = useState(true);
  const [resultsError, setResultsError] = useState('');

  const loadShelves = useCallback(async () => {
    setShelvesLoading(true);
    setShelvesError('');
    try {
      setShelves(unwrap(await api('/locator/shelves')) || []);
    } catch (requestError) {
      setShelvesError(requestError.message);
    } finally {
      setShelvesLoading(false);
    }
  }, []);

  const runSearch = useCallback(async (params) => {
    setResultsLoading(true);
    setResultsError('');
    try {
      setResults(unwrap(await api('/locator/search', { params })) || []);
    } catch (requestError) {
      setResultsError(requestError.message);
      setResults([]);
    } finally {
      setResultsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShelves();
    runSearch({});
  }, [loadShelves, runSearch]);

  const positionedShelves = useMemo(() => {
    const used = new Set();
    return shelves.map((shelf, index) => {
      let row = Number(shelf.map_row) || 0;
      let column = Number(shelf.map_col) || 0;
      if (row < 1 || column < 1) {
        row = Math.floor(index / GRID_COLUMNS) + 1;
        column = (index % GRID_COLUMNS) + 1;
      }
      column = Math.min(column, GRID_COLUMNS);
      while (used.has(`${row}-${column}`)) {
        column = column < GRID_COLUMNS ? column + 1 : 1;
        if (column === 1) row += 1;
      }
      used.add(`${row}-${column}`);
      return { ...shelf, gridRow: row, gridColumn: column };
    });
  }, [shelves]);

  const selectedShelf = shelves.find((shelf) => String(shelf.id) === String(filters.shelf_id)) || null;
  const hasFilters = Boolean(filters.q || filters.isbn || filters.shelf_id);

  const search = (event) => {
    event.preventDefault();
    runSearch(filters);
  };

  const selectShelf = (shelf) => {
    const next = { ...filters, shelf_id: String(shelf.id) };
    setFilters(next);
    runSearch(next);
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    runSearch({});
  };

  const columns = [
    {
      key: 'title',
      label: 'Book',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-bold text-ink-900">{row.title || 'Untitled'}</p>
          <p className="truncate text-xs text-ink-500">{row.author || 'Unknown author'}</p>
        </div>
      )
    },
    {
      key: 'location',
      label: 'Location',
      render: (row) => (
        <span className="flex items-center gap-1.5 text-ink-700">
          <MapPin size={15} className="shrink-0 text-brand-700" aria-hidden="true" />
          {locationText(row, shelves)}
        </span>
      )
    },
    {
      key: 'available',
      label: 'Availability',
      render: (row) =>
        Number(row.available_copies) > 0 ? (
          <StatusBadge status="available" label={`${row.available_copies} available`} />
        ) : (
          <StatusBadge status="issued" label="All on loan" />
        )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Find it"
        title="Shelf locator"
        description="Browse the floor map, pick a shelf, and see exactly where a book lives."
      />

      {shelvesError ? (
        <div className="surface-card mb-5">
          <ErrorState message={shelvesError} onRetry={loadShelves} />
        </div>
      ) : (
        <section className="surface-card mb-5" aria-labelledby="floor-map-heading">
          <div className="flex flex-col gap-2 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="floor-map-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                <Map size={18} className="text-brand-700" aria-hidden="true" />
                Library floor map
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">Select a shelf tile to filter the results below.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-600">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Books available</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> All on loan</span>
            </div>
          </div>

          {shelvesLoading ? (
            <div className="flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
          ) : positionedShelves.length ? (
            <div className="scrollbar-thin overflow-x-auto p-4">
              <div className="grid min-w-[640px] grid-cols-8 gap-2">
                {positionedShelves.map((shelf) => {
                  const selected = String(shelf.id) === String(filters.shelf_id);
                  const count = availableCount(shelf);
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => selectShelf(shelf)}
                      aria-pressed={selected}
                      aria-label={`${shelf.name || shelf.code || 'Shelf'}, floor ${shelf.floor || '—'}, zone ${shelf.zone || '—'}, ${count} available`}
                      style={{ gridColumn: shelf.gridColumn, gridRow: shelf.gridRow }}
                      className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition-colors ${
                        selected
                          ? 'border-brand-800 bg-brand-700 text-white shadow-lg'
                          : 'border-ink-200 bg-white text-ink-800 hover:border-brand-300 hover:bg-brand-50'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full ${count > 0 ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                      <span className="text-xs font-bold leading-tight">{shelf.code || shelf.name || `#${shelf.id}`}</span>
                      <span className={`text-[11px] leading-tight ${selected ? 'text-brand-100' : 'text-ink-500'}`}>
                        {count}/{Number(shelf.book_count ?? 0)} free
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyState icon={Map} title="No shelves mapped yet" description="Shelf locations will appear here once they are configured." />
          )}

          {selectedShelf && (
            <div className="border-t border-ink-200 bg-brand-50/40 px-5 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-ink-900">
                    {selectedShelf.name || selectedShelf.code || 'Selected shelf'} {selectedShelf.code ? `· ${selectedShelf.code}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-ink-600">
                    {[selectedShelf.floor ? `Floor ${selectedShelf.floor}` : null, selectedShelf.zone ? `Zone ${selectedShelf.zone}` : null,
                      selectedShelf.aisle ? `Aisle ${selectedShelf.aisle}` : null, selectedShelf.map_row ? `Row ${selectedShelf.map_row}` : null,
                      selectedShelf.map_col ? `Level ${selectedShelf.map_col}` : null].filter(Boolean).join(' · ') || 'No coordinates recorded'}
                  </p>
                  {selectedShelf.description && <p className="mt-2 max-w-xl text-xs text-ink-500">{selectedShelf.description}</p>}
                </div>
                <button type="button" className="btn-secondary self-start" onClick={clearFilters}>
                  <X size={16} aria-hidden="true" />
                  Clear shelf
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-ink-700">
                <span><strong className="font-bold">{Number(selectedShelf.book_count ?? 0)}</strong> titles</span>
                <span><strong className="font-bold">{availableCount(selectedShelf)}</strong> available copies</span>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="surface-card mb-5 p-4" aria-label="Search the shelves">
        <form onSubmit={search} className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <SearchField
            value={filters.q}
            onChange={(value) => setFilters({ ...filters, q: value })}
            placeholder="Title or author"
            label="Search books by title or author"
            className="lg:max-w-xs"
          />
          <Field label="ISBN" htmlFor="locator-isbn" className="lg:w-52">
            <input
              id="locator-isbn"
              type="search"
              className="field-input"
              value={filters.isbn}
              onChange={(event) => setFilters({ ...filters, isbn: event.target.value })}
              placeholder="978…"
            />
          </Field>
          <Field label="Shelf" htmlFor="locator-shelf" className="lg:w-56">
            <select
              id="locator-shelf"
              className="field-input"
              value={filters.shelf_id}
              onChange={(event) => {
                const next = { ...filters, shelf_id: event.target.value };
                setFilters(next);
                runSearch(next);
              }}
            >
              <option value="">All shelves</option>
              {shelves.map((shelf) => (
                <option key={shelf.id} value={shelf.id}>
                  {shelf.name || shelf.code || `Shelf ${shelf.id}`} {shelf.code ? `(${shelf.code})` : ''}
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" className="btn-primary self-start lg:mb-0">
            <Search size={16} aria-hidden="true" />
            Search
          </button>
          {hasFilters && (
            <button type="button" className="btn-ghost self-start lg:mb-0" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </form>
      </section>

      <section className="surface-card overflow-hidden" aria-labelledby="locator-results-heading">
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="locator-results-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <BookOpen size={18} className="text-brand-700" aria-hidden="true" />
              Matching books
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Shelf coordinates are shown as floor · zone · aisle · shelf · row · level.</p>
          </div>
          {!resultsLoading && <span className="badge bg-brand-100 text-brand-800">{results.length} results</span>}
        </div>
        {resultsError ? (
          <ErrorState message={resultsError} onRetry={() => runSearch(filters)} />
        ) : (
          <DataTable
            columns={columns}
            rows={results}
            loading={resultsLoading}
            emptyTitle="No books found"
            emptyDescription="Try another title, ISBN, or shelf selection."
            emptyIcon={BookOpen}
            emptyAction={hasFilters ? <button type="button" className="btn-secondary" onClick={clearFilters}>Clear filters</button> : null}
          />
        )}
      </section>
    </div>
  );
}
