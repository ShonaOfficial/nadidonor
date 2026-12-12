import React, { useEffect, useRef, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { AuthUser, TabId, ThemeMode } from '../types/nadidonor';
import { PWAInstallMenuItem } from './PWAControls';

interface HeaderNavProps {
  activeTab: TabId;
  onSwitchTab: (tab: TabId) => void;
  onToggleChat?: () => void;
  appTheme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  openRequestCount: number;
  unreadChatCount?: number;
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
}

type OpenMenuKind = 'nav' | 'theme' | 'account' | null;

const WORKSPACE_TABS: { id: TabId; label: string; desc: string }[] = [
  { id: 'bursa', label: 'Bursa Darah', desc: 'Stok & kebutuhan darah darurat' },
  { id: 'daftar', label: 'Daftar Donor', desc: 'Registrasi & direktori pendonor' },
  { id: 'request', label: 'Request Darah', desc: 'Ajukan kebutuhan darah pasien' },
  { id: 'acara', label: 'Aksi Donor', desc: 'Jadwal mobil unit & papan apresiasi' },
  { id: 'obrolan', label: 'Obrolan Langsung', desc: 'Pesan antar pendonor & pencari' },
  { id: 'kartu', label: 'Kartu Digital', desc: 'Kartu ID 3D, QR & riwayat donor' },
  { id: 'utd', label: 'UTD & Cek Medis', desc: 'Peta UTD, booking & uji kelayakan' },
  { id: 'donasi', label: 'Donasi', desc: 'Dukung operasional kemanusiaan' },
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

/** Crisp 1:1 transparent-background SVG logo (blood drop + heartbeat pulse) */
const BrandLogoSvg: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg
    viewBox="0 0 64 64"
    className={`${className} aspect-square shrink-0 block`}
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="headerNadiDropGrad" x1="16" y1="8" x2="50" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ff4d79" />
        <stop offset="52%" stopColor="#e11d48" />
        <stop offset="100%" stopColor="#9f1239" />
      </linearGradient>
      <linearGradient id="headerNadiHighlight" x1="22" y1="14" x2="34" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.48" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path
      d="M32 4.5C30.4 4.5 28.9 5.3 28 6.6C21.6 15.8 11 30.8 11 40.5C11 52.1 20.4 60 32 60C43.6 60 53 52.1 53 40.5C53 30.8 42.4 15.8 36 6.6C35.1 5.3 33.6 4.5 32 4.5Z"
      fill="url(#headerNadiDropGrad)"
    />
    <path
      d="M27.6 14.5C23.5 21 17.5 30.4 17.5 37.5C17.5 41.2 19.2 44.5 21.8 46.7C20.4 43.8 20.2 40.2 21.3 36.2C22.6 31.3 26.2 23.6 29.8 16.7C30.3 15.6 28.4 13.3 27.6 14.5Z"
      fill="url(#headerNadiHighlight)"
    />
    <path
      d="M17.5 40.5H24.2L27.4 33.2L31.4 46.8L35.4 37.2L38.1 40.5H46.5"
      stroke="#ffffff"
      strokeWidth="3.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TabIcon: React.FC<{ tab: TabId; className?: string }> = ({ tab, className = 'w-4 h-4' }) => {
  switch (tab) {
    case 'bursa':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
        </svg>
      );
    case 'daftar':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
        </svg>
      );
    case 'request':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case 'acara':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      );
    case 'obrolan':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      );
    case 'kartu':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2" />
        </svg>
      );
    case 'utd':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      );
    case 'donasi':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
        </svg>
      );
    case 'admin':
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      );
    case 'akun':
    default:
      return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      );
  }
};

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
  onToggleChat,
  appTheme,
  onSetTheme,
  openRequestCount,
  unreadChatCount = 0,
  currentUser,
  isAuthLoading = false,
  onOpenAuthModal,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const { isInstallable, isInstalled, isIOS } = usePWAInstall();
  const hasAdminShortcut = !isAuthLoading && currentUser?.role === 'admin';
  const hasPwaInstallOption = !isInstalled && (isInstallable || isIOS);

  useEffect(() => {
    setOpenMenu(null);
  }, [activeTab]);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (controlsRef.current && !controlsRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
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
  }, [openMenu]);

  const activeThemeMeta =
    THEME_OPTIONS.find((opt) => opt.id === appTheme) || THEME_OPTIONS[0];
  const activeTabMeta =
    WORKSPACE_TABS.find((t) => t.id === activeTab) ||
    (activeTab === 'admin'
      ? { id: 'admin' as TabId, label: 'Admin Panel', desc: 'Kontrol administrator' }
      : activeTab === 'akun'
        ? { id: 'akun' as TabId, label: 'Panel Akun', desc: 'Profil & pengaturan' }
        : WORKSPACE_TABS[0]);

  const userInitials = currentUser
    ? currentUser.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join('')
    : '';

  const toggleMenu = (kind: Exclude<OpenMenuKind, null>) => {
    setOpenMenu((prev) => (prev === kind ? null : kind));
  };

  const navigateFromMenu = (tab: TabId) => {
    onSwitchTab(tab);
    setOpenMenu(null);
  };

  return (
    <>
      {/* Adaptive Top Header — Unified Dropdown Menus & 1:1 Transparent SVG Logo */}
      <header className="sticky top-0 z-40 surface-card border-x-0 border-t-0 print:hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 desk:h-16 flex items-center justify-between gap-2">
          {/* Brand Wordmark with 1:1 Transparent SVG Logo */}
          <button
            type="button"
            onClick={() => navigateFromMenu('bursa')}
            className="flex items-center gap-2 text-left shrink-0 focus:outline-none group"
          >
            <BrandLogoSvg className="w-8 h-8 desk:w-9 desk:h-9 transition-transform duration-200 group-hover:scale-105" />
            <div>
              <span className="text-base desk:text-lg font-extrabold tracking-tight leading-none block whitespace-nowrap">
                Nadi<span style={{ color: 'var(--accent)' }}>Donor</span>
              </span>
              <span
                className="hidden sm:block text-[10px] font-semibold mt-0.5 whitespace-nowrap"
                style={{ color: 'var(--text-muted)' }}
              >
                Jaringan Donor &amp; Bank Darah
              </span>
            </div>
          </button>

          {/* Right Controls: Direct Chat (Toggle Open/Close) + Menu Dropdown + Theme Dropdown + Account Dropdown */}
          <div ref={controlsRef} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Direct Obrolan / Chat Button (Always Visible; Tap again to Close) */}
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setOpenMenu(null);
                if (onToggleChat) {
                  onToggleChat();
                } else {
                  onSwitchTab(activeTab === 'obrolan' ? 'bursa' : 'obrolan');
                }
              }}
              aria-pressed={activeTab === 'obrolan'}
              aria-label={activeTab === 'obrolan' ? 'Tutup Obrolan Langsung' : 'Buka Obrolan Langsung'}
              title={activeTab === 'obrolan' ? 'Ketuk lagi untuk menutup Obrolan' : 'Obrolan Langsung'}
              className={`${activeTab === 'obrolan' ? 'header-btn-accent' : 'header-btn'} relative w-9 md:w-auto px-0 md:px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs font-extrabold whitespace-nowrap shrink-0`}
            >
              <TabIcon tab="obrolan" className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">Obrolan</span>
              {activeTab !== 'obrolan' && unreadChatCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 md:static px-1.5 py-0.2 text-[9px] font-extrabold rounded-full tabular-nums text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  {unreadChatCount > 99 ? '99+' : unreadChatCount}
                </span>
              )}
            </button>

            {/* 1. Menu Navigasi Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleMenu('nav');
                }}
                data-open={openMenu === 'nav' ? 'true' : 'false'}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'nav'}
                aria-label="Buka Menu Navigasi"
                title="Menu Navigasi"
                className="header-btn relative px-2.5 sm:px-3 rounded-xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <TabIcon
                  tab={activeTab === 'obrolan' ? 'bursa' : activeTabMeta.id}
                  className="w-4 h-4 shrink-0"
                />
                <span className="hidden sm:inline">
                  {activeTab === 'obrolan' ? 'Menu' : activeTabMeta.label}
                </span>
                <span className="sm:hidden">Menu</span>
              </button>

              {openMenu === 'nav' && (
                <div
                  role="menu"
                  aria-label="Menu Navigasi NadiDonor"
                  className="dropdown-menu fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2.5 w-[min(21rem,calc(100vw-24px))] sm:w-[23rem] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-2xl p-2 z-50"
                >
                  <div className="flex items-center justify-between px-2.5 pt-1 pb-2">
                    <p
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Menu Navigasi
                    </p>
                    <span
                      className="text-[10px] font-bold tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {openRequestCount} butuh darah
                    </span>
                  </div>

                  <div className="space-y-1">
                    {WORKSPACE_TABS.map((tab) => {
                      const active = activeTab === tab.id;
                      const badge =
                        tab.id === 'bursa'
                          ? openRequestCount
                          : tab.id === 'obrolan' && unreadChatCount > 0
                            ? unreadChatCount > 99
                              ? '99+'
                              : unreadChatCount
                            : null;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="menuitem"
                          data-active={active ? 'true' : 'false'}
                          onClick={() => navigateFromMenu(tab.id)}
                          className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
                        >
                          <span
                            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition"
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
                            <TabIcon tab={tab.id} className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className="text-xs font-extrabold block leading-tight"
                              style={active ? { color: 'var(--accent)' } : undefined}
                            >
                              {tab.label}
                            </span>
                            <span
                              className="text-[10px] block mt-0.5 leading-snug truncate"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {tab.desc}
                            </span>
                          </span>
                          {badge !== null && (
                            <span
                              className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums text-white shrink-0"
                              style={{ background: 'var(--accent)' }}
                            >
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Admin Shortcut & PWA Install inside Menu Dropdown */}
                  {(hasAdminShortcut || hasPwaInstallOption) && (
                    <div
                      className="mt-2 pt-2 border-t space-y-1"
                      style={{ borderColor: 'var(--border-control)' }}
                    >
                      {hasAdminShortcut && (
                        <button
                          type="button"
                          role="menuitem"
                          data-active={activeTab === 'admin' ? 'true' : 'false'}
                          onClick={() => navigateFromMenu('admin')}
                          className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
                        >
                          <span
                            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                            style={
                              activeTab === 'admin'
                                ? { background: 'var(--accent)', color: '#ffffff' }
                                : { background: 'var(--crit-bg)', color: 'var(--crit-text)' }
                            }
                          >
                            <TabIcon tab="admin" className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="text-xs font-extrabold block leading-tight">
                              Admin Panel
                            </span>
                            <span
                              className="text-[10px] block mt-0.5 leading-snug"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Kelola pengguna, stok, acara &amp; SEO
                            </span>
                          </span>
                          <span className="pill-crit px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0">
                            Admin
                          </span>
                        </button>
                      )}
                      <PWAInstallMenuItem onAction={() => setOpenMenu(null)} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. Gaya Tampilan (Tema) Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleMenu('theme');
                }}
                data-open={openMenu === 'theme' ? 'true' : 'false'}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'theme'}
                aria-label={`Gaya Tampilan: ${activeThemeMeta.title}`}
                title={`Gaya Tampilan: ${activeThemeMeta.title}`}
                className="header-btn w-9 md:w-auto px-0 md:px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <ThemeIcon theme={appTheme} className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{activeThemeMeta.label}</span>
              </button>

              {openMenu === 'theme' && (
                <div
                  role="menu"
                  aria-label="Pilih Gaya Tampilan"
                  className="dropdown-menu fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2.5 w-[min(18.5rem,calc(100vw-24px))] sm:w-72 rounded-2xl p-2 z-50"
                >
                  <p
                    className="text-[11px] font-bold uppercase tracking-wider px-2.5 pt-1 pb-2"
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
                            setOpenMenu(null);
                          }}
                          className="dropdown-item w-full rounded-xl px-2.5 py-2.5 flex items-center gap-3 text-left"
                        >
                          <span
                            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition"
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

            {/* 3. Akun / Auth Dropdown (Zero Auth Flicker Skeleton) */}
            {isAuthLoading ? (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                aria-label="Memeriksa status sesi pengguna"
                className="px-2 rounded-xl flex items-center gap-1.5 shrink-0 h-9 sm:w-[116px] justify-center sm:justify-start"
                style={{
                  background: 'var(--surface-strong)',
                  border: '1px solid var(--border-control)',
                }}
              >
                <span className="w-6 h-6 rounded-lg auth-skeleton shrink-0" />
                <span className="hidden sm:block h-3 w-14 rounded-md auth-skeleton" />
              </div>
            ) : (
              <div className="relative">
                {currentUser ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      toggleMenu('account');
                    }}
                    data-open={openMenu === 'account' ? 'true' : 'false'}
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'account'}
                    aria-label="Buka Menu Akun"
                    title="Menu Akun & Profil"
                    className={`${activeTab === 'akun' ? 'header-btn-accent' : 'header-btn'} w-9 sm:w-auto px-0 sm:px-2.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap`}
                  >
                    <span
                      className="w-6 h-6 aspect-square rounded-lg overflow-hidden flex items-center justify-center text-[10px] font-extrabold shrink-0"
                      style={
                        activeTab === 'akun'
                          ? { background: 'rgba(255,255,255,0.22)', color: '#ffffff' }
                          : { background: 'var(--accent-soft)', color: 'var(--accent)' }
                      }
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
                    <span className="hidden sm:inline max-w-[88px] truncate">
                      {currentUser.name}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      toggleMenu('account');
                    }}
                    data-open={openMenu === 'account' ? 'true' : 'false'}
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'account'}
                    aria-label="Menu Masuk atau Daftar"
                    title="Masuk atau Daftar Akun"
                    className="header-btn-accent px-2.5 sm:px-3 rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <TabIcon tab="akun" className="w-3.5 h-3.5 shrink-0" />
                    <span>Masuk</span>
                  </button>
                )}

                {openMenu === 'account' && (
                  <div
                    role="menu"
                    aria-label="Menu Akun Pengguna"
                    className="dropdown-menu fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2.5 w-[min(17.5rem,calc(100vw-24px))] sm:w-64 rounded-2xl p-2 z-50"
                  >
                    {currentUser ? (
                      <>
                        <div
                          className="px-2.5 py-2 mb-1.5 rounded-xl flex items-center gap-2.5"
                          style={{ background: 'var(--surface-inset)' }}
                        >
                          <span
                            className="w-9 h-9 aspect-square rounded-xl overflow-hidden flex items-center justify-center text-xs font-extrabold shrink-0"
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
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold truncate leading-tight">
                              {currentUser.name}
                            </p>
                            <p
                              className="text-[10px] truncate mt-0.5"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {currentUser.email}
                            </p>
                          </div>
                          {currentUser.role === 'admin' && (
                            <span className="pill-crit px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0">
                              Admin
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <button
                            type="button"
                            role="menuitem"
                            data-active={activeTab === 'akun' ? 'true' : 'false'}
                            onClick={() => navigateFromMenu('akun')}
                            className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
                          >
                            <span
                              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              <TabIcon tab="akun" className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-extrabold">Panel Akun &amp; Profil</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            data-active={activeTab === 'kartu' ? 'true' : 'false'}
                            onClick={() => navigateFromMenu('kartu')}
                            className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
                          >
                            <span
                              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                              style={{
                                background: 'var(--surface-inset)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <TabIcon tab="kartu" className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-extrabold">Kartu Digital Saya</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            data-active={activeTab === 'obrolan' ? 'true' : 'false'}
                            onClick={() => navigateFromMenu('obrolan')}
                            className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-left"
                          >
                            <span className="flex items-center gap-2.5">
                              <span
                                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                style={{
                                  background: 'var(--surface-inset)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                <TabIcon tab="obrolan" className="w-4 h-4" />
                              </span>
                              <span className="text-xs font-extrabold">Obrolan Langsung</span>
                            </span>
                            {unreadChatCount > 0 && (
                              <span
                                className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums text-white"
                                style={{ background: 'var(--accent)' }}
                              >
                                {unreadChatCount > 99 ? '99+' : unreadChatCount}
                              </span>
                            )}
                          </button>

                          {currentUser.role === 'admin' && (
                            <button
                              type="button"
                              role="menuitem"
                              data-active={activeTab === 'admin' ? 'true' : 'false'}
                              onClick={() => navigateFromMenu('admin')}
                              className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
                            >
                              <span
                                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                style={{ background: 'var(--crit-bg)', color: 'var(--crit-text)' }}
                              >
                                <TabIcon tab="admin" className="w-4 h-4" />
                              </span>
                              <span className="text-xs font-extrabold">Buka Admin Panel</span>
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1.5 p-0.5">
                        <p
                          className="text-[11px] font-bold px-2 pt-0.5 pb-1"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Akun NadiDonor
                        </p>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenAuthModal('login');
                          }}
                          className="btn-cta min-h-0 h-10 w-full rounded-xl px-3 text-xs font-extrabold flex items-center justify-center gap-2"
                        >
                          <TabIcon tab="akun" className="w-4 h-4" />
                          <span>Masuk Akun</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenAuthModal('register');
                          }}
                          className="dropdown-item w-full rounded-xl px-3 py-2.5 text-xs font-extrabold text-center border"
                          style={{ borderColor: 'var(--border-control)' }}
                        >
                          Daftar Akun Baru
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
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
            <TabIcon tab="bursa" className="w-5 h-5" />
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
            <TabIcon tab="daftar" className="w-5 h-5" />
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
            <TabIcon tab="request" className="w-5 h-5" />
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
            <TabIcon tab="kartu" className="w-5 h-5" />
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
            <TabIcon tab="utd" className="w-5 h-5" />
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
            <TabIcon tab="donasi" className="w-5 h-5" />
            <span>Donasi</span>
          </button>
        </div>
      </nav>
    </>
  );
};
