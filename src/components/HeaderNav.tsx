import React from 'react';
import type { AuthUser, TabId, ThemeMode } from '../types/nadidonor';

interface HeaderNavProps {
  activeTab: TabId;
  onSwitchTab: (tab: TabId) => void;
  appTheme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  openRequestCount: number;
  currentUser: AuthUser | null;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
}

const DESKTOP_TABS: { id: TabId; label: string }[] = [
  { id: 'bursa', label: 'Bursa Darah' },
  { id: 'daftar', label: 'Daftar Donor' },
  { id: 'request', label: 'Request Darah' },
  { id: 'kartu', label: 'Kartu Digital' },
  { id: 'utd', label: 'UTD & Cek' },
  { id: 'donasi', label: 'Donasi' },
];

const THEME_OPTIONS: { id: ThemeMode; label: string; dotClass: string }[] = [
  { id: 'glass', label: 'Glass', dotClass: 'bg-gradient-to-tr from-rose-500 to-sky-400' },
  { id: 'neon', label: 'Neon', dotClass: 'bg-[#00f0ff] shadow-[0_0_6px_#00f0ff]' },
  { id: 'neumorph', label: 'Neumorph', dotClass: 'bg-slate-300 border border-white' },
];

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeTab,
  onSwitchTab,
  appTheme,
  onSetTheme,
  openRequestCount,
  currentUser,
  onOpenAuthModal,
}) => {
  const userInitials = currentUser
    ? currentUser.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join('')
    : '';

  return (
    <>
      {/* Adaptive Top Header */}
      <header className="sticky top-0 z-40 surface-card border-x-0 border-t-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 desk:h-16 flex items-center justify-between gap-2">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSwitchTab('bursa')}
            className="flex items-center gap-2 text-left shrink-0 focus:outline-none"
          >
            <span className="w-8 h-8 desk:w-9 desk:h-9 rounded-xl btn-cta min-h-0 flex items-center justify-center">
              <svg className="w-4 h-4 desk:w-5 desk:h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2.25c-.45 0-.87.22-1.13.59C9.18 5.24 5.25 11.12 5.25 15a6.75 6.75 0 0013.5 0c0-3.88-3.93-9.76-5.62-12.16a1.38 1.38 0 00-1.13-.59zm0 16.5a3.75 3.75 0 01-3.75-3.75.75.75 0 011.5 0 2.25 2.25 0 002.25 2.25.75.75 0 010 1.5z" />
              </svg>
            </span>
            <div>
              <span className="text-base desk:text-lg font-extrabold tracking-tight leading-none block whitespace-nowrap">
                Nadi<span style={{ color: 'var(--accent)' }}>Donor</span>
              </span>
              <span className="hidden sm:block text-[10px] font-semibold mt-0.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                Jaringan Donor &amp; Bank Darah
              </span>
            </div>
          </button>

          {/* Desktop Segmented Workspace Tabs (>= 960px) */}
          <nav
            className="hidden desk:flex items-center gap-1 surface-inset p-1 rounded-2xl"
            aria-label="Navigasi Workspace"
          >
            {DESKTOP_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSwitchTab(tab.id)}
                  className="px-2.5 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  style={
                    active
                      ? {
                          background: 'var(--surface-strong)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-outset)',
                        }
                      : {
                          background: 'transparent',
                          color: 'var(--text-secondary)',
                          boxShadow: 'none',
                        }
                  }
                >
                  <span>{tab.label}</span>
                  {tab.id === 'bursa' && (
                    <span
                      className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums text-white"
                      style={{ background: 'var(--accent)' }}
                    >
                      {openRequestCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: 3-Mode Theme Switcher + Admin + User Account */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className="surface-inset p-1 rounded-xl flex items-center gap-0.5 sm:gap-1"
              role="group"
              aria-label="Pilih Tema Tampilan"
            >
              {THEME_OPTIONS.map((opt) => {
                const active = appTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSetTheme(opt.id)}
                    title={`Tema ${opt.label}`}
                    aria-label={`Tema ${opt.label}`}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition flex items-center gap-1 whitespace-nowrap shrink-0"
                    style={
                      active
                        ? {
                            background: 'var(--accent)',
                            color: '#ffffff',
                            boxShadow: 'var(--shadow-cta)',
                          }
                        : {
                            background: 'transparent',
                            color: 'var(--text-secondary)',
                            boxShadow: 'none',
                          }
                    }
                  >
                    <span className={`w-2 h-2 rounded-full ${opt.dotClass}`} />
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Admin Panel Shortcut (RBAC Role === admin) */}
            {currentUser?.role === 'admin' && (
              <button
                type="button"
                onClick={() => onSwitchTab('admin')}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition whitespace-nowrap shrink-0 flex items-center gap-1"
                style={
                  activeTab === 'admin'
                    ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                    : { background: 'var(--crit-bg)', color: 'var(--crit-text)' }
                }
                title="Buka Admin Panel"
              >
                <span>Admin</span>
              </button>
            )}

            {/* User Account Control (Single-Line) */}
            {currentUser ? (
              <button
                type="button"
                onClick={() => onSwitchTab('akun')}
                className="px-2 py-1 rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                style={
                  activeTab === 'akun'
                    ? {
                        background: 'var(--accent)',
                        color: '#ffffff',
                        boxShadow: 'var(--shadow-cta)',
                      }
                    : {
                        background: 'var(--surface-strong)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-control)',
                      }
                }
                title="Panel Akun & Profil"
              >
                <span
                  className="w-6 h-6 rounded-lg overflow-hidden flex items-center justify-center text-[10px] font-extrabold shrink-0"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {currentUser.avatarUrl ? (
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    userInitials
                  )}
                </span>
                <span className="hidden sm:inline max-w-[92px] truncate">{currentUser.name}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuthModal('login')}
                className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap shrink-0"
              >
                Masuk / Daftar
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom App Tab Bar (< 960px, Safe-Area Aware, 44px+ Targets) */}
      <nav
        className="desk:hidden fixed bottom-0 inset-x-0 z-40 surface-card border-x-0 border-b-0 mobile-bottom-nav"
        aria-label="Navigasi Bawah Seluler"
      >
        <div className="grid grid-cols-6 gap-0.5 px-1 pt-1.5">
          <button
            type="button"
            onClick={() => onSwitchTab('bursa')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition relative"
            style={
              activeTab === 'bursa'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <span
              className="absolute top-1 right-3 px-1.5 py-0.2 text-[9px] font-extrabold rounded-full tabular-nums text-white"
              style={{ background: 'var(--accent)' }}
            >
              {openRequestCount}
            </span>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
              />
            </svg>
            <span>Bursa</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('daftar')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition"
            style={
              activeTab === 'daftar'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"
              />
            </svg>
            <span>Daftar</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('request')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition"
            style={
              activeTab === 'request'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span>Request</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('kartu')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition"
            style={
              activeTab === 'kartu'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2"
              />
            </svg>
            <span>Kartu ID</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('utd')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition"
            style={
              activeTab === 'utd'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
              />
            </svg>
            <span>UTD</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('donasi')}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition"
            style={
              activeTab === 'donasi'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
              />
            </svg>
            <span>Donasi</span>
          </button>
        </div>
      </nav>
    </>
  );
};
