import React from 'react';
import type { ToastMessage } from '../types/nadidonor';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-16 desk:top-auto desk:bottom-5 right-3 left-3 desk:left-auto desk:right-5 z-50 flex flex-col gap-2 desk:max-w-sm pointer-events-none print:hidden">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto surface-card rounded-2xl p-3.5 transition-all duration-200"
          style={{
            borderColor: t.isError ? 'var(--accent)' : 'rgba(16, 185, 129, 0.45)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <span
              className="w-5 h-5 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0 mt-0.5 text-white"
              style={{ background: t.isError ? 'var(--accent)' : '#10b981' }}
            >
              {t.isError ? '!' : '✓'}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-extrabold">{t.title}</p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {t.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-xs font-bold px-1.5 py-0.5 rounded-lg opacity-70 hover:opacity-100"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Tutup notifikasi"
            >
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
