import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumber } from '../utils/format.js';

export default function Pagination({ page = 1, limit = 20, total = 0, onPageChange }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.min(page, pages);
  const start = total === 0 ? 0 : (current - 1) * limit + 1;
  const end = Math.min(current * limit, total);

  return (
    <div className="flex flex-col gap-3 border-t border-ink-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-ink-500">
        Showing <span className="font-semibold text-ink-700">{formatNumber(start)}</span>–
        <span className="font-semibold text-ink-700">{formatNumber(end)}</span> of{' '}
        <span className="font-semibold text-ink-700">{formatNumber(total)}</span>
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary min-h-9 px-3"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          <span className="hidden sm:inline">Previous</span>
        </button>
        <span className="px-2 text-xs font-semibold text-ink-600">
          Page {current} of {pages}
        </span>
        <button
          type="button"
          className="btn-secondary min-h-9 px-3"
          disabled={current >= pages}
          onClick={() => onPageChange(current + 1)}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
