import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Pasang NadiDonor ke Layar Utama"
        aria-label="Pasang Aplikasi NadiDonor"
        className="btn-tactile min-h-0 h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0"
      >
        <svg
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: 'var(--accent)' }}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.2"
            d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
          />
        </svg>
        <span className="hidden md:inline">Pasang App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Pasang di Layar Utama iPhone / iPad"
          aria-label="Pasang di iOS"
          className="btn-tactile min-h-0 h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap shrink-0"
        >
          <svg
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: 'var(--accent)' }}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.2"
              d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
            />
          </svg>
          <span className="hidden md:inline">Pasang App</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="surface-card rounded-3xl w-full max-w-sm p-5 space-y-3.5 shadow-2xl">
              <h3 id="ios-install-title" className="text-base font-extrabold">
                Pasang NadiDonor di iPhone / iPad
              </h3>
              <ol
                className="text-xs space-y-2 list-decimal list-inside leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                <li>
                  Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah Safari.
                </li>
                <li>
                  Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
                </li>
                <li>
                  Ketuk <strong>Tambah</strong> agar Kartu Digital bisa dibuka kapan saja termasuk saat offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-cta w-full py-2.5 rounded-xl text-xs font-extrabold"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const PWAInstallMenuItem: React.FC<{ onAction?: () => void }> = ({ onAction }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          if (isInstallable) {
            onAction?.();
            void install();
          } else if (isIOS) {
            setShowIOSGuide(true);
          }
        }}
        className="dropdown-item w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left"
      >
        <span
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          style={{
            background: 'var(--accent-soft)',
            color: 'var(--accent)',
          }}
        >
          <svg
            className="w-4 h-4 shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.2"
              d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
            />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-xs font-extrabold block leading-tight">
            Pasang Aplikasi (PWA)
          </span>
          <span
            className="text-[10px] block mt-0.5 leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            Akses cepat &amp; Kartu Digital offline
          </span>
        </span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-menu-title"
        >
          <div className="surface-card rounded-3xl w-full max-w-sm p-5 space-y-3.5 shadow-2xl">
            <h3 id="ios-install-menu-title" className="text-base font-extrabold">
              Pasang NadiDonor di iPhone / iPad
            </h3>
            <ol
              className="text-xs space-y-2 list-decimal list-inside leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              <li>
                Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah Safari.
              </li>
              <li>
                Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
              </li>
              <li>
                Ketuk <strong>Tambah</strong> agar Kartu Digital bisa dibuka kapan saja termasuk saat offline.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => {
                setShowIOSGuide(false);
                onAction?.();
              }}
              className="btn-cta w-full py-2.5 rounded-xl text-xs font-extrabold"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-20 desk:bottom-4 left-3.5 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg print:hidden"
      role="status"
      aria-live="polite"
    >
      <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
      <span>Mode Offline — Kartu Digital &amp; data tersimpan tetap dapat diakses.</span>
    </div>
  );
};
