import React, { useEffect, useRef, useState } from 'react';
import { BLOOD_TYPES } from '../data/constants';
import type { AuthConfig, AuthUser, BloodType } from '../types/nadidonor';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
        }
      ) => string;
      reset?: (widgetId?: string) => void;
      remove?: (widgetId?: string) => void;
    };
  }
}

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  authConfig: AuthConfig;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, message?: string) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  authConfig,
  onClose,
  onAuthenticated,
  onShowToast,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bloodType, setBloodType] = useState<BloodType>('O+');
  const [city, setCity] = useState('Kab. Landak');
  const [phone, setPhone] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'cloudflare' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setErrorMsg('');
      setTurnstileToken('');
    }
  }, [open, initialMode]);

  // Cleanup popup pollers on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // Load and render real Cloudflare Turnstile widget if site key is configured
  useEffect(() => {
    if (!open || !authConfig.turnstileSiteKey || !turnstileRef.current) return;

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (widgetIdRef.current && window.turnstile.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
      }
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: authConfig.turnstileSiteKey,
        theme: 'auto',
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (existing) {
        existing.addEventListener('load', renderWidget);
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = renderWidget;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = undefined;
      }
    };
  }, [open, authConfig.turnstileSiteKey, mode]);

  // Listen for OAuth completion message from popup window
  useEffect(() => {
    if (!open) return;

    const verifySession = async () => {
      try {
        const resp = await fetch('/api/auth/status', { credentials: 'include' });
        if (!resp.ok) return false;
        const data = (await resp.json()) as { authenticated?: boolean; user?: AuthUser | null };
        if (data.authenticated && data.user) {
          onAuthenticated(data.user, `Selamat datang, ${data.user.name}!`);
          onClose();
          return true;
        }
      } catch {
        // ignore transient network check
      }
      return false;
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const payload = event.data as { type?: string; error?: string } | undefined;
      if (!payload || typeof payload.type !== 'string') return;

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setOauthLoading(null);
        void verifySession();
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setOauthLoading(null);
        setErrorMsg(payload.error || 'Autentikasi OAuth dibatalkan atau gagal.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, onAuthenticated, onClose]);

  if (!open) return null;

  const startOAuthPopup = async (provider: 'google' | 'cloudflare') => {
    setErrorMsg('');
    setOauthLoading(provider);

    try {
      const resp = await fetch(`/api/auth/${provider}/url`, { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setOauthLoading(null);
        setErrorMsg(
          data.error ||
            `Konfigurasi ${provider === 'google' ? 'Google OAuth' : 'Cloudflare Access'} belum tersedia.`
        );
        return;
      }

      const popup = window.open(
        data.url,
        `nadidonor-oauth-${provider}`,
        'width=520,height=640,scrollbars=yes,resizable=yes'
      );

      if (!popup) {
        setOauthLoading(null);
        setErrorMsg('Popup login diblokir oleh browser. Izinkan popup untuk melanjutkan.');
        return;
      }

      popupRef.current = popup;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        if (!popupRef.current || popupRef.current.closed) {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setOauthLoading(null);
          try {
            const statusResp = await fetch('/api/auth/status', { credentials: 'include' });
            const statusData = (await statusResp.json()) as {
              authenticated?: boolean;
              user?: AuthUser | null;
            };
            if (statusData.authenticated && statusData.user) {
              onAuthenticated(statusData.user, `Berhasil masuk sebagai ${statusData.user.name}`);
              onClose();
            }
          } catch {
            // ignore
          }
        }
      }, 500);
    } catch {
      setOauthLoading(null);
      setErrorMsg('Gagal menghubungi server autentikasi.');
    }
  };

  const handleSubmitEmailForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!turnstileToken) {
      setErrorMsg('Selesaikan verifikasi keamanan Cloudflare Turnstile terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const bodyPayload =
        mode === 'register'
          ? { name, email, password, bloodType, city, phone, turnstileToken }
          : { email, password, turnstileToken };

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(bodyPayload),
      });

      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        setErrorMsg(data.error || 'Autentikasi gagal. Periksa kembali data Anda.');
        if (widgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(widgetIdRef.current);
        }
        setTurnstileToken('');
        return;
      }

      onShowToast(
        mode === 'register' ? 'Akun Terdaftar' : 'Berhasil Masuk',
        `Halo ${data.user.name}, akun Anda kini aktif.`
      );
      onAuthenticated(data.user);
      onClose();
    } catch {
      setErrorMsg('Tidak dapat terhubung ke server NadiDonor.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4">
      <div className="surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-lg max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Akun NadiDonor · Single Sign-On
            </p>
            <h3 className="text-lg font-extrabold mt-0.5">
              {mode === 'login' ? 'Masuk ke Akun Anda' : 'Daftar Akun Pendonor Baru'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
          >
            Tutup
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 gap-1 mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg('');
            }}
            className="py-2 rounded-xl text-xs font-extrabold transition"
            style={
              mode === 'login'
                ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            Masuk Akun
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErrorMsg('');
            }}
            className="py-2 rounded-xl text-xs font-extrabold transition"
            style={
              mode === 'register'
                ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            Daftar Baru
          </button>
        </div>

        {/* OAuth Providers: Google & Cloudflare */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
          <button
            type="button"
            onClick={() => void startOAuthPopup('google')}
            disabled={oauthLoading !== null}
            className="btn-tactile rounded-2xl px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.5 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
              />
            </svg>
            <span>
              {oauthLoading === 'google'
                ? 'Menghubungkan Google...'
                : mode === 'register'
                  ? 'Daftar dengan Google'
                  : 'Masuk dengan Google'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void startOAuthPopup('cloudflare')}
            disabled={oauthLoading !== null}
            className="btn-tactile rounded-2xl px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
              <path
                d="M16.9 16.5H6.2a3.7 3.7 0 01-.5-7.36A5 5 0 0115.4 8a4.2 4.2 0 014.4 4.1 3.4 3.4 0 01-2.9 4.4z"
                fill="#F38020"
              />
            </svg>
            <span>
              {oauthLoading === 'cloudflare'
                ? 'Menghubungkan Cloudflare...'
                : mode === 'register'
                  ? 'Daftar via Cloudflare'
                  : 'Masuk via Cloudflare'}
            </span>
          </button>
        </div>

        {(!authConfig.googleConfigured || !authConfig.cloudflareOAuthConfigured) && (
          <div className="surface-inset rounded-2xl p-3 mb-4 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-extrabold">Status SSO: </span>
            Google OAuth ({authConfig.googleConfigured ? 'Siap' : 'Perlu GOOGLE_CLIENT_ID & SECRET'}) · Cloudflare Access ({authConfig.cloudflareOAuthConfigured ? 'Siap' : 'Perlu CLOUDFLARE_TEAM_DOMAIN & CLIENT'}). Detail URL callback tersedia di Admin Panel.
          </div>
        )}

        <div className="flex items-center gap-3 my-3">
          <div className="h-px flex-1" style={{ background: 'var(--border-control)' }} />
          <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            atau Email &amp; Cloudflare Turnstile
          </span>
          <div className="h-px flex-1" style={{ background: 'var(--border-control)' }} />
        </div>

        {errorMsg && (
          <div className="pill-crit rounded-2xl px-3.5 py-2.5 text-xs font-bold mb-3.5">{errorMsg}</div>
        )}

        <form onSubmit={handleSubmitEmailForm} className="space-y-3">
          {mode === 'register' && (
            <div>
              <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nama Lengkap *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. Dr. Nadira Pratama"
                className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>
          )}

          <div>
            <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Email *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@email.com"
              className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
            />
          </div>

          <div>
            <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
              Kata Sandi *
            </label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
            />
          </div>

          {mode === 'register' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Gol. Darah
                </label>
                <select
                  value={bloodType}
                  onChange={(e) => setBloodType(e.target.value as BloodType)}
                  className="field-control w-full rounded-xl px-3 py-2 text-sm font-bold"
                >
                  {BLOOD_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kota
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Kab. Landak"
                  className="field-control w-full rounded-xl px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  WhatsApp
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812..."
                  className="field-control w-full rounded-xl px-3 py-2 text-sm font-semibold"
                />
              </div>
            </div>
          )}

          {/* Cloudflare Turnstile Anti-Bot Verification */}
          <div className="surface-inset rounded-2xl p-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-extrabold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Perlindungan Cloudflare Turnstile
              </span>
              <span className="text-[10px] font-bold" style={{ color: 'var(--text-muted)' }}>
                {authConfig.turnstileEnforced ? 'Mode Produksi' : 'Mode Pratinjau'}
              </span>
            </div>

            {authConfig.turnstileSiteKey ? (
              <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
            ) : (
              <button
                type="button"
                onClick={() =>
                  setTurnstileToken((prev) => (prev ? '' : 'cf-turnstile-preview-verified'))
                }
                className="w-full rounded-xl px-3 py-2.5 border text-left flex items-center justify-between gap-2 transition"
                style={{
                  background: 'var(--surface-strong)',
                  borderColor: turnstileToken ? 'var(--ok-text)' : 'var(--border-control)',
                }}
              >
                <span className="flex items-center gap-2.5 text-xs font-bold">
                  <span
                    className="w-5 h-5 rounded-md border flex items-center justify-center text-white text-xs font-extrabold"
                    style={{
                      background: turnstileToken ? 'var(--ok-text)' : 'transparent',
                      borderColor: turnstileToken ? 'var(--ok-text)' : 'var(--border-control)',
                    }}
                  >
                    {turnstileToken ? '✓' : ''}
                  </span>
                  <span>
                    {turnstileToken
                      ? 'Terverifikasi oleh Cloudflare Turnstile'
                      : 'Klik untuk verifikasi manusia (Turnstile)'}
                  </span>
                </span>
                <span className="text-[10px] font-extrabold" style={{ color: '#F38020' }}>
                  Cloudflare
                </span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-cta w-full rounded-2xl font-extrabold text-sm py-3 disabled:opacity-60"
          >
            {submitting
              ? 'Memproses...'
              : mode === 'register'
                ? 'Daftar & Masuk Sekarang'
                : 'Masuk ke Akun'}
          </button>
        </form>
      </div>
    </div>
  );
};
