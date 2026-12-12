import React, { useEffect, useRef, useState } from 'react';
import { BLOOD_TYPES } from '../constants/nadidonor';
import type { AuthConfig, AuthUser, BloodType, Donor } from '../types/nadidonor';
import { InboundEmailVerifyBox } from './InboundEmailVerifyBox';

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
          'refresh-expired'?: 'auto' | 'manual' | 'never';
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
  claimDonor?: Donor | null;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, message?: string) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

type AuthModalMode = 'login' | 'register' | 'reset';
type OAuthFlowPurpose = 'login' | 'link_register' | 'password_reset';

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  authConfig,
  claimDonor = null,
  onClose,
  onAuthenticated,
  onShowToast,
}) => {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [bloodType, setBloodType] = useState<BloodType>('O+');
  const [city, setCity] = useState('Kab. Landak');
  const [phone, setPhone] = useState('');
  const [cannotDonate, setCannotDonate] = useState(false);
  const [unavailableReason, setUnavailableReason] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [linkedGoogleEmail, setLinkedGoogleEmail] = useState('');
  const [verifiedInboundEmail, setVerifiedInboundEmail] = useState('');
  const [registerVerifyMethod, setRegisterVerifyMethod] = useState<'inbound_email' | 'google'>(
    'inbound_email'
  );

  const [resetGoogleEmail, setResetGoogleEmail] = useState('');
  const [resetInboundEmail, setResetInboundEmail] = useState('');
  const [resetVerifyMethod, setResetVerifyMethod] = useState<'inbound_email' | 'google'>(
    'inbound_email'
  );

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activePurposeRef = useRef<OAuthFlowPurpose>('login');

  useEffect(() => {
    if (open) {
      setMode(claimDonor ? 'register' : initialMode);
      setErrorMsg('');
      setTurnstileToken('');
      setPassword('');
      setConfirmPassword('');
      setCannotDonate(claimDonor ? claimDonor.donorAvailable === false : false);
      setUnavailableReason(claimDonor?.donorUnavailableReason || '');
      if (claimDonor) {
        setName(claimDonor.name || '');
        setPhone(claimDonor.phone || '');
        setCity(claimDonor.city || 'Kab. Landak');
        setBloodType(claimDonor.bloodType || 'O+');
      }
    }
  }, [open, initialMode, claimDonor]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const effectiveTurnstileSiteKey = (
    authConfig.turnstileSiteKey ||
    (import.meta.env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY as string | undefined) ||
    ''
  ).trim();
  const activeVerifiedRegisterEmail =
    registerVerifyMethod === 'google' ? linkedGoogleEmail : verifiedInboundEmail;
  const activeVerifiedResetEmail =
    resetVerifyMethod === 'google' ? resetGoogleEmail : resetInboundEmail;
  const showTurnstileWidget = Boolean(
    open && effectiveTurnstileSiteKey && (mode !== 'reset' || Boolean(activeVerifiedResetEmail))
  );

  // Load security verification widget whenever its container mounts (login, register, or post-verify reset)
  useEffect(() => {
    setTurnstileToken('');
    if (!showTurnstileWidget || !effectiveTurnstileSiteKey || !turnstileRef.current) return;

    let cancelled = false;
    let pollScriptTimer: ReturnType<typeof setInterval> | null = null;
    let existingScript: HTMLScriptElement | null = null;

    const renderWidget = () => {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (pollScriptTimer) {
        clearInterval(pollScriptTimer);
        pollScriptTimer = null;
      }
      if (widgetIdRef.current && window.turnstile.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = undefined;
      }
      turnstileRef.current.innerHTML = '';
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: effectiveTurnstileSiteKey,
        theme: 'auto',
        'refresh-expired': 'auto',
        callback: (token: string) => {
          setTurnstileToken(token);
          setErrorMsg((prev) =>
            prev.includes('verifikasi keamanan') ? '' : prev
          );
        },
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      existingScript = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (existingScript) {
        existingScript.addEventListener('load', renderWidget);
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = renderWidget;
        document.head.appendChild(script);
        existingScript = script;
      }
      // Fallback poll in case the script finished loading before listener attached
      pollScriptTimer = setInterval(() => {
        if (window.turnstile) {
          renderWidget();
        }
      }, 150);
    }

    return () => {
      cancelled = true;
      if (pollScriptTimer) clearInterval(pollScriptTimer);
      if (existingScript) existingScript.removeEventListener('load', renderWidget);
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = undefined;
      }
    };
  }, [showTurnstileWidget, effectiveTurnstileSiteKey, mode]);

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
        // ignore transient check
      }
      return false;
    };

    const stopPolling = () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const payload = event.data as
        | { type?: string; error?: string; email?: string; name?: string }
        | undefined;
      if (!payload || typeof payload.type !== 'string') return;

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        setGoogleLoading(false);
        void verifySession();
      } else if (payload.type === 'GOOGLE_LINK_READY') {
        stopPolling();
        setGoogleLoading(false);
        const verifiedEmail = payload.email || '';
        setLinkedGoogleEmail(verifiedEmail);
        setVerifiedInboundEmail('');
        setRegisterVerifyMethod('google');
        setEmail(verifiedEmail);
        if (payload.name && !name.trim()) {
          setName(payload.name);
        }
        setErrorMsg('');
        onShowToast('Google Tertaut', `Akun Google ${verifiedEmail} terverifikasi.`);
      } else if (payload.type === 'GOOGLE_RESET_READY') {
        stopPolling();
        setGoogleLoading(false);
        const verifiedEmail = payload.email || '';
        setResetGoogleEmail(verifiedEmail);
        setResetInboundEmail('');
        setResetVerifyMethod('google');
        setErrorMsg('');
        onShowToast('Email Terverifikasi', `Silakan masukkan kata sandi baru untuk ${verifiedEmail}.`);
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        setGoogleLoading(false);
        setErrorMsg(payload.error || 'Autentikasi Google dibatalkan atau gagal.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, onAuthenticated, onClose, onShowToast, name]);

  if (!open) return null;

  const startGoogleOAuth = async (purpose: OAuthFlowPurpose = 'login') => {
    setErrorMsg('');
    setGoogleLoading(true);
    activePurposeRef.current = purpose;

    try {
      const resp = await fetch(`/api/auth/google/url?purpose=${encodeURIComponent(purpose)}`, {
        credentials: 'include',
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setGoogleLoading(false);
        setErrorMsg('Layanan autentikasi belum tersedia pada domain ini.');
        return;
      }

      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setGoogleLoading(false);
        setErrorMsg(data.error || 'Login Google belum tersedia saat ini.');
        return;
      }

      const popup = window.open(
        data.url,
        'nadidonor-oauth-google',
        'width=520,height=640,scrollbars=yes,resizable=yes'
      );

      if (!popup) {
        setGoogleLoading(false);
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
          setGoogleLoading(false);
          if (activePurposeRef.current === 'login') {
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
        }
      }, 500);
    } catch {
      setGoogleLoading(false);
      setErrorMsg('Gagal menghubungi layanan login Google.');
    }
  };

  const handleSubmitEmailForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const registerEmailToUse = linkedGoogleEmail || verifiedInboundEmail;
    if (mode === 'register' && !registerEmailToUse) {
      setErrorMsg(
        'Silakan verifikasi email Anda terlebih dahulu (via Kirim Email Arah Balik atau akun Google).'
      );
      return;
    }

    if (authConfig.turnstileEnforced && !turnstileToken) {
      setErrorMsg(
        effectiveTurnstileSiteKey
          ? 'Selesaikan verifikasi keamanan (Cloudflare Turnstile) di bawah terlebih dahulu.'
          : 'Konfigurasi Turnstile belum lengkap: VITE_CLOUDFLARE_TURNSTILE_SITE_KEY belum diatur di Cloudflare Workers.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const bodyPayload =
        mode === 'register'
          ? {
              name,
              email: registerEmailToUse,
              password,
              bloodType,
              city,
              phone,
              donorAvailable: !cannotDonate,
              donorUnavailableReason: cannotDonate ? unavailableReason.trim() : '',
              turnstileToken,
              claimDonorId: claimDonor?.id || undefined,
            }
          : { email, password, turnstileToken };

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(bodyPayload),
      });

      const data = (await resp.json()) as {
        user?: AuthUser;
        claimedDonor?: Donor | null;
        claimNotice?: string;
        error?: string;
      };
      if (!resp.ok || !data.user) {
        setErrorMsg(data.error || 'Autentikasi gagal. Periksa kembali data Anda.');
        if (widgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(widgetIdRef.current);
        }
        setTurnstileToken('');
        return;
      }

      if (mode === 'register') {
        setLinkedGoogleEmail('');
        setVerifiedInboundEmail('');
      }
      onShowToast(
        data.claimedDonor
          ? 'Akun Terdaftar & Kartu Diklaim'
          : mode === 'register'
            ? 'Akun Terdaftar'
            : 'Berhasil Masuk',
        data.claimedDonor
          ? `Halo ${data.user.name}, kartu ${data.claimedDonor.id} (${data.claimedDonor.phone}) kini resmi menjadi milik Anda.`
          : data.claimNotice || `Halo ${data.user.name}, akun Anda kini aktif.`
      );
      onAuthenticated(data.user);
      onClose();
    } catch {
      setErrorMsg('Tidak dapat terhubung ke server NadiDonor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const isResetViaGoogle = Boolean(resetGoogleEmail);
    const isResetViaInboundEmail = Boolean(resetInboundEmail);

    if (!isResetViaGoogle && !isResetViaInboundEmail) {
      setErrorMsg('Silakan verifikasi kepemilikan email Anda terlebih dahulu.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    if (authConfig.turnstileEnforced && !turnstileToken) {
      setErrorMsg(
        effectiveTurnstileSiteKey
          ? 'Selesaikan verifikasi keamanan (Cloudflare Turnstile) di bawah terlebih dahulu.'
          : 'Konfigurasi Turnstile belum lengkap: VITE_CLOUDFLARE_TURNSTILE_SITE_KEY belum diatur di Cloudflare Workers.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isResetViaGoogle
        ? '/api/auth/reset-password-google'
        : '/api/auth/reset-password-email';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newPassword: password, turnstileToken }),
      });

      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        setErrorMsg(data.error || 'Gagal memperbarui kata sandi.');
        if (widgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(widgetIdRef.current);
        }
        setTurnstileToken('');
        return;
      }

      setResetGoogleEmail('');
      setResetInboundEmail('');
      setPassword('');
      setConfirmPassword('');
      onShowToast(
        'Kata Sandi Diperbarui',
        `Sandi akun ${data.user.email} berhasil diubah dan Anda telah masuk.`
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
              Akun NadiDonor Terpadu
            </p>
            <h3 className="text-lg font-extrabold mt-0.5">
              {mode === 'login'
                ? 'Masuk ke Akun Anda'
                : mode === 'register'
                  ? 'Daftar Akun Pendonor Baru'
                  : 'Reset Kata Sandi Akun'}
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
              mode === 'login' || mode === 'reset'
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

        {claimDonor && (
          <div
            className="surface-inset rounded-2xl p-3.5 mb-3.5 border space-y-1"
            style={{ borderColor: 'var(--accent)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                Klaim Nomor &amp; Kartu Direktori
              </span>
              <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums">
                {claimDonor.bloodType}
              </span>
            </div>
            <p className="text-xs font-extrabold">
              {claimDonor.name} · <span className="tabular-nums">{claimDonor.phone}</span>
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Selesaikan pendaftaran atau masuk dengan Google untuk langsung menjadikan kartu{' '}
              <strong>{claimDonor.id}</strong> milik akun Anda.
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="pill-crit rounded-2xl px-3.5 py-2.5 text-xs font-bold mb-3.5">{errorMsg}</div>
        )}

        {mode === 'reset' ? (
          <div className="space-y-3.5">
            {!activeVerifiedResetEmail && (
              <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetVerifyMethod('inbound_email');
                    setErrorMsg('');
                  }}
                  className="py-2 px-2 rounded-xl text-[11px] font-extrabold transition"
                  style={
                    resetVerifyMethod === 'inbound_email'
                      ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                      : { background: 'transparent', color: 'var(--text-secondary)' }
                  }
                >
                  Kirim Email Arah Balik
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetVerifyMethod('google');
                    setErrorMsg('');
                  }}
                  className="py-2 px-2 rounded-xl text-[11px] font-extrabold transition"
                  style={
                    resetVerifyMethod === 'google'
                      ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                      : { background: 'transparent', color: 'var(--text-secondary)' }
                  }
                >
                  Akun Google
                </button>
              </div>
            )}

            {!activeVerifiedResetEmail ? (
              resetVerifyMethod === 'inbound_email' ? (
                <InboundEmailVerifyBox
                  purpose="reset_password"
                  defaultRecipientEmail={authConfig.inboundVerifyEmail}
                  initialEmail={email}
                  verifiedEmail={resetInboundEmail}
                  onVerified={(verified) => {
                    setResetInboundEmail(verified);
                    setResetGoogleEmail('');
                    setErrorMsg('');
                  }}
                  onResetVerification={() => setResetInboundEmail('')}
                  onShowToast={onShowToast}
                />
              ) : (
                <div className="space-y-3">
                  <div className="surface-inset rounded-2xl p-3.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Masuk ke akun Google yang terdaftar di NadiDonor untuk verifikasi otomatis, lalu langsung masukkan kata sandi baru Anda.
                  </div>
                  <button
                    type="button"
                    onClick={() => void startGoogleOAuth('password_reset')}
                    disabled={googleLoading}
                    className="btn-cta w-full rounded-2xl px-4 py-3 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2.5 disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#ffffff"
                        d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.5 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
                      />
                    </svg>
                    <span>
                      {googleLoading ? 'Memverifikasi Google...' : 'Verifikasi Email dengan Akun Google'}
                    </span>
                  </button>
                </div>
              )
            ) : (
              <form onSubmit={handleSubmitResetPassword} className="space-y-3">
                <div className="pill-ok rounded-2xl px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-between gap-2">
                  <span className="truncate">
                    {resetGoogleEmail ? 'Google Terverifikasi' : 'Email Terverifikasi'}:{' '}
                    {activeVerifiedResetEmail}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setResetGoogleEmail('');
                      setResetInboundEmail('');
                    }}
                    className="underline text-[11px] shrink-0"
                  >
                    Ganti
                  </button>
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Kata Sandi Baru *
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

                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Ulangi Kata Sandi Baru *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang kata sandi baru"
                    className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                  />
                </div>

                {effectiveTurnstileSiteKey && (
                  <div className="surface-inset rounded-2xl p-3 space-y-2">
                    <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
                    {!turnstileToken && (
                      <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        <span>Tunggu centang hijau verifikasi keamanan...</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (widgetIdRef.current && window.turnstile?.reset) {
                              window.turnstile.reset(widgetIdRef.current);
                            }
                          }}
                          className="underline font-bold"
                          style={{ color: 'var(--accent)' }}
                        >
                          Muat Ulang
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-cta w-full rounded-2xl font-extrabold text-sm py-3 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Kata Sandi Baru & Masuk'}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
              }}
              className="btn-tactile w-full rounded-2xl text-xs font-extrabold py-2.5"
            >
              ← Kembali ke Halaman Masuk
            </button>
          </div>
        ) : (
          <>
            {/* Quick Google Login */}
            <button
              type="button"
              onClick={() => void startGoogleOAuth('login')}
              disabled={googleLoading}
              className="btn-tactile w-full rounded-2xl px-4 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2.5 mb-3 disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.5 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
                />
              </svg>
              <span>
                {googleLoading
                  ? 'Menghubungkan Google...'
                  : mode === 'register'
                    ? 'Masuk / Daftar Instan dengan Google'
                    : 'Masuk dengan Akun Google'}
              </span>
            </button>

            <div className="flex items-center gap-3 my-3">
              <div className="h-px flex-1" style={{ background: 'var(--border-control)' }} />
              <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                {mode === 'register' ? 'atau Daftar dengan Kata Sandi' : 'atau Email & Kata Sandi'}
              </span>
              <div className="h-px flex-1" style={{ background: 'var(--border-control)' }} />
            </div>

            <form onSubmit={handleSubmitEmailForm} className="space-y-3">
              {mode === 'register' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold">
                      Langkah 1: Verifikasi Email (Wajib)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        linkedGoogleEmail || verifiedInboundEmail ? 'pill-ok' : 'pill-warn'
                      }`}
                    >
                      {linkedGoogleEmail || verifiedInboundEmail
                        ? 'Terverifikasi'
                        : 'Belum Diverifikasi'}
                    </span>
                  </div>

                  {!linkedGoogleEmail && !verifiedInboundEmail && (
                    <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterVerifyMethod('inbound_email');
                          setErrorMsg('');
                        }}
                        className="py-1.5 px-2 rounded-xl text-[11px] font-extrabold transition"
                        style={
                          registerVerifyMethod === 'inbound_email'
                            ? {
                                background: 'var(--surface-strong)',
                                color: 'var(--accent)',
                                boxShadow: 'var(--shadow-outset)',
                              }
                            : { background: 'transparent', color: 'var(--text-secondary)' }
                        }
                      >
                        Kirim Email Arah Balik
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterVerifyMethod('google');
                          setErrorMsg('');
                        }}
                        className="py-1.5 px-2 rounded-xl text-[11px] font-extrabold transition"
                        style={
                          registerVerifyMethod === 'google'
                            ? {
                                background: 'var(--surface-strong)',
                                color: 'var(--accent)',
                                boxShadow: 'var(--shadow-outset)',
                              }
                            : { background: 'transparent', color: 'var(--text-secondary)' }
                        }
                      >
                        Tautkan Google
                      </button>
                    </div>
                  )}

                  {registerVerifyMethod === 'inbound_email' && !linkedGoogleEmail ? (
                    <InboundEmailVerifyBox
                      purpose="register"
                      defaultRecipientEmail={authConfig.inboundVerifyEmail}
                      initialEmail={email}
                      verifiedEmail={verifiedInboundEmail}
                      onVerified={(verified) => {
                        setVerifiedInboundEmail(verified);
                        setLinkedGoogleEmail('');
                        setEmail(verified);
                        setErrorMsg('');
                      }}
                      onResetVerification={() => {
                        setVerifiedInboundEmail('');
                        setEmail('');
                      }}
                      onShowToast={onShowToast}
                    />
                  ) : (
                    <div className="surface-inset rounded-2xl p-3.5 space-y-2">
                      {linkedGoogleEmail ? (
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold truncate" style={{ color: 'var(--text-secondary)' }}>
                            Google: {linkedGoogleEmail}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setLinkedGoogleEmail('');
                              setEmail('');
                            }}
                            className="text-[11px] font-extrabold underline shrink-0"
                            style={{ color: 'var(--accent)' }}
                          >
                            Ganti Metode
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startGoogleOAuth('link_register')}
                          disabled={googleLoading}
                          className="btn-tactile w-full py-2 rounded-xl text-xs font-extrabold disabled:opacity-60"
                        >
                          {googleLoading ? 'Membuka Google...' : 'Tautkan & Verifikasi Google'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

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
                  readOnly={mode === 'register'}
                  value={
                    mode === 'register'
                      ? linkedGoogleEmail || verifiedInboundEmail || activeVerifiedRegisterEmail
                      : email
                  }
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? 'Terisi otomatis setelah verifikasi email di Langkah 1'
                      : 'nama@email.com'
                  }
                  className={`field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                    mode === 'register' ? 'opacity-80 cursor-not-allowed' : ''
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                    Kata Sandi *
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setErrorMsg('');
                        setPassword('');
                        setConfirmPassword('');
                      }}
                      className="text-[11px] font-extrabold underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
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

              {mode === 'register' && (
                <div className="surface-inset rounded-2xl p-3.5 space-y-2.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cannotDonate}
                      onChange={(e) => setCannotDonate(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="text-xs font-extrabold block">
                        Nonaktifkan status pendonor (saya saat ini tidak bisa mendonor)
                      </span>
                      <span className="text-[11px] block mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        Anda tetap bisa menggunakan akun NadiDonor. Status ini dapat diubah kapan saja melalui Panel Pengguna.
                      </span>
                    </span>
                  </label>
                  {cannotDonate && (
                    <div>
                      <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Catatan / Alasan (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={unavailableReason}
                        onChange={(e) => setUnavailableReason(e.target.value)}
                        placeholder="Mis. sedang pemulihan, hamil/menyusui, atau kondisi medis"
                        className="field-control w-full rounded-xl px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                  )}
                </div>
              )}

              {effectiveTurnstileSiteKey && (
                <div className="surface-inset rounded-2xl p-3 space-y-2">
                  <div ref={turnstileRef} className="min-h-[65px] flex items-center justify-center" />
                  {!turnstileToken && (
                    <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      <span>Tunggu centang hijau verifikasi keamanan...</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (widgetIdRef.current && window.turnstile?.reset) {
                            window.turnstile.reset(widgetIdRef.current);
                          }
                        }}
                        className="underline font-bold"
                        style={{ color: 'var(--accent)' }}
                      >
                        Muat Ulang
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  submitting ||
                  (mode === 'register' && !linkedGoogleEmail && !verifiedInboundEmail)
                }
                className="btn-cta w-full rounded-2xl font-extrabold text-sm py-3 disabled:opacity-60"
              >
                {submitting
                  ? 'Memproses...'
                  : mode === 'register'
                    ? 'Daftar & Masuk Sekarang'
                    : 'Masuk ke Akun'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
