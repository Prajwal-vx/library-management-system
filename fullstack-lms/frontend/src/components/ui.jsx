import { AlertCircle, Inbox, LoaderCircle, SearchX } from 'lucide-react';
import { titleCase } from '../utils/format.js';

export function Spinner({ size = 18, className = '' }) {
  return <LoaderCircle size={size} className={`animate-spin ${className}`} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading' }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas text-ink-600">
      <Spinner size={28} className="text-brand-700" />
      <p className="text-sm font-medium">{label}…</p>
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-brand-700">{eyebrow}</p>}
        <h1 className="font-display text-2xl font-bold leading-tight text-ink-900 sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONE_CLASSES = {
  brand: 'bg-brand-100 text-brand-800',
  teal: 'bg-brand-50 text-brand-800',
  amber: 'bg-accent-100 text-accent-700',
  red: 'bg-red-100 text-red-700',
  green: 'bg-emerald-100 text-emerald-700',
  blue: 'bg-sky-100 text-sky-700',
  slate: 'bg-ink-100 text-ink-700'
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'brand' }) {
  return (
    <div className="surface-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">{value}</p>
          {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
        </div>
        {Icon && (
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONE_CLASSES[tone] || TONE_CLASSES.slate}`}>
            <Icon size={19} aria-hidden="true" />
          </span>
        )}
      </div>
    </div>
  );
}

const STATUS_TONES = {
  available: 'bg-emerald-100 text-emerald-800',
  issued: 'bg-sky-100 text-sky-800',
  reserved: 'bg-accent-100 text-accent-700',
  lost: 'bg-red-100 text-red-700',
  damaged: 'bg-orange-100 text-orange-800',
  active: 'bg-emerald-100 text-emerald-800',
  deactivated: 'bg-ink-100 text-ink-700',
  pending: 'bg-accent-100 text-accent-700',
  ready: 'bg-violet-100 text-violet-800',
  fulfilled: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-ink-100 text-ink-700',
  expired: 'bg-ink-100 text-ink-700',
  returned: 'bg-emerald-100 text-emerald-800',
  unpaid: 'bg-red-100 text-red-700',
  paid: 'bg-emerald-100 text-emerald-800',
  waived: 'bg-ink-100 text-ink-700',
  good: 'bg-emerald-100 text-emerald-800',
  admin: 'bg-brand-100 text-brand-800',
  librarian: 'bg-sky-100 text-sky-800',
  member: 'bg-ink-100 text-ink-700'
};

export function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  return <span className={`badge ${STATUS_TONES[key] || 'bg-ink-100 text-ink-700'}`}>{label || titleCase(key) || '—'}</span>;
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', description, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700">
        <Icon size={22} aria-hidden="true" />
      </span>
      <h3 className="text-base font-bold text-ink-900">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-600">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-red-50 text-red-600">
        <AlertCircle size={22} aria-hidden="true" />
      </span>
      <h3 className="text-base font-bold text-ink-900">We could not load this section</h3>
      <p className="mt-1.5 max-w-md text-sm text-ink-600">{message}</p>
      {onRetry && (
        <button type="button" className="btn-secondary mt-5" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Field({ label, htmlFor, error, hint, required, children, className = '' }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink-800">
        {label}
        {required && <span className="ml-0.5 text-danger" aria-hidden="true">*</span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="mt-1.5 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder = 'Search…', label = 'Search', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <SearchX size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
      <label htmlFor="table-search" className="sr-only">
        {label}
      </label>
      <input
        id="table-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="field-input pl-10"
      />
    </div>
  );
}
