import React, { useEffect, useRef, useState } from 'react';
import type { AuthUser, TabId, ThemeMode } from '../types/nadidonor';
import { PWAInstallButton } from './PWAControls';

interface HeaderNavProps {
  activeTab: TabId;
  onSwitchTab: (tab: TabId) => void;
  appTheme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  openRequestCount: number;
  unreadChatCount?: number;
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
}

const DESKTOP_TABS: { id: TabId; label: string }[] = [
  { id: 'bursa', label: 'Bursa Darah' },
  { id: 'daftar', label: 'Daftar Donor' },
  { id: 'request', label: 'Request Darah' },
  { id: 'acara', label: 'Aksi Donor' },
  { id: 'obrolan', label: 'Obrolan' },
  { id: 'kartu', label: 'Kartu Digital' },
  { id: 'utd', label: 'UTD & Cek' },
  { id: 'donasi', label: 'Donasi' },
];

const THEME_OPTIONS: {
  id: ThemeMode;
  label: string;
  title: string;
  desc: string;
}[] = [
  {
    id: 'neumorph',
    label: 'Neumorph',
    title: 'Neumorphism',
    desc: 'Minimalis cerah dengan bayangan lembut',
  },
  {
    id: 'glass',
    label: 'Glass',
    title: 'Glassmorphism',
    desc: 'Latar blur dengan nuansa pastel',
  },
  {
    id: 'neon',
    label: 'Neon',
    title: 'Dark Neon',
    desc: 'Mode gelap dengan aksen neon tajam',
  },
];

const ThemeIcon: React.FC<{ theme: ThemeMode; className?: string }> = ({
  theme,
  className = 'w-4 h-4',
}) => {
  if (theme === 'neumorph') {
    return (
      <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M12 3L3 7.5l9 4.5 9-4.5L12 3zm-9 9l9 4.5 9-4.5m-18 4.5L12 21l9-4.5"
        />
      </svg>
    );
  }
  if (theme === 'neon') {
    return (
      <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z"
        />
      </svg>
    );
  }
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"
      />
    </svg>
  );
};

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeTab,
  onSwitchTab,
  appTheme,
  onSetTheme,
  openRequestCount,
  unreadChatCount = 0,
  currentUser,
  isAuthLoading = false,
  onOpenAuthModal,
}) => {
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [themeMenuOpen]);

  const activeThemeMeta =
    THEME_OPTIONS.find((opt) => opt.id === appTheme) || THEME_OPTIONS[0];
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
      <header className="sticky top-0 z-40 surface-card border-x-0 border-t-0 print:hidden">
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
                  {tab.id === 'obrolan' && unreadChatCount > 0 && (
                    <span
                      className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums text-white"
                      style={{ background: 'var(--accent)' }}
                    >
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Mobile Obrolan & Acara Shortcuts + PWA Install + Theme Dropdown + Admin + User Account */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchTab('obrolan')}
              aria-label="Obrolan Langsung"
              title="Obrolan Langsung"
              className="desk:hidden relative btn-tactile min-h-0 h-9 px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-extrabold whitespace-nowrap shrink-0"
              style={
                activeTab === 'obrolan'
                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                  : undefined
              }
            >
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                />
              </svg>
              {unreadChatCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 px-1.5 py-0.2 text-[9px] font-extrabold rounded-full tabular-nums text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onSwitchTab('acara')}
              aria-label="Aksi Donor & Papan Apresiasi"
              title="Aksi Donor & Papan Apresiasi"
              className="desk:hidden btn-tactile min-h-0 h-9 px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-extrabold whitespace-nowrap shrink-0"
              style={
                activeTab === 'acara'
                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                  : undefined
              }
            >
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                />
              </svg>
              <span className="hidden xs:inline">Aksi</span>
            </button>

            <PWAInstallButton />

            <div ref={themeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                aria-label={`Gaya Tampilan: ${activeThemeMeta.title}`}
                title={`Gaya Tampilan: ${activeThemeMeta.title}`}
                className="btn-tactile min-h-0 h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <span style={{ color: 'var(--accent)' }}>
                  <ThemeIcon theme={appTheme} className="w-4 h-4" />
                </span>
                <span className="hidden sm:inline">{activeThemeMeta.label}</span>
                <svg
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${themeMenuOpen ? 'rotate-180' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {themeMenuOpen && (
                <div
                  role="menu"
                  aria-label="Pilih Gaya Tampilan"
                  className="dropdown-menu fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2.5 w-[min(18.5rem,calc(100vw-24px))] sm:w-72 rounded-2xl p-2 z-50"
                >
                  <p
                    className="text-[11px] font-bold px-2.5 pt-1 pb-2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Gaya Tampilan
                  </p>
                  <div className="space-y-1">
                    {THEME_OPTIONS.map((opt) => {
                      const active = appTheme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          data-active={active ? 'true' : 'false'}
                          onClick={() => {
                            onSetTheme(opt.id);
                            setThemeMenuOpen(false);
                          }}
                          className="dropdown-item w-full rounded-xl px-2.5 py-2.5 flex items-center gap-3 text-left"
                        >
                          <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition"
                            style={
                              active
                                ? {
                                    background: 'var(--accent)',
                                    color: '#ffffff',
                                    boxShadow: 'var(--shadow-cta)',
                                  }
                                : {
                                    background: 'var(--surface-inset)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--border-control)',
                                  }
                            }
                          >
                            <ThemeIcon theme={opt.id} className="w-[18px] h-[18px]" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="text-xs sm:text-[13px] font-extrabold block leading-tight">
                              {opt.title}
                            </span>
                            <span
                              className="text-[11px] block mt-0.5 leading-snug"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {opt.desc}
                            </span>
                          </span>
                          {active && (
                            <svg
                              className="w-4 h-4 shrink-0"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                              style={{ color: 'var(--accent)' }}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2.5"
                                d="M5 13l4 4L19 7"
                              />
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Admin Panel Shortcut (RBAC Role === admin) */}
            {!isAuthLoading && currentUser?.role === 'admin' && (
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

            {/* User Account Control (Single-Line, Zero Auth Flicker) */}
            {isAuthLoading ? (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                aria-label="Memeriksa status sesi pengguna"
                className="px-2 py-1 rounded-xl flex items-center gap-1.5 shrink-0 h-9 sm:w-[116px] justify-center sm:justify-start"
                style={{
                  background: 'var(--surface-strong)',
                  border: '1px solid var(--border-control)',
                }}
              >
                <span className="w-6 h-6 rounded-lg auth-skeleton shrink-0" />
                <span className="hidden sm:block h-3 w-16 rounded-md auth-skeleton" />
              </div>
            ) : currentUser ? (
              <button
                type="button"
                onClick={() => onSwitchTab('akun')}
                className="px-2 py-1 rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5 shrink-0 whitespace-nowrap h-9"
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
                className="btn-cta min-h-0 h-9 px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap shrink-0"
              >
                Masuk / Daftar
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom App Tab Bar (< 960px, Safe-Area Aware, 44px+ Targets) */}
      <nav
        className="desk:hidden fixed bottom-0 inset-x-0 z-40 surface-card border-x-0 border-b-0 mobile-bottom-nav print:hidden"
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
