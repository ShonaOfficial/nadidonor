import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuthUser,
  DonationAccountType,
  DonationComment,
  DonationSettings,
  TabId,
} from '../types/nadidonor';
import { formatRupiah, sanitizeDigitsOnly } from '../utils/donation';

interface DonasiViewProps {
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  donationSettings: DonationSettings;
  onCopyText: (text: string, title: string) => void;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
  onSwitchTab: (tab: TabId) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

const ACCOUNT_TYPE_LABELS: Record<DonationAccountType, string> = {
  bank: 'Transfer Bank',
  ewallet: 'E-Wallet',
  qris: 'QRIS',
  other: 'Metode Lainnya',
};

const QUICK_AMOUNT_PRESETS = ['10000', '25000', '50000', '100000', '250000'];

function formatCommentTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function buildWhatsappUrl(rawPhone: string): string | null {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export const DonasiView: React.FC<DonasiViewProps> = ({
  currentUser,
  isAuthLoading = false,
  donationSettings,
  onCopyText,
  onOpenAuthModal,
  onSwitchTab,
  onShowToast,
}) => {
  const [comments, setComments] = useState<DonationComment[]>([]);
  const [totalComments, setTotalComments] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingComments, setLoadingComments] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  // Comment composer states
  const [authorName, setAuthorName] = useState(currentUser?.name || '');
  const [hideName, setHideName] = useState(false);
  const [amountDigits, setAmountDigits] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin inline delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const pageSize = Math.max(1, Math.min(50, donationSettings.commentsPerPage || 5));

  useEffect(() => {
    if (currentUser?.name && !authorName.trim()) {
      setAuthorName(currentUser.name);
    }
  }, [currentUser?.name, authorName]);

  useEffect(() => {
    if (!donationSettings.allowAnonymousName && hideName) {
      setHideName(false);
    }
  }, [donationSettings.allowAnonymousName, hideName]);

  const loadInitialComments = useCallback(async () => {
    setLoadingComments(true);
    try {
      const resp = await fetch(`/api/donations/comments?offset=0&limit=${pageSize}`, {
        credentials: 'include',
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        comments?: DonationComment[];
        total?: number;
        hasMore?: boolean;
        totalAmount?: number;
      };
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setTotalComments(Number(data.total || 0));
      setHasMore(Boolean(data.hasMore));
      setTotalAmount(Number(data.totalAmount || 0));
    } catch {
      // keep current state
    } finally {
      setLoadingComments(false);
    }
  }, [pageSize]);

  useEffect(() => {
    void loadInitialComments();
  }, [loadInitialComments]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const resp = await fetch(
        `/api/donations/comments?offset=${comments.length}&limit=${pageSize}`,
        { credentials: 'include' }
      );
      if (!resp.ok) {
        onShowToast('Gagal Memuat', 'Tidak dapat memuat komentar berikutnya.', true);
        return;
      }
      const data = (await resp.json()) as {
        comments?: DonationComment[];
        total?: number;
        hasMore?: boolean;
        totalAmount?: number;
      };
      const nextBatch = Array.isArray(data.comments) ? data.comments : [];
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const merged = [...prev];
        for (const item of nextBatch) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setTotalComments(Number(data.total || 0));
      setHasMore(Boolean(data.hasMore));
      if (typeof data.totalAmount === 'number') setTotalAmount(data.totalAmount);
    } catch {
      onShowToast('Koneksi Bermasalah', 'Gagal memuat komentar lebih banyak.', true);
    } finally {
      setLoadingMore(false);
    }
  };

  // Strict numeric-only keydown filter so letters/symbols can never be entered
  const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowedKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Enter',
      'Escape',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
    ];
    if (allowedKeys.includes(e.key)) return;
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAmountDigits(sanitizeDigitsOnly(e.target.value, 12));
  };

  const handleAmountPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const clean = sanitizeDigitsOnly(pasted, 12);
    setAmountDigits((prev) => sanitizeDigitsOnly(`${prev}${clean}`, 12));
  };

  const parsedAmount = useMemo(() => {
    if (!amountDigits) return 0;
    const n = Number(amountDigits);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }, [amountDigits]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!donationSettings.commentsEnabled) {
      onShowToast('Komentar Dinonaktifkan', 'Fitur komentar sedang ditutup oleh Administrator.', true);
      return;
    }
    if (donationSettings.requireLoginToComment && !currentUser) {
      onShowToast('Masuk Diperlukan', 'Silakan masuk akun terlebih dahulu untuk mengirim komentar.', true);
      onOpenAuthModal('login');
      return;
    }

    const effectiveHideName = donationSettings.allowAnonymousName && hideName;
    const cleanName = authorName.trim();
    const cleanMsg = message.trim();

    if (!effectiveHideName && cleanName.length < 2) {
      onShowToast('Nama Diperlukan', 'Masukkan nama Anda (min. 2 huruf) atau centang sembunyikan nama.', true);
      return;
    }
    if (cleanMsg.length < 2) {
      onShowToast('Pesan Terlalu Pendek', 'Tuliskan doa atau pesan dukungan minimal 2 karakter.', true);
      return;
    }
    if (amountDigits && !/^\d+$/.test(amountDigits)) {
      onShowToast('Nominal Tidak Valid', 'Kolom jumlah donasi hanya menerima angka tanpa huruf.', true);
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/donations/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          authorName: effectiveHideName ? '' : cleanName,
          hideName: effectiveHideName,
          amount: donationSettings.showAmountField ? amountDigits : '',
          message: cleanMsg,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        comment?: DonationComment;
        total?: number;
        totalAmount?: number;
        error?: string;
      };
      if (!resp.ok || !data.comment) {
        onShowToast('Gagal Mengirim', data.error || 'Periksa kembali isian komentar Anda.', true);
        return;
      }

      setComments((prev) => [data.comment!, ...prev]);
      if (typeof data.total === 'number') {
        setTotalComments(data.total);
        setHasMore(comments.length + 1 < data.total);
      } else {
        setTotalComments((prev) => prev + 1);
      }
      if (typeof data.totalAmount === 'number') {
        setTotalAmount(data.totalAmount);
      }
      setAmountDigits('');
      setMessage('');
      onShowToast('Terima Kasih!', 'Doa dan pesan dukungan donasi Anda berhasil ditampilkan.');
    } catch {
      onShowToast('Koneksi Bermasalah', 'Tidak dapat mengirim komentar ke server.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminDeleteComment = async (commentId: string) => {
    setDeletingId(commentId);
    try {
      const resp = await fetch(`/api/admin/donations/comments/${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        total?: number;
        totalAmount?: number;
        error?: string;
      };
      if (!resp.ok) {
        onShowToast('Gagal Menghapus', data.error || 'Tidak dapat menghapus komentar.', true);
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setConfirmDeleteId(null);
      if (typeof data.total === 'number') {
        setTotalComments(data.total);
        setHasMore(Math.max(0, comments.length - 1) < data.total);
      } else {
        setTotalComments((prev) => Math.max(0, prev - 1));
      }
      if (typeof data.totalAmount === 'number') {
        setTotalAmount(data.totalAmount);
      }
      onShowToast('Komentar Dihapus', 'Komentar donasi telah dihapus oleh Admin.');
    } catch {
      onShowToast('Koneksi Bermasalah', 'Gagal menghapus komentar donasi.', true);
    } finally {
      setDeletingId(null);
    }
  };

  const targetAmount = Math.max(0, Number(donationSettings.targetAmount || 0));
  const progressPct = targetAmount > 0 ? Math.min(100, Math.round((totalAmount / targetAmount) * 100)) : 0;
  const remainingComments = Math.max(0, totalComments - comments.length);
  const waUrl = buildWhatsappUrl(donationSettings.contactWhatsapp || '');
  const isAdmin = currentUser?.role === 'admin';

  return (
    <section className="space-y-5">
      {/* Campaign Hero & Summary Banner */}
      <div className="surface-card rounded-3xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="pill-crit px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider">
                Donasi Operasional &amp; Kemanusiaan
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  donationSettings.enabled ? 'pill-ok' : 'pill-warn'
                }`}
              >
                {donationSettings.enabled ? 'Menerima Donasi' : 'Sementara Ditutup'}
              </span>
            </div>
            <h1 className="fluid-h1 font-extrabold">{donationSettings.title}</h1>
            {donationSettings.subtitle && (
              <p className="text-xs sm:text-sm font-bold" style={{ color: 'var(--accent)' }}>
                {donationSettings.subtitle}
              </p>
            )}
            {donationSettings.description && (
              <p className="text-xs sm:text-sm leading-relaxed pt-1" style={{ color: 'var(--text-secondary)' }}>
                {donationSettings.description}
              </p>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => onSwitchTab('admin')}
              className="btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 self-start"
            >
              Atur Rekening &amp; Donasi di Admin Panel
            </button>
          )}
        </div>

        {/* Metrics & Target Progress */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="surface-inset rounded-2xl p-4">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Total Donasi Tercatat di Dukungan
            </p>
            <p className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums" style={{ color: 'var(--accent)' }}>
              {formatRupiah(totalAmount)}
            </p>
          </div>
          <div className="surface-inset rounded-2xl p-4">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Pesan Dukungan &amp; Doa
            </p>
            <p className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
              {totalComments} <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>Komentar</span>
            </p>
          </div>
          <div className="surface-inset rounded-2xl p-4">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Saluran Resmi Tersedia
            </p>
            <p className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
              {donationSettings.accounts.length + (donationSettings.qrisImageUrl ? 1 : 0)}{' '}
              <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>Metode</span>
            </p>
          </div>
        </div>

        {targetAmount > 0 && (
          <div className="surface-inset rounded-2xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold">Progres Target Operasional</span>
              <span className="font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                {progressPct}% dari {formatRupiah(targetAmount)}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-400/20 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%`, background: 'var(--accent)' }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
        {/* Left Column: Payment Accounts, QRIS & Confirmation Contact */}
        <div className="desk:col-span-5 space-y-4">
          {!donationSettings.enabled ? (
            <div className="surface-card rounded-3xl p-5 sm:p-6 text-center space-y-2.5">
              <span className="pill-warn px-3 py-1 rounded-full text-[11px] font-extrabold inline-block">
                Penerimaan Donasi Nonaktif
              </span>
              <h2 className="fluid-h2 font-extrabold">Halaman Donasi Sedang Dijeda</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Administrator sedang menonaktifkan penerimaan donasi untuk sementara waktu. Terima kasih atas kepedulian Anda.
              </p>
            </div>
          ) : (
            <>
              <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="fluid-h2 font-extrabold">Rekening &amp; Metode Donasi Resmi</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Salin nomor rekening atau e-wallet resmi di bawah ini untuk menyalurkan dukungan Anda.
                  </p>
                </div>

                {donationSettings.accounts.length === 0 && !donationSettings.qrisImageUrl ? (
                  <div className="surface-inset rounded-2xl p-5 text-center space-y-2">
                    <p className="text-sm font-extrabold">Rekening Donasi Belum Ditambahkan</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Admin dapat menambahkan nomor rekening bank, e-wallet, atau gambar QRIS melalui menu Admin Panel &rarr; Donasi &amp; Komentar.
                    </p>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onSwitchTab('admin')}
                        className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold mt-1"
                      >
                        Tambah Rekening Sekarang
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {donationSettings.accounts.map((acc) => (
                      <div key={acc.id} className="surface-inset rounded-2xl p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span
                              className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase"
                              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              {ACCOUNT_TYPE_LABELS[acc.type] || 'Rekening'}
                            </span>
                            <h3 className="text-sm sm:text-base font-extrabold mt-1 truncate">
                              {acc.provider}
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(acc.accountNumber, `Nomor ${acc.provider} Disalin`)
                            }
                            className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0"
                          >
                            Salin Nomor
                          </button>
                        </div>

                        <div
                          className="rounded-xl px-3.5 py-2.5 font-mono text-sm sm:text-base font-extrabold tracking-wider tabular-nums select-all"
                          style={{
                            background: 'var(--surface-strong)',
                            border: '1px solid var(--border-control)',
                          }}
                        >
                          {acc.accountNumber}
                        </div>

                        <div className="text-xs space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                          <p>
                            Atas Nama: <strong style={{ color: 'var(--text-primary)' }}>{acc.accountName}</strong>
                          </p>
                          {acc.note && (
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {acc.note}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* QRIS Card if configured */}
              {donationSettings.qrisImageUrl && (
                <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-3 text-center">
                  <div className="text-left">
                    <span className="pill-ok px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
                      Scan Instan QRIS
                    </span>
                    <h2 className="fluid-h2 font-extrabold mt-1">Pindai QRIS Resmi</h2>
                  </div>
                  <div className="bg-white rounded-2xl p-3 inline-flex items-center justify-center max-w-[280px] mx-auto shadow-md border border-slate-200">
                    <img
                      src={donationSettings.qrisImageUrl}
                      alt="QRIS Donasi NadiDonor"
                      referrerPolicy="no-referrer"
                      className="w-full h-auto max-h-[300px] object-contain rounded-xl"
                    />
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Mendukung seluruh aplikasi perbankan &amp; e-wallet (QRIS Indonesia).
                  </p>
                </div>
              )}

              {/* Confirmation / WhatsApp Contact */}
              {(donationSettings.contactWhatsapp || donationSettings.contactNote) && (
                <div className="surface-card rounded-3xl p-5 space-y-3">
                  <h2 className="fluid-h2 font-extrabold">Konfirmasi &amp; Transparansi</h2>
                  {donationSettings.contactNote && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {donationSettings.contactNote}
                    </p>
                  )}
                  {donationSettings.contactWhatsapp && (
                    <div className="surface-inset rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase block" style={{ color: 'var(--text-muted)' }}>
                          WhatsApp Konfirmasi
                        </span>
                        <span className="text-sm font-extrabold tabular-nums">
                          {donationSettings.contactWhatsapp}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(donationSettings.contactWhatsapp, 'Nomor WA Konfirmasi Disalin')
                          }
                          className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold"
                        >
                          Salin WA
                        </button>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold"
                          >
                            Hubungi WA
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Column: Donation Comment Form + Load More Comments */}
        <div className="desk:col-span-7 space-y-4">
          {!donationSettings.commentsEnabled ? (
            <div className="surface-card rounded-3xl p-6 text-center space-y-2">
              <span className="pill-warn px-3 py-1 rounded-full text-[10px] font-extrabold uppercase inline-block">
                Komentar Dinonaktifkan
              </span>
              <h2 className="fluid-h2 font-extrabold">Kolom Komentar Donasi Sedang Ditutup</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Administrator saat ini menonaktifkan tampilan dan pengiriman komentar pada halaman donasi.
              </p>
            </div>
          ) : (
            <>
              {/* Comment Composer */}
              <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="fluid-h2 font-extrabold">Tulis Doa &amp; Dukungan Donatur</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Bagikan semangat kemanusiaan Anda. Anda dapat menampilkan atau menyembunyikan nama di publik.
                  </p>
                </div>

                {donationSettings.requireLoginToComment && isAuthLoading ? (
                  <div
                    role="status"
                    aria-busy="true"
                    aria-label="Memeriksa sesi komentar donasi"
                    className="surface-inset rounded-2xl p-5 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="h-11 rounded-xl auth-skeleton" />
                      <div className="h-11 rounded-xl auth-skeleton" />
                    </div>
                    <div className="h-20 rounded-xl auth-skeleton" />
                    <div className="flex justify-end">
                      <div className="h-10 w-36 rounded-xl auth-skeleton" />
                    </div>
                  </div>
                ) : donationSettings.requireLoginToComment && !currentUser ? (
                  <div className="surface-inset rounded-2xl p-5 text-center space-y-3">
                    <p className="text-xs sm:text-sm font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Masuk terlebih dahulu untuk menuliskan komentar atau dukungan pada halaman donasi.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAuthModal('login')}
                        className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold"
                      >
                        Masuk Akun
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuthModal('register')}
                        className="btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold"
                      >
                        Daftar Baru
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitComment} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="donasi-author-name"
                          className="block text-xs font-bold mb-1"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Nama Pengirim {donationSettings.allowAnonymousName && hideName ? '(Disembunyikan)' : '*'}
                        </label>
                        <input
                          id="donasi-author-name"
                          type="text"
                          maxLength={80}
                          disabled={donationSettings.allowAnonymousName && hideName}
                          required={!(donationSettings.allowAnonymousName && hideName)}
                          value={
                            donationSettings.allowAnonymousName && hideName
                              ? 'Hamba Allah (Anonim)'
                              : authorName
                          }
                          onChange={(e) => setAuthorName(e.target.value)}
                          placeholder="Nama Anda"
                          className={`field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                            donationSettings.allowAnonymousName && hideName ? 'opacity-70 cursor-not-allowed' : ''
                          }`}
                        />
                      </div>

                      {donationSettings.showAmountField && (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label
                              htmlFor="donasi-amount-input"
                              className="block text-xs font-bold"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Jumlah Donasi (Angka Saja)
                            </label>
                            {parsedAmount > 0 && (
                              <span
                                className="text-[11px] font-extrabold tabular-nums"
                                style={{ color: 'var(--accent)' }}
                              >
                                {formatRupiah(parsedAmount)}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <span
                              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-extrabold pointer-events-none"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Rp
                            </span>
                            <input
                              id="donasi-amount-input"
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              autoComplete="off"
                              value={amountDigits}
                              onKeyDown={handleAmountKeyDown}
                              onChange={handleAmountChange}
                              onPaste={handleAmountPaste}
                              placeholder="Contoh: 50000"
                              className="field-control w-full rounded-xl pl-10 pr-3.5 py-2.5 text-sm font-extrabold tabular-nums"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {donationSettings.showAmountField && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold mr-1" style={{ color: 'var(--text-muted)' }}>
                          Pilih cepat:
                        </span>
                        {QUICK_AMOUNT_PRESETS.map((preset) => {
                          const active = amountDigits === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setAmountDigits(preset)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold tabular-nums transition"
                              style={
                                active
                                  ? { background: 'var(--accent)', color: '#ffffff' }
                                  : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }
                              }
                            >
                              {formatRupiah(Number(preset))}
                            </button>
                          );
                        })}
                        {amountDigits && (
                          <button
                            type="button"
                            onClick={() => setAmountDigits('')}
                            className="px-2 py-1 rounded-lg text-[11px] font-bold"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Kosongkan
                          </button>
                        )}
                      </div>
                    )}

                    {donationSettings.allowAnonymousName && (
                      <label className="surface-inset rounded-2xl p-3 flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hideName}
                          onChange={(e) => setHideName(e.target.checked)}
                          className="w-4 h-4 accent-rose-600 rounded shrink-0"
                        />
                        <span className="text-xs font-bold">
                          Sembunyikan nama saya di daftar komentar (tampilkan sebagai{' '}
                          <strong>Hamba Allah (Anonim)</strong>)
                        </span>
                      </label>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="donasi-message"
                          className="block text-xs font-bold"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Pesan / Doa Dukungan *
                        </label>
                        <span className="text-[10px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {message.length}/500
                        </span>
                      </div>
                      <textarea
                        id="donasi-message"
                        rows={3}
                        required
                        minLength={2}
                        maxLength={500}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Tuliskan doa, harapan, atau dukungan untuk jaringan pendonor darah..."
                        className="field-control w-full rounded-2xl px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn-cta px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold disabled:opacity-60"
                      >
                        {submitting ? 'Mengirim...' : 'Kirim Komentar & Dukungan'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Comments Feed with Load More */}
              <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="fluid-h2 font-extrabold">Dukungan &amp; Komentar ({totalComments})</h2>
                    <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      Menampilkan {comments.length} dari {totalComments} komentar · {pageSize} per muatan
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadInitialComments()}
                    className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                  >
                    Segarkan
                  </button>
                </div>

                {loadingComments ? (
                  <div className="surface-inset rounded-2xl p-6 text-center text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                    Memuat komentar donasi...
                  </div>
                ) : comments.length === 0 ? (
                  <div className="surface-inset rounded-2xl p-6 text-center space-y-1">
                    <p className="text-sm font-extrabold">Belum ada komentar donasi</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Jadilah yang pertama menuliskan doa dan pesan dukungan untuk NadiDonor.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {comments.map((c) => {
                      const initials = c.hideName
                        ? 'HA'
                        : (c.displayName || 'DN')
                            .split(' ')
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((w) => w[0]?.toUpperCase())
                            .join('') || 'DN';

                      return (
                        <article key={c.id} className="surface-inset rounded-2xl p-4 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className="w-9 h-9 rounded-xl shrink-0 flex items-center justify-center text-xs font-extrabold"
                                style={{
                                  background: c.hideName ? 'var(--surface-strong)' : 'var(--accent-soft)',
                                  color: c.hideName ? 'var(--text-secondary)' : 'var(--accent)',
                                }}
                              >
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs sm:text-sm font-extrabold truncate">
                                    {c.displayName}
                                  </span>
                                  {c.hideName && (
                                    <span className="surface-card px-2 py-0.5 rounded-full text-[10px] font-bold">
                                      Anonim
                                    </span>
                                  )}
                                  {c.amount > 0 && (
                                    <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums">
                                      {formatRupiah(c.amount)}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className="text-[10px] font-semibold tabular-nums block"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {formatCommentTime(c.createdAt)}
                                </span>
                              </div>
                            </div>

                            {isAdmin && (
                              <div className="shrink-0">
                                {confirmDeleteId === c.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={deletingId === c.id}
                                      onClick={() => void handleAdminDeleteComment(c.id)}
                                      className="btn-cta min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold disabled:opacity-60"
                                    >
                                      {deletingId === c.id ? '...' : 'Ya, Hapus'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="btn-tactile min-h-0 px-2 py-1 rounded-lg text-[10px] font-bold"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(c.id)}
                                    className="pill-crit px-2.5 py-1 rounded-lg text-[10px] font-extrabold"
                                  >
                                    Hapus
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          <p
                            className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {c.message}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                )}

                {hasMore && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void handleLoadMore()}
                      className="btn-tactile w-full py-3 rounded-2xl text-xs sm:text-sm font-extrabold disabled:opacity-60"
                    >
                      {loadingMore
                        ? 'Memuat komentar lainnya...'
                        : `Muat Lebih Banyak (${remainingComments} komentar tersisa)`}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
