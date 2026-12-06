import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  SearchCode,
  Settings,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { cn, getInitials } from '../lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Ringkasan', icon: LayoutDashboard },
  { to: '/engines', label: 'Engine Fallback', icon: Layers },
  { to: '/inspector', label: 'Inspektor URL', icon: SearchCode },
  { to: '/settings', label: 'Channel & Sesi', icon: Settings },
  { to: '/login', label: 'Autentikasi Akun', icon: LogIn },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Ringkasan',
  '/engines': 'Engine Fallback',
  '/inspector': 'Inspektor URL',
  '/settings': 'Channel & Sesi',
  '/login': 'Autentikasi Akun',
};

export function AppShell({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const { authState, operatorToken, setOperatorToken, refreshAll, openUnlockModal } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const currentLabel = ROUTE_TITLES[location.pathname] || 'Dashboard';
  const user = authState?.user;
  const isAuthenticated = Boolean(authState?.authenticated && user);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await refreshAll();
    setTimeout(() => setRefreshing(false), 300);
  };

  const executeLogout = async (token: string) => {
    try {
      await api.logoutTelegram(token, false);
      setOperatorToken(null);
      await refreshAll();
      toast.success('Sesi Telegram userbot berhasil diputus.');
      navigate('/login');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal keluar dari sesi.');
    }
  };

  const handleLogoutClick = () => {
    if (!operatorToken) {
      openUnlockModal((tok) => {
        void executeLogout(tok);
      });
      return;
    }
    void executeLogout(operatorToken);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#10131A] border-r border-white/[0.08]">
      <div>
        <div className="flex h-16 items-center justify-between px-6 border-b border-white/[0.08]">
          <Link
            to={isAuthenticated ? '/dashboard' : '/login'}
            className="font-display text-base font-bold tracking-tight text-[#F4F6FA] whitespace-nowrap shrink-0"
          >
            TeleStream
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
            aria-label="Tutup navigasi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="p-3 space-y-1" aria-label="Navigasi utama">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0',
                  isActive
                    ? 'bg-sky-500/12 text-sky-400'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-[#F4F6FA]'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-white/[0.08] p-4">
        {isAuthenticated && user ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 font-display text-xs font-semibold text-sky-300">
                {getInitials(user.firstName, user.lastName, user.username)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[#F4F6FA]">
                  {[user.firstName, user.lastName].filter(Boolean).join(' ') || 'Akun Telegram'}
                </p>
                <p className="truncate font-mono text-xs text-slate-400">
                  {user.username ? `@${user.username}` : `ID ${user.id}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogoutClick}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.04] hover:text-white whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Putus Sesi</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-400">Userbot belum terhubung ke akun Telegram.</p>
            <Link
              to="/login"
              onClick={() => setMobileOpen(false)}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 text-xs font-semibold text-[#04131E] transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Masuk Telegram</span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#F4F6FA] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:block lg:w-64 lg:shrink-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-64"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-6 border-b border-white/[0.08] bg-[#090B0F]/90 px-5 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-slate-300 hover:bg-white/5 lg:hidden"
              aria-label="Buka navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">TeleStream</span>
              <span className="hidden text-slate-600 sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-medium text-[#F4F6FA]">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] px-3.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.04] hover:text-white whitespace-nowrap shrink-0"
              aria-label="Segarkan data"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
              <span className="hidden sm:inline">Segarkan</span>
            </button>
            {action}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 py-8 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
