import { useEffect } from 'react';
import { BookOpen, Search, ShieldCheck } from 'lucide-react';
import Logo from './Logo.jsx';

const HIGHLIGHTS = [
  { icon: Search, title: 'Find a title in seconds', text: 'Search the catalogue, check availability, and reserve in one place.' },
  { icon: BookOpen, title: 'Circulation made simple', text: 'Issue, return, and renew books with stock and fines kept in sync.' },
  { icon: ShieldCheck, title: 'Built for every role', text: 'Staff manage the library while members stay focused on their borrowing.' }
];

export default function AuthLayout({ title, subtitle, children, footer, fitViewport = false }) {
  useEffect(() => {
    if (!fitViewport) return undefined;

    const previousOverflow = document.body.style.overflow;
    const media = window.matchMedia('(max-width: 1023px)');
    const syncOverflow = () => {
      document.body.style.overflow = media.matches ? 'hidden' : previousOverflow;
    };

    syncOverflow();
    media.addEventListener?.('change', syncOverflow);
    return () => {
      media.removeEventListener?.('change', syncOverflow);
      document.body.style.overflow = previousOverflow;
    };
  }, [fitViewport]);

  return (
    <div className={`min-h-dvh bg-canvas lg:grid lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] ${fitViewport ? 'auth-fit' : ''}`}>
      <section className="relative hidden overflow-hidden bg-brand-900 px-10 py-9 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/10" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full border border-white/10" aria-hidden="true" />
        <div className="pointer-events-none absolute right-16 top-1/3 h-40 w-40 rounded-full bg-brand-700/40 blur-3xl" aria-hidden="true" />
        <div className="relative">
          <Logo light />
        </div>

        <div className="relative my-auto max-w-xl">
          <p className="mb-4 text-xs font-bold uppercase tracking-[0.24em] text-brand-200">West Coast Baptist Training</p>
          <h1 className="font-display text-4xl font-bold leading-[1.15] tracking-tight xl:text-[3.25rem]">
            A better home for every book.
          </h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-brand-100">
            Shelfwise keeps borrowing, reservations, and fines clear for everyone — from the circulation desk to the reader’s pocket.
          </p>

          <div className="mt-10 space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, title: itemTitle, text }) => (
              <div key={itemTitle} className="flex gap-3.5">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-brand-100">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-white">{itemTitle}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-brand-100/90">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-brand-200">© {new Date().getFullYear()} WCBT Library · Shelfwise</p>
      </section>

      <main className="flex min-h-dvh items-center justify-center px-4 py-8 sm:px-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="auth-logo mb-7 lg:hidden">
            <Logo />
          </div>
          <div className="surface-card auth-card p-6 shadow-xl shadow-ink-900/5 sm:p-8">
            <h2 className="font-display text-2xl font-bold text-ink-900">{title}</h2>
            {subtitle && <p className="auth-subtitle mt-2 text-sm leading-relaxed text-ink-600">{subtitle}</p>}
            <div className="auth-content mt-7">{children}</div>
          </div>
          {footer && <div className="auth-footer mt-6 text-center text-sm text-ink-600">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
