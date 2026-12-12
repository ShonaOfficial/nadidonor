import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BLOOD_TYPES } from '../constants/nadidonor';
import type { AuthUser, BloodType, BookingTicket, Donor, TabId } from '../types/nadidonor';
import { downloadDonorsAsContactsCsv, downloadDonorsAsVcf } from '../utils/contactExport';
import { downloadDonorReminderICS } from '../utils/calendarIcs';
import { uploadMediaToServer } from '../utils/mediaUpload';
import { calculateEligibility, formatDateID, getNextEligibleDate } from '../utils/medical';

interface UserPanelViewProps {
  user: AuthUser | null;
  isAuthLoading?: boolean;
  donors: Donor[];
  bookings: BookingTicket[];
  onOpenAuthModal: (mode: 'login' | 'register') => void;
  onUserUpdated: (user: AuthUser) => void;
  onRefreshPlatformData: () => Promise<void>;
  onLoggedOut: () => void;
  onSwitchTab: (tab: TabId) => void;
  onSelectDonorCard: (donorId: string) => void;
  onOpenCertificate?: (donor: Donor) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

const PROVIDER_LABELS: Record<AuthUser['provider'], string> = {
  google: 'Akun Google',
  email: 'Email & Kata Sandi',
};

export const UserPanelView: React.FC<UserPanelViewProps> = ({
  user,
  isAuthLoading = false,
  donors,
  bookings,
  onOpenAuthModal,
  onUserUpdated,
  onRefreshPlatformData,
  onLoggedOut,
  onSwitchTab,
  onSelectDonorCard,
  onOpenCertificate,
  onShowToast,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || 'Kab. Landak');
  const [bloodType, setBloodType] = useState<BloodType>(user?.bloodType || 'O+');
  const [donorAvailable, setDonorAvailable] = useState<boolean>(user?.donorAvailable !== false);
  const [donorUnavailableReason, setDonorUnavailableReason] = useState(user?.donorUnavailableReason || '');
  const [hideOnLeaderboard, setHideOnLeaderboard] = useState<boolean>(Boolean(user?.hideOnLeaderboard));
  const [togglingAvailability, setTogglingAvailability] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);

  // Admin: Record donation for any user inside User Panel
  const todayStr = new Date().toISOString().split('T')[0];
  const [adminUsers, setAdminUsers] = useState<AuthUser[]>([]);
  const [targetUserId, setTargetUserId] = useState('');
  const [adminDonationDate, setAdminDonationDate] = useState(todayStr);
  const [adminDonationLocation, setAdminDonationLocation] = useState('UTD PMI');
  const [adminDonationNote, setAdminDonationNote] = useState('Dicatat Admin melalui Panel Pengguna');
  const [recordingForUser, setRecordingForUser] = useState(false);

  // Managed Donors (User's registered/phone-only donors: CSV Contact Backup & Bulk Delete)
  const [donorSearch, setDonorSearch] = useState('');
  const [donorBloodFilter, setDonorBloodFilter] = useState<BloodType | 'ALL'>('ALL');
  const [donorScope, setDonorScope] = useState<'mine' | 'all'>('mine');
  const [selectedDonorIds, setSelectedDonorIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAdminUsers = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    try {
      const resp = await fetch('/api/admin/overview', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { users?: AuthUser[] };
      if (Array.isArray(data.users)) {
        setAdminUsers(data.users);
        setTargetUserId((prev) =>
          prev && data.users!.some((u) => u.id === prev) ? prev : data.users![0]?.id || ''
        );
      }
    } catch {
      // silent
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setAvatarUrl(user.avatarUrl || '');
      setPhone(user.phone || '');
      setCity(user.city || 'Kab. Landak');
      setBloodType(user.bloodType || 'O+');
      setDonorAvailable(user.donorAvailable !== false);
      setDonorUnavailableReason(user.donorUnavailableReason || '');
      setHideOnLeaderboard(Boolean(user.hideOnLeaderboard));
      if (user.role === 'admin') {
        void loadAdminUsers();
      }
    }
  }, [user, loadAdminUsers]);

  const mySubmittedDonors = useMemo(() => {
    if (!user) return [];
    const base =
      user.role === 'admin' && donorScope === 'all'
        ? donors
        : donors.filter(
            (d) =>
              d.createdByUserId === user.id ||
              (d.ownerUserId === user.id && d.id !== user.linkedDonorId)
          );
    return base;
  }, [user, donors, donorScope]);

  const filteredManagedDonors = useMemo(() => {
    const q = donorSearch.trim().toLowerCase();
    return mySubmittedDonors.filter((d) => {
      if (donorBloodFilter !== 'ALL' && d.bloodType !== donorBloodFilter) return false;
      if (q) {
        const hay = `${d.name} ${d.phone} ${d.city} ${d.bloodType} ${d.id} ${d.createdByUserName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mySubmittedDonors, donorSearch, donorBloodFilter]);

  const isDonorDeletableByUser = useCallback(
    (d: Donor) => {
      if (!user) return false;
      if (user.role === 'admin') return donors.length > 1;
      const isPersonalCard =
        d.id === user.linkedDonorId || (Boolean(d.ownerUserId) && d.ownerUserId !== user.id);
      return Boolean(d.createdByUserId === user.id && !isPersonalCard);
    },
    [user, donors.length]
  );

  const deletableFilteredIds = useMemo(
    () => filteredManagedDonors.filter(isDonorDeletableByUser).map((d) => d.id),
    [filteredManagedDonors, isDonorDeletableByUser]
  );

  useEffect(() => {
    const validIds = new Set(mySubmittedDonors.map((d) => d.id));
    setSelectedDonorIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [mySubmittedDonors]);

  if (isAuthLoading) {
    return (
      <section
        className="space-y-4 sm:space-y-5"
        role="status"
        aria-busy="true"
        aria-label="Memuat panel akun pengguna"
      >
        <div className="surface-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl auth-skeleton shrink-0" />
            <div className="space-y-2.5">
              <div className="h-5 w-44 sm:w-56 rounded-lg auth-skeleton" />
              <div className="h-3.5 w-36 sm:w-48 rounded-md auth-skeleton" />
              <div className="flex items-center gap-2 pt-0.5">
                <div className="h-5 w-20 rounded-full auth-skeleton" />
                <div className="h-5 w-24 rounded-full auth-skeleton" />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-10 w-28 rounded-xl auth-skeleton" />
            <div className="h-10 w-24 rounded-xl auth-skeleton" />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          <div className="lg:col-span-7 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="h-5 w-48 rounded-lg auth-skeleton" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="h-11 rounded-xl auth-skeleton" />
              <div className="h-11 rounded-xl auth-skeleton" />
              <div className="h-11 rounded-xl auth-skeleton" />
              <div className="h-11 rounded-xl auth-skeleton" />
            </div>
            <div className="h-24 rounded-2xl auth-skeleton" />
            <div className="flex justify-end">
              <div className="h-11 w-44 rounded-xl auth-skeleton" />
            </div>
          </div>
          <div className="lg:col-span-5 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="h-5 w-40 rounded-lg auth-skeleton" />
            <div className="h-36 rounded-2xl auth-skeleton" />
            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-10 rounded-xl auth-skeleton" />
              <div className="h-10 rounded-xl auth-skeleton" />
            </div>
          </div>
        </div>
      </section>
    );
  }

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
          Masuk atau daftar untuk mengelola biodata, foto profil, dan Kartu Donor Digital Anda yang saling terhubung secara otomatis.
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

  const linkedDonor =
    donors.find((d) => d.id === user.linkedDonorId || d.ownerUserId === user.id) || null;
  const initials = (name || user.name || 'ND')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadMediaToServer({ file, purpose: 'avatar', maxDim: 320 });
      setAvatarUrl(uploaded.url);
      onShowToast(
        'Foto Terunggah',
        'Foto berhasil diunggah. Klik Simpan Perubahan Profil untuk memperbarui akun & Kartu Digital.'
      );
    } catch (err) {
      onShowToast('Gagal Mengunggah Foto', err instanceof Error ? err.message : 'Coba gambar lain.', true);
    } finally {
      setUploadingPhoto(false);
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
          donorAvailable,
          donorUnavailableReason: donorAvailable ? '' : donorUnavailableReason.trim(),
          hideOnLeaderboard,
        }),
      });
      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        onShowToast('Gagal Memperbarui', data.error || 'Terjadi kesalahan saat menyimpan profil.', true);
        return;
      }
      onUserUpdated(data.user);
      await onRefreshPlatformData();
      onShowToast(
        'Profil & Kartu Diperbarui',
        'Perubahan biodata, status pendonor, dan foto profil telah tersinkron dengan Kartu Donor Digital Anda.'
      );
    } catch {
      onShowToast('Koneksi Bermasalah', 'Tidak dapat terhubung ke server.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleDonorAvailability = async (nextAvailable: boolean) => {
    setTogglingAvailability(true);
    try {
      const resp = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          donorAvailable: nextAvailable,
          donorUnavailableReason: nextAvailable ? '' : donorUnavailableReason.trim(),
        }),
      });
      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        onShowToast('Gagal Mengubah Status', data.error || 'Terjadi kesalahan saat memperbarui status donor.', true);
        return;
      }
      setDonorAvailable(data.user.donorAvailable !== false);
      setDonorUnavailableReason(data.user.donorUnavailableReason || '');
      onUserUpdated(data.user);
      await onRefreshPlatformData();
      onShowToast(
        nextAvailable ? 'Status Pendonor Diaktifkan' : 'Status Pendonor Dinonaktifkan',
        nextAvailable
          ? 'Anda kembali ditandai siap untuk mendonor darah.'
          : 'Akun dan kartu Anda kini ditandai Tidak Bisa Donor.'
      );
    } catch {
      onShowToast('Koneksi Bermasalah', 'Tidak dapat terhubung ke server.', true);
    } finally {
      setTogglingAvailability(false);
    }
  };

  const handleAdminRecordDonationForUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUserId) {
      onShowToast('Pilih Pengguna', 'Pilih akun pengguna terlebih dahulu.', true);
      return;
    }
    if (!adminDonationDate) {
      onShowToast('Tanggal Wajib Diisi', 'Pilih atau ketik tanggal donor.', true);
      return;
    }
    setRecordingForUser(true);
    try {
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(targetUserId)}/record-donation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          donationDate: adminDonationDate,
          location: adminDonationLocation.trim() || 'UTD PMI',
          note: adminDonationNote.trim() || 'Dicatat Admin melalui Panel Pengguna',
        }),
      });
      const data = (await resp.json()) as { donor?: Donor; user?: AuthUser; error?: string };
      if (!resp.ok || !data.donor) {
        onShowToast('Gagal Mencatat Donor', data.error || 'Operasi ditolak.', true);
        return;
      }
      if (data.user && data.user.id === user.id) {
        onUserUpdated(data.user);
      }
      await onRefreshPlatformData();
      await loadAdminUsers();
      onShowToast(
        'Donor Pengguna Dicatat',
        `Donor pada ${formatDateID(adminDonationDate)} berhasil ditambahkan ke kartu ${data.donor.name} (${data.donor.id}).`
      );
    } catch {
      onShowToast('Koneksi Bermasalah', 'Gagal menghubungi server untuk mencatat donor.', true);
    } finally {
      setRecordingForUser(false);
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

  const selectedTargetUser = adminUsers.find((u) => u.id === targetUserId) || null;
  const selectedSet = new Set(selectedDonorIds);
  const selectedDeletableIds = selectedDonorIds.filter((id) => {
    const found = mySubmittedDonors.find((d) => d.id === id);
    return found ? isDonorDeletableByUser(found) : false;
  });
  const exportTargetDonors =
    selectedDonorIds.length > 0
      ? filteredManagedDonors.filter((d) => selectedSet.has(d.id))
      : filteredManagedDonors;
  const allFilteredDeletableSelected =
    deletableFilteredIds.length > 0 && deletableFilteredIds.every((id) => selectedSet.has(id));

  const toggleSelectDonor = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedDonorIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllDeletable = () => {
    setConfirmBulkDelete(false);
    if (allFilteredDeletableSelected) {
      const drop = new Set(deletableFilteredIds);
      setSelectedDonorIds((prev) => prev.filter((id) => !drop.has(id)));
    } else {
      setSelectedDonorIds((prev) => Array.from(new Set([...prev, ...deletableFilteredIds])));
    }
  };

  const handleBackupCsvContacts = () => {
    if (exportTargetDonors.length === 0) {
      onShowToast('Belum Ada Data', 'Tidak ada pendonor yang dipilih atau cocok untuk dibackup.', true);
      return;
    }
    downloadDonorsAsContactsCsv(exportTargetDonors, 'nadidonor-pendonor');
    onShowToast(
      'Backup CSV Kontak Diunduh',
      `${exportTargetDonors.length} kontak diekspor dalam format CSV Google Contacts (siap diimpor ke kontak HP atau diimpor ulang ke NadiDonor).`
    );
  };

  const handleBackupVcfContacts = () => {
    if (exportTargetDonors.length === 0) {
      onShowToast('Belum Ada Data', 'Tidak ada pendonor yang dipilih atau cocok untuk diekspor.', true);
      return;
    }
    downloadDonorsAsVcf(exportTargetDonors, 'nadidonor-pendonor');
    onShowToast(
      'File VCF Kontak Diunduh',
      `${exportTargetDonors.length} kontak diekspor dalam format .vcf untuk impor langsung di Android/iPhone.`
    );
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedDeletableIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const resp = await fetch('/api/donors/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ids: selectedDeletableIds }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        deletedCount?: number;
        skippedCount?: number;
        error?: string;
      };
      if (!resp.ok || !data.deletedCount) {
        onShowToast('Gagal Menghapus Massal', data.error || 'Terjadi kesalahan saat menghapus pendonor.', true);
        return;
      }
      setSelectedDonorIds([]);
      setConfirmBulkDelete(false);
      await onRefreshPlatformData();
      onShowToast(
        'Pendonor Dihapus Massal',
        `${data.deletedCount} data pendonor berhasil dihapus${
          data.skippedCount ? ` (${data.skippedCount} dilewati)` : ''
        }.`
      );
    } catch {
      onShowToast('Koneksi Bermasalah', 'Gagal menghubungi server untuk penghapusan massal.', true);
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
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
                {user.googleLinked && (
                  <span className="surface-inset px-2 py-0.5 rounded-full text-[10px] font-bold">
                    Google Tertaut
                  </span>
                )}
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

          {/* Quick Donor Availability Toggle */}
          <div className="surface-inset rounded-2xl p-3.5 mt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                  Status Ketersediaan Donor
                </p>
                <p className="text-xs font-extrabold mt-0.5">
                  {donorAvailable ? 'Aktif / Bisa Mendonor' : 'Dinonaktifkan (Tidak Bisa Donor)'}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                  donorAvailable ? 'pill-ok' : 'pill-crit'
                }`}
              >
                {donorAvailable ? 'Bisa Donor' : 'Nonaktif'}
              </span>
            </div>
            {!donorAvailable && donorUnavailableReason && (
              <p className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Catatan: {donorUnavailableReason}
              </p>
            )}
            <button
              type="button"
              disabled={togglingAvailability}
              onClick={() => void handleQuickToggleDonorAvailability(!donorAvailable)}
              className="btn-tactile w-full rounded-xl py-2 px-3 text-xs font-extrabold disabled:opacity-60"
            >
              {togglingAvailability
                ? 'Memperbarui Status...'
                : donorAvailable
                  ? 'Nonaktifkan (Saya Tidak Bisa Donor)'
                  : 'Aktifkan Kembali Status Pendonor'}
            </button>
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

        {/* Pengingat Kelayakan Donor & Sertifikat Apresiasi */}
        {linkedDonor && (() => {
          const linkedElig = calculateEligibility(linkedDonor.lastDonorDate, linkedDonor.donorAvailable);
          const nextEligible = getNextEligibleDate(linkedDonor.lastDonorDate) || new Date();
          const donationCount = linkedDonor.donationCount || 0;
          return (
            <div className="surface-card rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                  Pengingat Kelayakan Donor
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    linkedElig.unavailable ? 'pill-crit' : linkedElig.eligible ? 'pill-ok' : 'pill-warn'
                  }`}
                >
                  {linkedElig.label}
                </span>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 text-xs space-y-1.5">
                <p className="font-extrabold">
                  {linkedElig.unavailable
                    ? 'Status pendonor sedang dinonaktifkan.'
                    : linkedElig.eligible
                      ? 'Sudah Layak Donor Lagi!'
                      : `Jadwal donor berikutnya: ${linkedElig.nextStr}`}
                </p>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {linkedElig.unavailable
                    ? 'Aktifkan kembali status pendonor Anda kapan saja saat sudah siap.'
                    : linkedElig.eligible
                      ? 'Interval 60 hari telah terpenuhi. Anda bisa booking UTD PMI atau mengikuti Aksi Donor Komunitas.'
                      : `Donor terakhir tercatat ${formatDateID(linkedDonor.lastDonorDate)}. Simpan pengingat ke Kalender HP agar tidak terlewat.`}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {!linkedElig.unavailable && (
                  <button
                    type="button"
                    onClick={() => {
                      downloadDonorReminderICS(linkedDonor, nextEligible);
                      onShowToast(
                        'Kalender Pengingat Diunduh',
                        'File .ics berhasil diunduh untuk ditambahkan ke Kalender smartphone.'
                      );
                    }}
                    className="btn-tactile flex-1 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap"
                  >
                    Kalender (.ics)
                  </button>
                )}
                {onOpenCertificate && donationCount >= 1 && (
                  <button
                    type="button"
                    onClick={() => onOpenCertificate(linkedDonor)}
                    className="btn-cta flex-1 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap"
                  >
                    Sertifikat Apresiasi
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </aside>

      {/* Right Column: Unified Profile & Digital Card Editor + Admin Donation Recorder */}
      <div className="desk:col-span-7 space-y-5">
        <div className="surface-card rounded-3xl p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="fluid-h1 font-extrabold">Edit Profil &amp; Kartu Digital Terpadu</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Perubahan nama, golongan darah, domisili, WhatsApp, dan foto profil otomatis memperbarui Kartu Donor Digital Anda.
            </p>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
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
                    <p className="text-xs font-extrabold">Foto Profil &amp; Kartu Digital</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      PNG, JPEG, atau WEBP · tampil otomatis di Kartu Pendonor Digital
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-tactile px-3.5 py-2 rounded-xl text-xs font-extrabold disabled:opacity-60"
                  >
                    {uploadingPhoto ? 'Mengunggah...' : 'Unggah Foto'}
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
                  URL Foto (Otomatis terisi saat unggah, atau isi tautan HTTPS)
                </label>
                <input
                  type="text"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="/api/media/MED-... atau https://..."
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nama Lengkap (Tampil di Profil &amp; Kartu) *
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
                  Kota / Kabupaten Domisili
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

              <div className="sm:col-span-2 surface-inset rounded-2xl p-3.5 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!donorAvailable}
                    onChange={(e) => setDonorAvailable(!e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="text-xs font-extrabold block">
                      Nonaktifkan status pendonor (saya saat ini tidak bisa mendonor)
                    </span>
                    <span className="text-[11px] block mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      Jika dicentang, status di direktori, pencarian pendonor cocok, dan Kartu Digital akan ditandai &ldquo;Tidak Bisa Donor&rdquo;.
                    </span>
                  </span>
                </label>
                {!donorAvailable && (
                  <div>
                    <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                      Alasan / Catatan Singkat (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={donorUnavailableReason}
                      onChange={(e) => setDonorUnavailableReason(e.target.value)}
                      placeholder="Mis. sedang pemulihan, konsumsi obat, atau tidak memenuhi syarat sementara"
                      className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
                    />
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 surface-inset rounded-2xl p-3.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideOnLeaderboard}
                    onChange={(e) => setHideOnLeaderboard(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="text-xs font-extrabold block">
                      Sembunyikan nama saya di Papan Apresiasi (tampil anonim)
                    </span>
                    <span className="text-[11px] block mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      Jumlah donasi Anda tetap dihitung, namun nama Anda akan disamarkan sebagai &ldquo;Pendonor Anonim&rdquo; pada Papan Apresiasi Komunitas.
                    </span>
                  </span>
                </label>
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

        {/* Admin Tool inside User Panel: Record Donation for Any User */}
        {user.role === 'admin' && (
          <div className="surface-card rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <span className="pill-crit px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
                  Khusus Admin
                </span>
                <h2 className="fluid-h2 font-extrabold mt-1">Catat Donor Pengguna di Panel Ini</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Pilih akun pengguna dan tanggal donor (manual) untuk langsung mencatat riwayat donasi ke kartu digital pengguna tersebut.
                </p>
              </div>
            </div>

            <form onSubmit={handleAdminRecordDonationForUser} className="space-y-3">
              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Akun Pengguna *
                </label>
                <select
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  required
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold"
                >
                  {adminUsers.length === 0 ? (
                    <option value="">Memuat daftar akun...</option>
                  ) : (
                    adminUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email}) {u.linkedDonorId ? `· Kartu ${u.linkedDonorId}` : '· Buat kartu otomatis'}
                      </option>
                    ))
                  )}
                </select>
                {selectedTargetUser && !selectedTargetUser.linkedDonorId && (
                  <p className="text-[11px] font-semibold mt-1" style={{ color: 'var(--text-muted)' }}>
                    Akun ini belum memiliki kartu donor; sistem akan menerbitkan kartu otomatis saat donor dicatat.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Tanggal Donor *
                  </label>
                  <input
                    type="date"
                    max={todayStr}
                    required
                    value={adminDonationDate}
                    onChange={(e) => setAdminDonationDate(e.target.value)}
                    className="field-control w-full rounded-xl px-3 py-2 text-xs sm:text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Lokasi UTD / RS
                  </label>
                  <input
                    type="text"
                    required
                    value={adminDonationLocation}
                    onChange={(e) => setAdminDonationLocation(e.target.value)}
                    placeholder="UTD PMI"
                    className="field-control w-full rounded-xl px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Catatan
                  </label>
                  <input
                    type="text"
                    value={adminDonationNote}
                    onChange={(e) => setAdminDonationNote(e.target.value)}
                    placeholder="Donor sukarela"
                    className="field-control w-full rounded-xl px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={recordingForUser || adminUsers.length === 0}
                  className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                >
                  {recordingForUser ? 'Mencatat...' : 'Catat Riwayat Donor Pengguna'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
      </div>

      {/* Managed Registered Donors: Smartphone Contact CSV Backup & Bulk Delete */}
      <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-control)' }}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="fluid-h2 font-extrabold">
                Pendonor yang Anda Daftarkan ({mySubmittedDonors.length})
              </h2>
              <span className="pill-ok px-2.5 py-0.5 rounded-full text-[10px] font-extrabold">
                Backup CSV Kontak HP &amp; Hapus Massal
              </span>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              Kelola pendonor yang Anda input (termasuk input via nomor HP). Anda bisa membackup daftar menjadi{' '}
              <strong>CSV format Google Contacts</strong> untuk langsung diimpor ke kontak smartphone, atau menghapusnya secara massal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user.role === 'admin' && (
              <div className="surface-inset p-1 rounded-xl flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDonorScope('mine')}
                  className="px-3 py-1 rounded-lg text-[11px] font-extrabold transition"
                  style={
                    donorScope === 'mine'
                      ? { background: 'var(--accent)', color: '#ffffff' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  Inputan Saya
                </button>
                <button
                  type="button"
                  onClick={() => setDonorScope('all')}
                  className="px-3 py-1 rounded-lg text-[11px] font-extrabold transition"
                  style={
                    donorScope === 'all'
                      ? { background: 'var(--accent)', color: '#ffffff' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  Semua Direktori
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => onSwitchTab('daftar')}
              className="btn-tactile px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap"
            >
              + Tambah / Impor Pendonor
            </button>
          </div>
        </div>

        {mySubmittedDonors.length === 0 ? (
          <div className="surface-inset rounded-2xl p-6 text-center space-y-2">
            <p className="text-sm font-extrabold">Belum ada pendonor yang Anda daftarkan dari akun ini.</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Pendonor yang Anda tambahkan lewat form Tambah Pendonor maupun Impor Teks/CSV akan otomatis muncul di sini lengkap dengan penanda akun penginput.
            </p>
            <button
              type="button"
              onClick={() => onSwitchTab('daftar')}
              className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold mt-1"
            >
              Tambah Pendonor Sekarang
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Filter & Action Toolbar */}
            <div className="flex flex-col desk:flex-row gap-2.5 items-stretch desk:items-center justify-between">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <input
                  type="text"
                  value={donorSearch}
                  onChange={(e) => setDonorSearch(e.target.value)}
                  placeholder="Cari nama, nomor HP, kota, atau ID pendonor..."
                  className="field-control flex-1 min-w-[200px] rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
                <select
                  value={donorBloodFilter}
                  onChange={(e) => setDonorBloodFilter(e.target.value as BloodType | 'ALL')}
                  className="field-control rounded-xl px-3 py-2 text-xs font-bold"
                >
                  <option value="ALL">Semua Gol.</option>
                  {BLOOD_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
                {deletableFilteredIds.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllDeletable}
                    className="btn-tactile px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap"
                  >
                    {allFilteredDeletableSelected
                      ? `Batal Pilih (${deletableFilteredIds.length})`
                      : `Pilih Semua (${deletableFilteredIds.length})`}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportTargetDonors.length === 0}
                  onClick={handleBackupCsvContacts}
                  className="btn-cta px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap disabled:opacity-50"
                >
                  Backup CSV Kontak ({exportTargetDonors.length})
                </button>
                <button
                  type="button"
                  disabled={exportTargetDonors.length === 0}
                  onClick={handleBackupVcfContacts}
                  className="btn-tactile px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap disabled:opacity-50"
                >
                  Ekspor VCF (.vcf)
                </button>
                <button
                  type="button"
                  disabled={selectedDeletableIds.length === 0 || bulkDeleting}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition disabled:opacity-45 pill-crit"
                >
                  Hapus Massal ({selectedDeletableIds.length})
                </button>
              </div>
            </div>

            {/* Inline Bulk Delete Confirmation Bar */}
            {confirmBulkDelete && selectedDeletableIds.length > 0 && (
              <div
                className="surface-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border"
                style={{ borderColor: 'var(--accent)' }}
              >
                <div className="text-xs">
                  <p className="font-extrabold" style={{ color: 'var(--accent)' }}>
                    Konfirmasi Hapus Massal ({selectedDeletableIds.length} Pendonor)
                  </p>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    Data pendonor yang dicentang akan dihapus permanen dari direktori. Disarankan unduh Backup CSV terlebih dahulu.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmBulkDelete(false)}
                    className="btn-tactile px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => void handleConfirmBulkDelete()}
                    className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold disabled:opacity-60"
                  >
                    {bulkDeleting ? 'Menghapus...' : `Ya, Hapus ${selectedDeletableIds.length} Data`}
                  </button>
                </div>
              </div>
            )}

            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Tips impor ke HP: File <strong>CSV</strong> memakai format standar <strong>Google Contacts</strong> (kolom{' '}
              <code>Name</code>, <code>Phone 1 - Value</code>, <code>Organization Name</code>, <code>Address 1 - City</code>) — buka{' '}
              <strong>contacts.google.com → Impor</strong> untuk otomatis masuk ke kontak Android/iPhone. Gunakan{' '}
              <strong>Ekspor VCF</strong> jika ingin langsung membuka/impor dari aplikasi Kontak di ponsel.
            </p>

            {filteredManagedDonors.length === 0 ? (
              <div className="surface-inset rounded-2xl p-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Tidak ada pendonor yang cocok dengan kata kunci atau filter golongan darah tersebut.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl surface-inset p-2 sm:p-3">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-control)', color: 'var(--text-muted)' }}>
                      <th className="py-2 px-2 w-9">
                        <input
                          type="checkbox"
                          aria-label="Pilih semua pendonor yang bisa dihapus"
                          checked={allFilteredDeletableSelected}
                          disabled={deletableFilteredIds.length === 0}
                          onChange={toggleSelectAllDeletable}
                          className="w-4 h-4 accent-rose-600 rounded cursor-pointer"
                        />
                      </th>
                      <th className="py-2 px-2">Pendonor &amp; Tanda Input</th>
                      <th className="py-2 px-2">No. HP / WA</th>
                      <th className="py-2 px-2">Gol.</th>
                      <th className="py-2 px-2">Domisili</th>
                      <th className="py-2 px-2 text-right">Kartu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredManagedDonors.map((d) => {
                      const canDelete = isDonorDeletableByUser(d);
                      const checked = selectedSet.has(d.id);
                      const isPersonalCard = d.id === user.linkedDonorId || d.ownerUserId === user.id;
                      const isPhoneOnly = Boolean(d.phoneOnlyRegistration || !d.ownerUserId);

                      return (
                        <tr
                          key={d.id}
                          className="border-b last:border-b-0 transition"
                          style={{ borderColor: 'var(--border-control)' }}
                        >
                          <td className="py-2.5 px-2 align-middle">
                            {canDelete ? (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSelectDonor(d.id)}
                                aria-label={`Pilih ${d.name}`}
                                className="w-4 h-4 accent-rose-600 rounded cursor-pointer"
                              />
                            ) : (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded surface-card"
                                title="Kartu Pribadi tidak dihapus lewat hapus massal"
                              >
                                Pribadi
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 min-w-[180px]">
                            <div className="font-extrabold text-xs sm:text-sm">{d.name}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              <span className="tabular-nums font-bold">{d.id}</span>
                              {isPersonalCard && (
                                <span className="pill-ok px-1.5 py-0.5 rounded font-extrabold">Kartu Pribadi</span>
                              )}
                              {isPhoneOnly && (
                                <span className="pill-warn px-1.5 py-0.5 rounded font-extrabold">
                                  Input No. HP{d.createdByUserName ? ` · ${d.createdByUserName}` : ''}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-bold tabular-nums whitespace-nowrap">{d.phone || '-'}</td>
                          <td className="py-2.5 px-2">
                            <span
                              className="inline-block px-2 py-0.5 rounded-md text-[11px] font-extrabold text-white tabular-nums"
                              style={{ background: 'var(--accent)' }}
                            >
                              {d.bloodType}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 font-semibold">{d.city || '-'}</td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSelectDonorCard(d.id)}
                              className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold"
                            >
                              Kartu ↗
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
