import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildInboundEmailLinks,
  DEFAULT_INBOUND_VERIFY_EMAIL,
  normalizeVerifyEmail,
  type EmailChallengePurpose,
} from '../utils/inboundEmailVerify';
import { QrCodeImage } from './QrCodeImage';

interface InboundEmailVerifyBoxProps {
  purpose: EmailChallengePurpose;
  defaultRecipientEmail?: string;
  initialEmail?: string;
  verifiedEmail: string;
  onVerified: (email: string) => void;
  onResetVerification: () => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

interface ActiveChallenge {
  challengeId: string;
  code: string;
  email: string;
  recipientEmail: string;
  expiresAt: string;
}

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const InboundEmailVerifyBox: React.FC<InboundEmailVerifyBoxProps> = ({
  purpose,
  defaultRecipientEmail,
  initialEmail = '',
  verifiedEmail,
  onVerified,
  onResetVerification,
  onShowToast,
}) => {
  const [inputEmail, setInputEmail] = useState(initialEmail);
  const [starting, setStarting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [localError, setLocalError] = useState('');
  const [challenge, setChallenge] = useState<ActiveChallenge | null>(null);
  const [expired, setExpired] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showQr, setShowQr] = useState(false);
  const [copiedField, setCopiedField] = useState<'recipient' | 'code' | 'subject' | null>(null);

  useEffect(() => {
    if (initialEmail && !inputEmail) {
      setInputEmail(initialEmail);
    }
  }, [initialEmail, inputEmail]);

  const checkStatus = useCallback(
    async (manual = false) => {
      if (!challenge || verifiedEmail) return;
      if (manual) setChecking(true);
      try {
        const resp = await fetch(
          `/api/auth/email-challenge/status?id=${encodeURIComponent(challenge.challengeId)}`,
          { credentials: 'include' }
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          status?: 'pending' | 'verified' | 'consumed' | 'expired';
          email?: string;
        };
        if (data.status === 'verified' && data.email) {
          setExpired(false);
          onVerified(data.email);
          onShowToast(
            'Email Terverifikasi',
            `Email ${data.email} berhasil dikonfirmasi secara otomatis.`
          );
        } else if (data.status === 'expired' || data.status === 'consumed') {
          setExpired(true);
          if (manual) {
            onShowToast(
              'Kode Kedaluwarsa',
              'Kode verifikasi sudah habis waktunya. Silakan buat kode baru.',
              true
            );
          }
        } else if (manual) {
          onShowToast(
            'Menunggu Email Masuk',
            'Email verifikasi belum terdeteksi. Pastikan dikirim dari alamat email yang sama persis.'
          );
        }
      } catch {
        if (manual) {
          onShowToast('Gagal Memeriksa', 'Koneksi terganggu. Coba periksa kembali.', true);
        }
      } finally {
        if (manual) setChecking(false);
      }
    },
    [challenge, verifiedEmail, onVerified, onShowToast]
  );

  // Live countdown ticker while waiting
  useEffect(() => {
    if (!challenge || verifiedEmail || expired) return;
    const tick = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (Date.parse(challenge.expiresAt) <= current) {
        setExpired(true);
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [challenge, verifiedEmail, expired]);

  // Automatic 3-second polling while pending
  useEffect(() => {
    if (!challenge || verifiedEmail || expired) return;
    const poller = setInterval(() => {
      void checkStatus(false);
    }, 3000);
    return () => clearInterval(poller);
  }, [challenge, verifiedEmail, expired, checkStatus]);

  const handleStartChallenge = async () => {
    setLocalError('');
    const normalized = normalizeVerifyEmail(inputEmail);
    if (!normalized) {
      setLocalError('Masukkan alamat email yang valid (contoh: nama@gmail.com).');
      return;
    }

    setStarting(true);
    try {
      const resp = await fetch('/api/auth/email-challenge/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: normalized, purpose }),
      });
      const data = (await resp.json()) as {
        challengeId?: string;
        code?: string;
        email?: string;
        recipientEmail?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!resp.ok || !data.challengeId || !data.code || !data.email || !data.expiresAt) {
        setLocalError(data.error || 'Gagal membuat kode verifikasi email.');
        return;
      }
      setChallenge({
        challengeId: data.challengeId,
        code: data.code,
        email: data.email,
        recipientEmail: data.recipientEmail || defaultRecipientEmail || DEFAULT_INBOUND_VERIFY_EMAIL,
        expiresAt: data.expiresAt,
      });
      setExpired(false);
      setNowMs(Date.now());
      onShowToast(
        'Kode Verifikasi Siap',
        'Kirim email dari alamat Anda menggunakan salah satu tombol di bawah, lalu tunggu beberapa detik.'
      );
    } catch {
      setLocalError('Tidak dapat terhubung ke server NadiDonor.');
    } finally {
      setStarting(false);
    }
  };

  const handleCopy = async (text: string, field: 'recipient' | 'code' | 'subject', label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
      onShowToast('Disalin', `${label} berhasil disalin ke clipboard.`);
    } catch {
      onShowToast('Gagal Menyalin', 'Silakan salin teks secara manual.', true);
    }
  };

  const links = useMemo(() => {
    if (!challenge) return null;
    return buildInboundEmailLinks(challenge.recipientEmail, challenge.code, purpose);
  }, [challenge, purpose]);

  const remainingMs = challenge ? Math.max(0, Date.parse(challenge.expiresAt) - nowMs) : 0;

  if (verifiedEmail) {
    return (
      <div className="pill-ok rounded-2xl px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-between gap-2">
        <span className="truncate">Email Terverifikasi: {verifiedEmail}</span>
        <button
          type="button"
          onClick={() => {
            setChallenge(null);
            setExpired(false);
            onResetVerification();
          }}
          className="underline text-[11px] shrink-0"
        >
          Ganti Email
        </button>
      </div>
    );
  }

  return (
    <div className="surface-inset rounded-2xl p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold">
            Verifikasi Kirim Email Arah Balik (Gratis Tanpa OTP)
          </p>
          <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Anda cukup mengirim 1 email singkat dari alamat email Anda sendiri — sistem akan langsung memverifikasi otomatis dalam hitungan detik.
          </p>
        </div>
        {challenge && !expired && (
          <span className="pill-warn px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums shrink-0">
            {formatCountdown(remainingMs)}
          </span>
        )}
      </div>

      {localError && (
        <div className="pill-crit rounded-xl px-3 py-2 text-[11px] font-bold">{localError}</div>
      )}

      {!challenge || expired ? (
        <div className="space-y-2.5">
          {expired && (
            <div className="pill-warn rounded-xl px-3 py-2 text-[11px] font-bold">
              Kode sebelumnya telah kedaluwarsa. Klik tombol di bawah untuk membuat kode baru.
            </div>
          )}
          <div>
            <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
              {purpose === 'reset_password'
                ? 'Masukkan Email Akun NadiDonor Anda *'
                : 'Masukkan Alamat Email Anda (Gmail / Outlook / Yahoo / lainnya) *'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={inputEmail}
                onChange={(e) => {
                  setInputEmail(e.target.value);
                  setLocalError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleStartChallenge();
                  }
                }}
                placeholder="nama@gmail.com"
                className="field-control flex-1 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
              />
              <button
                type="button"
                disabled={starting}
                onClick={() => void handleStartChallenge()}
                className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold shrink-0 disabled:opacity-60"
              >
                {starting ? 'Menyiapkan...' : expired ? 'Buat Kode Baru' : 'Buat Kode Verifikasi'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        links && (
          <div className="space-y-3">
            {/* Active instruction & live polling indicator */}
            <div
              className="rounded-xl p-3 border space-y-2"
              style={{ background: 'var(--surface-strong)', borderColor: 'var(--border-control)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span className="text-[11px] font-extrabold truncate">
                    Menunggu email dari: {challenge.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setExpired(false);
                    setShowQr(false);
                  }}
                  className="text-[11px] font-extrabold underline shrink-0"
                  style={{ color: 'var(--accent)' }}
                >
                  Ubah Email
                </button>
              </div>

              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <strong>Penting:</strong> Kirim email dari <strong>{challenge.email}</strong> (jangan dari alamat lain) dan langsung tekan <strong>Kirim / Send</strong> tanpa mengubah kode verifikasi.
              </p>
            </div>

            {/* Option 1: Direct Webmail Links (Best for Laptop / PC) */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Cara Cepat di Laptop / PC (Langsung Buka Webmail)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <a
                  href={links.gmailWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-cta rounded-xl px-3 py-2 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                >
                  <span>Buka Gmail Web</span>
                  <span aria-hidden="true">↗</span>
                </a>
                <a
                  href={links.outlookWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-tactile rounded-xl px-3 py-2 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                >
                  <span>Outlook Web</span>
                  <span aria-hidden="true">↗</span>
                </a>
                <a
                  href={links.yahooWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-tactile rounded-xl px-3 py-2 text-xs font-extrabold text-center flex items-center justify-center gap-1.5"
                >
                  <span>Yahoo Mail</span>
                  <span aria-hidden="true">↗</span>
                </a>
              </div>
            </div>

            {/* Option 2: Native Email App (Best for Mobile) + Scan QR from Phone (PC -> Phone) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={links.mailtoUrl}
                className="btn-tactile rounded-xl px-3 py-2 text-xs font-extrabold text-center"
              >
                Buka Aplikasi Email (HP)
              </a>
              <button
                type="button"
                onClick={() => setShowQr((prev) => !prev)}
                className="btn-tactile rounded-xl px-3 py-2 text-xs font-extrabold text-center"
              >
                {showQr ? 'Sembunyikan QR HP' : 'Scan QR dari HP (PC → HP)'}
              </button>
            </div>

            {showQr && (
              <div
                className="rounded-2xl p-3.5 border flex flex-col sm:flex-row items-center gap-3.5"
                style={{ background: 'var(--surface-strong)', borderColor: 'var(--border-control)' }}
              >
                <div className="w-36 h-36 bg-white p-2 rounded-xl shrink-0 border border-slate-200">
                  <QrCodeImage
                    data={links.mailtoUrl}
                    size={176}
                    alt="QR Code Kirim Email Verifikasi NadiDonor"
                    className="w-full h-full block"
                  />
                </div>
                <div className="space-y-1.5 text-center sm:text-left">
                  <p className="text-xs font-extrabold">Login Gmail Hanya di HP?</p>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Scan QR ini menggunakan kamera HP Anda. Aplikasi email di HP akan langsung terbuka dengan tujuan &amp; kode terisi otomatis — cukup tekan <strong>Kirim</strong>, dan halaman laptop ini akan langsung terverifikasi!
                  </p>
                </div>
              </div>
            )}

            {/* Option 3: Manual Copy Box */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Atau Salin Manual ke Email Anda
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div
                  className="rounded-xl px-3 py-2 border flex items-center justify-between gap-2"
                  style={{ background: 'var(--surface-strong)', borderColor: 'var(--border-control)' }}
                >
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold block" style={{ color: 'var(--text-muted)' }}>
                      Kirim Ke (Tujuan)
                    </span>
                    <code className="text-[11px] font-mono font-bold block truncate select-all">
                      {links.recipient}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(links.recipient, 'recipient', 'Alamat tujuan')}
                    className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold shrink-0"
                  >
                    {copiedField === 'recipient' ? 'Tersalin' : 'Salin'}
                  </button>
                </div>

                <div
                  className="rounded-xl px-3 py-2 border flex items-center justify-between gap-2"
                  style={{ background: 'var(--surface-strong)', borderColor: 'var(--border-control)' }}
                >
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold block" style={{ color: 'var(--text-muted)' }}>
                      Kode Verifikasi (Subjek / Isi)
                    </span>
                    <code className="text-xs font-mono font-extrabold tracking-wider block truncate select-all">
                      {challenge.code}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(challenge.code, 'code', 'Kode verifikasi')}
                    className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold shrink-0"
                  >
                    {copiedField === 'code' ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
              </div>
            </div>

            {/* Manual check button */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                Memeriksa otomatis setiap 3 detik...
              </span>
              <button
                type="button"
                disabled={checking}
                onClick={() => void checkStatus(true)}
                className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold disabled:opacity-60"
              >
                {checking ? 'Memeriksa...' : 'Cek Status Sekarang'}
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
};
