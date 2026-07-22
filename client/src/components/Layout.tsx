import { useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Monitor,
  Key,
  Layers,
  ScrollText,
  LogOut,
  Shield,
  User,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/licenses', label: 'Licenses', icon: Key },
  { to: '/plans', label: 'Plans', icon: Layers },
  { to: '/devices', label: 'Devices', icon: Monitor },
  { to: '/audit', label: 'Audit Log', icon: ScrollText },
];

function pageTitle(pathname: string) {
  if (pathname.startsWith('/profile')) return 'Profile';
  const match = nav.find((n) =>
    n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)
  );
  return match?.label || 'Payilo License';
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { email, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
    onNavigate?.();
  };

  return (
    <>
      <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 shadow-glow">
          <Shield className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold text-white">Payilo License</p>
          <p className="text-xs text-slate-400">Commercial Admin</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {nav.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) => (isActive ? 'nav-link-active' : 'nav-link-inactive')}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-800 p-4">
        <NavLink
          to="/profile"
          onClick={onNavigate}
          className={({ isActive }) =>
            `mb-3 block rounded-xl px-3 py-2 transition-colors ${
              isActive
                ? 'bg-brand-600/20 ring-1 ring-brand-500/40'
                : 'bg-slate-800/50 hover:bg-slate-800'
            }`
          }
          title="Open profile"
        >
          <p className="truncate text-xs text-slate-400">Signed in as</p>
          <p className="truncate text-sm font-medium text-slate-200">{email || 'Admin'}</p>
          <p className="mt-1 text-xs text-brand-400">View profile →</p>
        </NavLink>
        <button type="button" onClick={handleLogout} className="nav-link-inactive w-full">
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </>
  );
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const title = pageTitle(location.pathname);

  return (
    <div className="flex min-h-screen min-h-[100dvh] bg-surface-muted">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-surface-sidebar lg:flex">
        <SidebarContent />
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile sidebar drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface-sidebar shadow-2xl transition-transform duration-300 lg:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <button
          type="button"
          aria-label="Close menu"
          className="absolute right-3 top-4 rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
        <SidebarContent onNavigate={() => setMobileOpen(false)} />
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md lg:hidden">
          <button
            type="button"
            aria-label="Open menu"
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          </div>
          <button
            type="button"
            aria-label="Open profile"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 hover:bg-brand-200"
            onClick={() => navigate('/profile')}
          >
            <User className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="page-shell animate-slide-up">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
