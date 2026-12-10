import React, { useEffect, useRef, useState } from 'react';
import { BLOOD_TYPES } from '../data/constants';
import type { AuthConfig, AuthUser, BloodType, BookingTicket, Donor, TabId } from '../types/nadidonor';

interface UserPanelViewProps {
  user: AuthUser | null;
  authConfig: AuthConfig;
  donors: Donor[];
  bookings: BookingTicket[];
  onOpenAuthModal: (mode: 'login' | 'register') => void;
  onUserUpdated: (user: AuthUser) => void;
  onLoggedOut: () => void;
  onSwitchTab: (tab: TabId) => void;
  onSelectDonorCard: (donorId: string) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

const PROVIDER_LABELS: Record<AuthUser['provider'], string> = {
  google: 'Google Account',
  cloudflare: 'Cloudflare Access',
  email: 'Email & Turnstile',
};

function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak didukung browser ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const UserPanelView: React.FC<UserPanelViewProps> = ({
  user,
  authConfig,
  donors,
  bookings,
  onOpenAuthModal,
  onUserUpdated,
  onLoggedOut,
  onSwitchTab,
  onSelectDonorCard,
  onShowToast,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || 'Kab. Landak');
  const [bloodType, setBloodType] = useState<BloodType>(user?.bloodType || 'O+');
  const [saving, setSaving] = useState(false);

  const [claimPasscode, setClaimPasscode] = useState('');
  const [claimingAdmin, setClaimingAdmin] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setAvatarUrl(user.avatarUrl || '');
      setPhone(user.phone || '');
      setCity(user.city || 'Kab. Landak');
      setBloodType(user.bloodType || 'O+');
    }
  }, [user]);

  if (!user) {
    return (
      <section className="surface-card rounded-3xl p-6 sm:p-10 text-center max-w-2xl mx-auto">
        <div
          className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center mb-4"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
            />
          </svg>
        </div>
        <h1 className="fluid-h1 font-extrabold">Panel Pengguna NadiDonor</h1>
        <p className="text-sm mt-2 max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
          Masuk atau daftar menggunakan Google, Cloudflare, atau Email untuk mengelola nama, foto profil, kartu donor tertaut, serta akses sistem.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={() => onOpenAuthModal('login')}
            className="btn-cta px-5 py-2.5 rounded-2xl text-sm font-extrabold"
          >
            Masuk Akun
          </button>
          <button
            type="button"
            onClick={() => onOpenAuthModal('register')}
            className="btn-tactile px-5 py-2.5 rounded-2xl text-sm font-extrabold"
          >
            Daftar Baru
          </button>
        </div>
      </section>
    );
  }

  const linkedDonor = donors.find((d) => d.id === user.linkedDonorId) || null;
  const initials = (name || user.name || 'ND')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onShowToast('Format Tidak Didukung', 'Pilih foto berformat PNG, JPEG, atau WEBP.', true);
      return;
    }
    try {
      const compressed = await resizeAvatarToDataUrl(file);
      if (compressed.length > 320_000) {
        onShowToast('Ukuran Foto Terlalu Besar', 'Silakan pilih foto dengan resolusi lebih kecil.', true);
        return;
      }
      setAvatarUrl(compressed);
      onShowToast('Foto Siap Disimpan', 'Klik Simpan Perubahan Profil untuk menerapkan foto baru.');
    } catch (err) {
      onShowToast('Gagal Memuat Foto', err instanceof Error ? err.message : 'Coba file gambar lain.', true);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      onShowToast('Nama Terlalu Pendek', 'Nama tampilan minimal 2 karakter.', true);
      return;
    }
    setSaving(true);
    try {
      const resp = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          avatarUrl: avatarUrl.trim(),
          phone: phone.trim(),
          city: city.trim(),
          bloodType,
        }),
      });
      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        onShowToast('Gagal Memperbarui', data.error || 'Terjadi kesalahan saat menyimpan profil.', true);
        return;
      }
      onUserUpdated(data.user);
      onShowToast('Profil Diperbarui', 'Nama tampilan dan foto profil Anda telah disimpan.');
    } catch {
      onShowToast('Koneksi Bermasalah', 'Tidak dapat terhubung ke server.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimPasscode.trim()) {
      onShowToast('Passcode Diperlukan', 'Masukkan sandi administrator.', true);
      return;
    }
    setClaimingAdmin(true);
    try {
      const resp = await fetch('/api/admin/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ passcode: claimPasscode }),
      });
      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        onShowToast('Klaim Admin Ditolak', data.error || 'Passcode Admin tidak sesuai.', true);
        return;
      }
      setClaimPasscode('');
      onUserUpdated(data.user);
      onShowToast('Akses Admin Aktif', 'Akun Anda kini memiliki hak Administrator NadiDonor.');
    } catch {
      onShowToast('Koneksi Bermasalah', 'Gagal memverifikasi akses Admin.', true);
    } finally {
      setClaimingAdmin(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // clear UI session anyway
    }
    onLoggedOut();
    onShowToast('Keluar Akun', 'Sesi Anda telah ditutup dengan aman.');
  };

  return (
    <div className="grid grid-cols-1 desk:grid-cols-12 gap-5">
      {/* Left Column: Identity Card & Role Actions */}
      <aside className="desk:col-span-5 space-y-5">
        <div className="surface-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <div
              className="w-20 h-20 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center text-xl font-extrabold border"
              style={{
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                borderColor: 'var(--border-control)',
              }}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={name || user.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                    user.role === 'admin' ? 'pill-crit' : 'pill-ok'
                  }`}
                >
                  {user.role === 'admin' ? 'Administrator' : 'Pengguna'}
                </span>
                <span className="surface-inset px-2 py-0.5 rounded-full text-[10px] font-bold">
                  {PROVIDER_LABELS[user.provider]}
                </span>
              </div>
              <h1 className="text-lg font-extrabold truncate">{user.name}</h1>
              <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                {user.email}
              </p>
              <p className="text-[11px] font-bold mt-1 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                ID Akun: {user.id} · Gol. {user.bloodType || 'O+'}
              </p>
            </div>
          </div>

          {/* Stats / Linked Card */}
          <div className="grid grid-cols-2 gap-2.5 mt-5">
            <div className="surface-inset rounded-2xl p-3">
              <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                Kartu Pendonor
              </p>
              <p className="text-sm font-extrabold mt-0.5 truncate">
                {linkedDonor ? linkedDonor.id : 'Belum Tertaut'}
              </p>
            </div>
            <div className="surface-inset rounded-2xl p-3">
              <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                Booking Jadwal
              </p>
              <p className="text-sm font-extrabold mt-0.5 tabular-nums">{bookings.length} Tiket</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            {linkedDonor ? (
              <button
                type="button"
                onClick={() => onSelectDonorCard(linkedDonor.id)}
                className="btn-cta flex-1 px-4 py-2.5 rounded-xl text-xs font-extrabold"
              >
                Buka Kartu Digital Saya
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSwitchTab('daftar')}
                className="btn-cta flex-1 px-4 py-2.5 rounded-xl text-xs font-extrabold"
              >
                Buat Kartu Pendonor
              </button>
            )}
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => onSwitchTab('admin')}
                className="btn-tactile px-4 py-2.5 rounded-xl text-xs font-extrabold"
              >
                Buka Admin Panel
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="btn-tactile w-full mt-2.5 rounded-xl text-xs font-extrabold py-2.5"
          >
            Keluar dari Akun
          </button>
        </div>

        {/* Admin Claim Card (visible for non-admins during first-run setup or when ADMIN_PASSCODE exists) */}
        {user.role !== 'admin' && (!authConfig.hasAdmin || authConfig.adminPasscodeEnvConfigured) && (
          <div className="surface-card rounded-3xl p-5 sm:p-6">
            <h2 className="fluid-h2 font-extrabold">Aktivasi Akses Admin</h2>
            <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {!authConfig.hasAdmin && !authConfig.adminPasscodeEnvConfigured
                ? 'Belum ada Administrator terdaftar. Buat kata sandi Admin pertama (min. 6 karakter) untuk mengaktifkan Admin Panel.'
                : 'Masukkan ADMIN_PASSCODE untuk meningkatkan akun ini menjadi Administrator.'}
            </p>
            <form onSubmit={handleClaimAdmin} className="mt-3 flex gap-2">
              <input
                type="password"
                minLength={6}
                required
                value={claimPasscode}
                onChange={(e) => setClaimPasscode(e.target.value)}
                placeholder={!authConfig.hasAdmin ? 'Buat sandi Admin baru...' : 'Masukkan sandi Admin...'}
                className="field-control flex-1 rounded-xl px-3.5 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                disabled={claimingAdmin}
                className="btn-cta px-4 rounded-xl text-xs font-extrabold whitespace-nowrap disabled:opacity-60"
              >
                {claimingAdmin ? '...' : 'Klaim Admin'}
              </button>
            </form>
          </div>
        )}
      </aside>

      {/* Right Column: Profile Name & Photo Editor */}
      <div className="desk:col-span-7">
        <div className="surface-card rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="fluid-h1 font-extrabold">Edit Nama &amp; Foto Profil</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Perubahan akan langsung tersimpan ke akun Anda dan dipakai di seluruh aplikasi.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            {/* Photo Upload + URL Editor */}
            <div className="surface-inset rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="w-14 h-14 rounded-2xl overflow-hidden flex items-center justify-center font-extrabold border"
                    style={{
                      background: 'var(--surface-strong)',
                      color: 'var(--accent)',
                      borderColor: 'var(--border-control)',
                    }}
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt="Pratinjau avatar"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{initials}</span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-extrabold">Foto Profil</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      PNG, JPEG, atau WEBP (otomatis dioptimalkan ke 256×256 px)
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-tactile px-3.5 py-2 rounded-xl text-xs font-extrabold"
                  >
                    Unggah Foto
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl('')}
                      className="btn-tactile px-3 py-2 rounded-xl text-xs font-bold"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Atau Tautan Foto HTTPS
                </label>
                <input
                  type="url"
                  value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder={avatarUrl.startsWith('data:') ? 'Foto unggahan lokal aktif (tersimpan aman)' : 'https://...'}
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nama Tampilan *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Golongan Darah
                </label>
                <select
                  value={bloodType}
                  onChange={(e) => setBloodType(e.target.value as BloodType)}
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-bold"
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
                  Kota / Kabupaten
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Kab. Landak"
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nomor WhatsApp / Telepon
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812-xxxx-xxxx"
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Diperbarui: {new Date(user.updatedAt).toLocaleString('id-ID')}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="btn-cta px-6 py-2.5 rounded-2xl text-sm font-extrabold disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan Profil'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
