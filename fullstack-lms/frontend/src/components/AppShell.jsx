import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  Search,
  UserRound,
  X
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from './ToastProvider.jsx';
import { navItems, routeTitles } from '../config/navigation.js';
import { usePreferences } from '../config/preferences.js';
import Logo from './Logo.jsx';

function isActivePath(pathname, to) {
  if (to === '/dashboard') return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const { t } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const menuRef = useRef(null);

  useEffect(() => {
    setDrawerOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleItems = navItems.filter((item) => item.roles.includes(user.role));
  const bottomItems = visibleItems.slice(0, 4);
  const pageTitle = t(routeTitles[location.pathname] || 'Shelfwise');

  const navClassName = ({ isActive }) =>
    `group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
      isActive ? 'bg-brand-50 text-brand-800' : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900'
    }`;

  const handleSearch = (event) => {
    event.preventDefault();
    const query = search.trim();
    if (!query) return;
    navigate(`/books?q=${encodeURIComponent(query)}`);
    setSearch('');
  };

  const handleLogout = async () => {
    await logout();
    notify('You have been signed out.', 'success');
    navigate('/login', { replace: true });
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-[73px] shrink-0 items-center border-b border-ink-200 px-5">
        <Logo compact />
      </div>
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 py-5" aria-label="Primary navigation">
        <p className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-400">{t('Workspace')}</p>
        <ul className="space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) => navClassName({ isActive: isActivePath(location.pathname, item.to) && isActive })}
                  onClick={() => setDrawerOpen(false)}
                >
                  <Icon size={19} className="shrink-0" aria-hidden="true" />
                  <span className="flex-1">{t(item.label)}</span>
                  <ChevronRight size={15} className="text-ink-300 group-hover:text-ink-500" aria-hidden="true" />
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-ink-200 p-3">
        <div className="rounded-xl bg-brand-50 p-3">
          <p className="text-xs font-bold text-brand-900">{user.name}</p>
          <p className="mt-0.5 truncate text-xs capitalize text-brand-700">{user.role}</p>
        </div>
        <button type="button" onClick={handleLogout} className="btn-ghost mt-2 w-full justify-start">
          <LogOut size={17} aria-hidden="true" />
          {t('Sign out')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[110] focus:rounded-lg focus:bg-brand-700 focus:px-4 focus:py-2 focus:text-white"
      >
        {t('Skip to content')}
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-ink-200 bg-white lg:block">
        {sidebarContent}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-ink-900/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
            aria-label={t('Close navigation')}
          />
          <aside className="absolute inset-y-0 left-0 w-[min(18rem,88vw)] bg-white shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-4 z-10 rounded-lg p-2 text-ink-500 hover:bg-ink-100"
              aria-label={t('Close navigation')}
            >
              <X size={18} aria-hidden="true" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex h-[73px] max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-700 hover:bg-ink-100 lg:hidden"
              aria-label={t('Open navigation')}
            >
              <Menu size={20} aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brand-700">Shelfwise</p>
              <h2 className="truncate font-display text-lg font-bold leading-tight text-ink-900 sm:text-xl">{pageTitle}</h2>
            </div>

            <form onSubmit={handleSearch} className="relative hidden w-64 xl:block">
              <label htmlFor="global-search" className="sr-only">
                {t('Search books')}
              </label>
              <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                id="global-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('Search books…')}
                className="field-input min-h-10 pl-10"
              />
            </form>

            <NavLink
              to={user.role === 'member' ? '/fines' : '/reports'}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-600 hover:bg-ink-100 hover:text-ink-900"
              aria-label={t(user.role === 'member' ? 'View my fines' : 'View reports')}
            >
              <Bell size={19} aria-hidden="true" />
            </NavLink>

            <div className="relative shrink-0" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex min-h-11 items-center gap-2 rounded-xl px-1.5 hover:bg-ink-100"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                  {user.name?.slice(0, 1).toUpperCase() || 'U'}
                </span>
                <span className="hidden text-left sm:block">
                  <span className="block max-w-[120px] truncate text-xs font-bold text-ink-900">{user.name}</span>
                  <span className="block text-[11px] capitalize text-ink-500">{user.role}</span>
                </span>
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-ink-200 bg-white py-1.5 shadow-xl"
                >
                  <div className="border-b border-ink-100 px-4 py-3">
                    <p className="truncate text-sm font-bold text-ink-900">{user.name}</p>
                    <p className="truncate text-xs text-ink-500">{user.email}</p>
                  </div>
                  <NavLink to="/dashboard" role="menuitem" className="flex min-h-11 items-center gap-2 px-4 text-sm text-ink-700 hover:bg-ink-100">
                    <UserRound size={16} aria-hidden="true" />
                    {t('My workspace')}
                  </NavLink>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-sm text-red-700 hover:bg-red-50"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    {t('Sign out')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12">
          <Outlet />
        </main>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto flex max-w-md items-stretch justify-around">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex min-h-16 min-w-16 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold ${
                    isActivePath(location.pathname, item.to) && isActive ? 'text-brand-700' : 'text-ink-500'
                  }`
                }
              >
                <Icon size={20} aria-hidden="true" />
                <span className="max-w-full truncate">{t(item.label)}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-16 min-w-16 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold text-ink-500"
          >
            <Menu size={20} aria-hidden="true" />
            <span>{t('More')}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
