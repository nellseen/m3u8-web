import React, { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Layers,
  RefreshCw,
  Search,
  Settings2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/utils';

const DOCK_ITEMS = [
  { to: '/dashboard', label: 'Ringkasan', icon: Activity },
  { to: '/engines', label: 'Engine', icon: Layers },
  { to: '/inspector', label: 'Inspektor', icon: Search },
  { to: '/settings', label: 'Sesi', icon: Settings2 },
  { to: '/login', label: 'Akun', icon: User },
];

export function AppShell({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const { authState, refreshAll } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const location = useLocation();

  const user = authState?.user;
  const isAuthenticated = Boolean(authState?.authenticated && user);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await refreshAll();
    setTimeout(() => setRefreshing(false), 300);
  };

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Compact Non-Sticky Top Bar (3-Zone Contract on Desktop, Clean Minimal on Mobile) */}
      <header className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-8 px-4 sm:px-6">
        <Link
          to={isAuthenticated ? '/dashboard' : '/login'}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          TeleStream
        </Link>

        <nav
          className="hidden md:flex items-center gap-6 text-xs font-medium text-[#8E8E93]"
          aria-label="Navigasi utama"
        >
          {DOCK_ITEMS.map(({ to, label }) => {
            const active = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={cn(
                  'transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0',
                  active && 'text-white'
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleManualRefresh}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.08] bg-[#141416] text-[#8E8E93] transition-colors hover:border-white/20 hover:text-white sm:w-auto sm:gap-1.5 sm:px-3.5"
            aria-label="Segarkan data"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
            <span className="hidden sm:inline text-xs font-medium">Segarkan</span>
          </button>
          {action}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto w-full max-w-5xl px-4 pt-2 pb-28 sm:px-6 sm:pt-4">
        {children}
      </main>

      {/* Signature Floating Frosted-Glass Pill Dock (Thumb-Zone Navigation) */}
      <nav
        aria-label="Navigasi cepat"
        className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2"
      >
        <div className="flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#1C1C1E]/85 p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.85)] backdrop-blur-2xl">
          {DOCK_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              title={label}
              className={({ isActive }) =>
                cn(
                  'flex h-11 min-w-[52px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0',
                  isActive
                    ? 'bg-white/[0.14] text-white shadow-inner'
                    : 'text-[#8E8E93] hover:text-white'
                )
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span className="hidden sm:inline">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
