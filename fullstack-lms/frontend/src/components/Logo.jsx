export default function Logo({ light = false, compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/90 p-1 shadow-sm ring-1 ring-ink-900/5">
        <img src="/wcbt-logo-mark.png" alt="" className="h-full w-full object-contain" />
      </span>
      <div className="min-w-0">
        <p className={`font-display text-lg font-bold leading-tight ${light ? 'text-white' : 'text-ink-900'}`}>
          Shelfwise
        </p>
        {!compact && (
          <p className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${light ? 'text-brand-100' : 'text-brand-700'}`}>
            WCBT Library
          </p>
        )}
      </div>
    </div>
  );
}
