import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CHAT_SETTINGS,
  DEFAULT_DONATION_SETTINGS,
  DEFAULT_REQUESTS,
  DEFAULT_SITE_SETTINGS,
} from '../constants/nadidonor';
import type {
  AuditLogEntry,
  AuthConfig,
  AuthUser,
  BloodRequest,
  BloodStockItem,
  BloodType,
  ChatSettings,
  DonationAccount,
  DonationAccountType,
  DonationComment,
  DonationSettings,
  DonorEvent,
  DonorEventStatus,
  MediaAssetSummary,
  SiteSettings,
  TabId,
  UrgencyLevel,
} from '../types/nadidonor';
import { formatRupiah, sanitizeDigitsOnly } from '../utils/donation';
import { uploadMediaToServer } from '../utils/mediaUpload';
import { renderChatTemplate, resolveChatFooterUrl } from '../utils/whatsappChat';
import {
  CHAT_AUTO_DELETE_OPTIONS,
  parseChatAutoDeleteHours,
} from '../utils/chatRetention';
import {
  ADSENSE_PLACEMENT_LIST,
  buildAdsenseMetaTagHtml,
  buildDefaultAdsTxtLine,
  buildDemoAdsenseSnippet,
  extractAdsensePublisherId,
  parseAdsenseSlotSnippet,
  resolveAdsensePlacements,
  resolveAdsenseSlots,
  syncAdsTxtWithPublisherId,
} from '../utils/adsense';

export type AdminSubTab = 'users' | 'moderation' | 'events' | 'donations' | 'chat' | 'seo' | 'integrations';

interface AdminPanelViewProps {
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  authConfig: AuthConfig;
  requests: BloodRequest[];
  events: DonorEvent[];
  stockData: BloodStockItem[];
  siteSettings: SiteSettings;
  onSiteSettingsUpdated: (settings: SiteSettings) => void;
  donationSettings: DonationSettings;
  onDonationSettingsUpdated: (settings: DonationSettings) => void;
  chatSettings: ChatSettings;
  onChatSettingsUpdated: (settings: ChatSettings) => void;
  onChatCleared?: () => void;
  initialSubTab?: AdminSubTab;
  onSwitchTab: (tab: TabId) => void;
  onCopyText: (text: string, title: string) => void;
  onRefreshPlatformData: () => Promise<void>;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  isAuthLoading = false,
  authConfig,
  requests,
  events,
  stockData,
  siteSettings,
  onSiteSettingsUpdated,
  donationSettings,
  onDonationSettingsUpdated,
  chatSettings,
  onChatSettingsUpdated,
  onChatCleared,
  initialSubTab,
  onSwitchTab,
  onCopyText,
  onRefreshPlatformData,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>(initialSubTab || 'users');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetSummary[]>([]);
  const [d1Active, setD1Active] = useState(authConfig.d1Configured);
  const [donorsCount, setDonorsCount] = useState(0);
  const [bookingsCount, setBookingsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  const [confirmClearDemoRequests, setConfirmClearDemoRequests] = useState(false);
  const [confirmClearAllRequests, setConfirmClearAllRequests] = useState(false);
  const [clearingRequests, setClearingRequests] = useState(false);

  const demoRequestIds = useMemo(() => new Set(DEFAULT_REQUESTS.map((r) => r.id)), []);
  const demoRequestsCount = useMemo(
    () => requests.filter((r) => demoRequestIds.has(r.id)).length,
    [requests, demoRequestIds]
  );

  // SEO, Search Engine Verification & AdSense Editor State
  const [siteForm, setSiteForm] = useState<SiteSettings>(siteSettings);
  const [savingSeo, setSavingSeo] = useState(false);
  const [togglingStockMonitor, setTogglingStockMonitor] = useState(false);

  // Donation & Comment Settings + Moderation State
  const [donationForm, setDonationForm] = useState<DonationSettings>(donationSettings);
  const [savingDonation, setSavingDonation] = useState(false);
  const [uploadingQris, setUploadingQris] = useState(false);
  const qrisFileInputRef = useRef<HTMLInputElement | null>(null);
  const [newAccType, setNewAccType] = useState<DonationAccountType>('bank');
  const [newAccProvider, setNewAccProvider] = useState('');
  const [newAccNumber, setNewAccNumber] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccNote, setNewAccNote] = useState('');
  const [editingAccId, setEditingAccId] = useState<string | null>(null);

  const [donationComments, setDonationComments] = useState<DonationComment[]>([]);
  const [donationTotalAmount, setDonationTotalAmount] = useState(0);
  const [loadingDonationComments, setLoadingDonationComments] = useState(false);
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  // Community Donor Events & QR Check-in State
  const defaultEventDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  }, []);
  const [evTitle, setEvTitle] = useState('');
  const [evOrganizer, setEvOrganizer] = useState('UTD PMI & Komunitas NadiDonor');
  const [evDate, setEvDate] = useState(defaultEventDate);
  const [evStartTime, setEvStartTime] = useState('08:30');
  const [evEndTime, setEvEndTime] = useState('13:00');
  const [evLocationName, setEvLocationName] = useState('');
  const [evAddress, setEvAddress] = useState('');
  const [evCity, setEvCity] = useState('Kab. Landak');
  const [evQuota, setEvQuota] = useState(80);
  const [evContactPhone, setEvContactPhone] = useState('');
  const [evDescription, setEvDescription] = useState('');
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [checkInCodes, setCheckInCodes] = useState<Record<string, string>>({});
  const [checkInRecordDonation, setCheckInRecordDonation] = useState<Record<string, boolean>>({});
  const [checkingInEventId, setCheckingInEventId] = useState<string | null>(null);
  const [expandedEventIds, setExpandedEventIds] = useState<Record<string, boolean>>({});

  // Chat & WhatsApp Message Template Settings State
  const [chatForm, setChatForm] = useState<ChatSettings>(chatSettings);
  const [savingChat, setSavingChat] = useState(false);
  const [confirmClearAllChats, setConfirmClearAllChats] = useState(false);
  const [clearingAllChats, setClearingAllChats] = useState(false);
  const [pruningExpiredChats, setPruningExpiredChats] = useState(false);

  const chatPhotosCount = useMemo(
    () => mediaAssets.filter((m) => m.purpose === 'chat_photo').length,
    [mediaAssets]
  );

  const resolvedAdPlacements = useMemo(
    () => resolveAdsensePlacements(siteForm.adsensePlacements),
    [siteForm.adsensePlacements]
  );

  const resolvedAdSlots = useMemo(
    () => resolveAdsenseSlots(siteForm.adsenseSlots),
    [siteForm.adsenseSlots]
  );

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    setSiteForm(siteSettings);
  }, [siteSettings]);

  useEffect(() => {
    setDonationForm(donationSettings);
  }, [donationSettings]);

  useEffect(() => {
    setChatForm(chatSettings);
  }, [chatSettings]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/overview', { credentials: 'include' });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        onShowToast('Gagal Memuat Admin Panel', err.error || 'Akses ditolak.', true);
        return;
      }
      const data = (await resp.json()) as {
        users: AuthUser[];
        auditLogs: AuditLogEntry[];
        mediaAssets?: MediaAssetSummary[];
        d1Configured?: boolean;
        donorsCount: number;
        bookingsCount: number;
      };
      setUsers(data.users || []);
      setAuditLogs(data.auditLogs || []);
      setMediaAssets(data.mediaAssets || []);
      setD1Active(Boolean(data.d1Configured));
      setDonorsCount(data.donorsCount || 0);
      setBookingsCount(data.bookingsCount || 0);
    } catch {
      onShowToast('Koneksi Bermasalah', 'Tidak dapat mengambil data Admin.', true);
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  const loadDonationComments = useCallback(async () => {
    if (currentUser?.role !== 'admin') return;
    setLoadingDonationComments(true);
    try {
      const resp = await fetch('/api/admin/donations/comments', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        comments?: DonationComment[];
        totalAmount?: number;
      };
      setDonationComments(Array.isArray(data.comments) ? data.comments : []);
      setDonationTotalAmount(Number(data.totalAmount || 0));
    } catch {
      // ignore
    } finally {
      setLoadingDonationComments(false);
    }
  }, [currentUser?.role]);

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      void loadOverview();
    }
  }, [currentUser?.role, loadOverview]);

  useEffect(() => {
    if (currentUser?.role === 'admin' && subTab === 'donations') {
      void loadDonationComments();
    }
  }, [currentUser?.role, subTab, loadDonationComments]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.provider.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  if (isAuthLoading) {
    return (
      <section
        className="space-y-4 sm:space-y-5"
        role="status"
        aria-busy="true"
        aria-label="Memeriksa akses administrator"
      >
        <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2">
              <div className="h-4 w-32 rounded-full auth-skeleton" />
              <div className="h-6 w-56 sm:w-72 rounded-lg auth-skeleton" />
            </div>
            <div className="h-9 w-28 rounded-xl auth-skeleton" />
          </div>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="h-9 w-24 rounded-xl auth-skeleton" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="surface-card rounded-2xl p-4 space-y-2.5">
              <div className="h-3 w-20 rounded-md auth-skeleton" />
              <div className="h-7 w-16 rounded-lg auth-skeleton" />
            </div>
          ))}
        </div>
        <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-3">
          <div className="h-5 w-44 rounded-lg auth-skeleton" />
          <div className="h-14 rounded-2xl auth-skeleton" />
          <div className="h-14 rounded-2xl auth-skeleton" />
          <div className="h-14 rounded-2xl auth-skeleton" />
        </div>
      </section>
    );
  }

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <section className="surface-card rounded-3xl p-6 sm:p-10 text-center max-w-xl mx-auto">
        <span className="pill-crit px-3 py-1 rounded-full text-xs font-extrabold uppercase">
          Akses Terbatas · RBAC
        </span>
        <h1 className="fluid-h1 font-extrabold mt-3">Khusus Administrator NadiDonor</h1>
        <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
          Anda harus masuk menggunakan akun Administrator untuk mengelola pengguna, pengaturan SEO &amp; AdSense, media, serta moderasi stok &amp; permintaan darah.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
          <button
            type="button"
            onClick={() => onSwitchTab('akun')}
            className="btn-cta px-5 py-2.5 rounded-2xl text-xs font-extrabold"
          >
            Buka Panel Akun
          </button>
          <button
            type="button"
            onClick={() => onSwitchTab('bursa')}
            className="btn-tactile px-5 py-2.5 rounded-2xl text-xs font-extrabold"
          >
            Kembali ke Bursa Darah
          </button>
        </div>
      </section>
    );
  }

  const handleUpdateUser = async (
    userId: string,
    patch: { role?: 'user' | 'admin'; status?: 'active' | 'suspended' }
  ) => {
    try {
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      const data = (await resp.json()) as { user?: AuthUser; error?: string };
      if (!resp.ok || !data.user) {
        onShowToast('Gagal Mengubah Akses', data.error || 'Operasi ditolak.', true);
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === userId ? data.user! : u)));
      onShowToast('Akses Diperbarui', `Akun ${data.user.name} berhasil diperbarui.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal memperbarui pengguna.', true);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    try {
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok) {
        onShowToast('Gagal Menghapus', data.error || 'Tidak dapat menghapus pengguna.', true);
        return;
      }
      setConfirmDeleteUserId(null);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      onShowToast('Pengguna Dihapus', 'Akun telah dihapus dari sistem.');
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus pengguna.', true);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    try {
      const resp = await fetch(`/api/media/${encodeURIComponent(mediaId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) {
        onShowToast('Gagal Menghapus Media', 'Tidak dapat menghapus aset media.', true);
        return;
      }
      setMediaAssets((prev) => prev.filter((m) => m.id !== mediaId));
      onShowToast('Media Dihapus', `Berkas ${mediaId} dihapus dari penyimpanan.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus media.', true);
    }
  };

  const handleAdjustStock = async (bloodType: BloodType, delta: number) => {
    try {
      const resp = await fetch('/api/admin/stock', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ bloodType, delta }),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        onShowToast('Gagal Update Stok', err.error || 'Operasi ditolak.', true);
        return;
      }
      await onRefreshPlatformData();
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal mengubah stok darah.', true);
    }
  };

  const handleModerateRequest = async (
    reqId: string,
    patch: { urgency?: UrgencyLevel; bagsFulfilled?: number }
  ) => {
    try {
      const resp = await fetch(`/api/admin/requests/${encodeURIComponent(reqId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        onShowToast('Gagal Moderasi', err.error || 'Tidak dapat mengubah permintaan.', true);
        return;
      }
      await onRefreshPlatformData();
      onShowToast('Permintaan Dimoderasi', `Status permintaan ${reqId} berhasil diperbarui.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal memoderasi permintaan.', true);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    try {
      const resp = await fetch(`/api/requests/${encodeURIComponent(reqId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) {
        onShowToast('Gagal Menghapus', 'Tidak dapat menghapus permintaan darah.', true);
        return;
      }
      await onRefreshPlatformData();
      onShowToast('Permintaan Dihapus', `${reqId} telah dihapus oleh Admin.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus permintaan.', true);
    }
  };

  const handleClearRequests = async (mode: 'demo_only' | 'all') => {
    setClearingRequests(true);
    try {
      const resp = await fetch('/api/admin/clear-demo-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        removedCount?: number;
        error?: string;
      };
      if (!resp.ok) {
        onShowToast('Gagal Menghapus', data.error || 'Tidak dapat menghapus permintaan darah.', true);
        return;
      }
      setConfirmClearDemoRequests(false);
      setConfirmClearAllRequests(false);
      await onRefreshPlatformData();
      onShowToast(
        mode === 'all' ? 'Semua Permintaan Dihapus' : 'Permintaan Demo Dihapus',
        mode === 'all'
          ? `${data.removedCount ?? 0} permintaan darah telah dibersihkan dari Bursa.`
          : `${data.removedCount ?? 0} permintaan demo telah dihapus. Permintaan asli pengguna tetap aman.`
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus permintaan darah.', true);
    } finally {
      setClearingRequests(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      const resp = await fetch('/api/admin/reset-demo', {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) {
        onShowToast('Gagal Reset', 'Operasi reset gagal.', true);
        return;
      }
      setConfirmResetDemo(false);
      await onRefreshPlatformData();
      onShowToast('Data Direset', 'Bursa Darah dan UTD dikembalikan ke kondisi awal.');
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal mereset data demo.', true);
    }
  };

  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSeo(true);
    try {
      const resp = await fetch('/api/admin/site-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(siteForm),
      });
      const data = (await resp.json()) as { siteSettings?: SiteSettings; error?: string };
      if (!resp.ok || !data.siteSettings) {
        onShowToast('Gagal Menyimpan SEO', data.error || 'Periksa kembali format ID/URL yang diisi.', true);
        return;
      }
      setSiteForm(data.siteSettings);
      onSiteSettingsUpdated(data.siteSettings);
      onShowToast(
        'SEO & AdSense Disimpan',
        'Judul situs, verifikasi mesin pencari, favicon, dan Google AdSense langsung diterapkan.'
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menyimpan pengaturan situs.', true);
    } finally {
      setSavingSeo(false);
    }
  };

  const handleToggleStockMonitor = async (nextShow: boolean) => {
    setTogglingStockMonitor(true);
    try {
      const resp = await fetch('/api/admin/site-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ showStockMonitor: nextShow }),
      });
      const data = (await resp.json()) as { siteSettings?: SiteSettings; error?: string };
      if (!resp.ok || !data.siteSettings) {
        onShowToast('Gagal Mengubah Tampilan', data.error || 'Tidak dapat memperbarui pengaturan monitor stok.', true);
        return;
      }
      setSiteForm(data.siteSettings);
      onSiteSettingsUpdated(data.siteSettings);
      onShowToast(
        nextShow ? 'Monitor Stok Ditampilkan' : 'Monitor Stok Disembunyikan',
        nextShow
          ? 'Panel Monitor Stok Darah UTD kembali ditampilkan di halaman Bursa Darah.'
          : 'Monitor Stok disembunyikan dan diganti dengan Ringkasan Kesiapan Pendonor & Kebutuhan Aktif.'
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal memperbarui pengaturan monitor stok.', true);
    } finally {
      setTogglingStockMonitor(false);
    }
  };

  const handleUploadQris = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingQris(true);
    try {
      const uploaded = await uploadMediaToServer({ file, purpose: 'general', maxDim: 720 });
      setDonationForm((prev) => ({ ...prev, qrisImageUrl: uploaded.url }));
      onShowToast('QRIS Terunggah', 'Gambar QRIS berhasil diunggah. Klik Simpan Pengaturan Donasi untuk menerapkan.');
    } catch (err) {
      onShowToast('Gagal Mengunggah QRIS', err instanceof Error ? err.message : 'Coba gambar lain.', true);
    } finally {
      setUploadingQris(false);
      if (qrisFileInputRef.current) qrisFileInputRef.current.value = '';
    }
  };

  const handleAddOrUpdateAccount = () => {
    const provider = newAccProvider.trim();
    const accountNumber = newAccNumber.trim();
    const accountName = newAccName.trim() || 'NadiDonor';
    const note = newAccNote.trim();
    if (!provider || !accountNumber) {
      onShowToast('Data Rekening Belum Lengkap', 'Isi minimal nama bank/e-wallet dan nomor rekening.', true);
      return;
    }

    if (editingAccId) {
      setDonationForm((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === editingAccId
            ? { ...a, type: newAccType, provider, accountNumber, accountName, note }
            : a
        ),
      }));
      setEditingAccId(null);
      onShowToast('Rekening Diperbarui', 'Klik Simpan Pengaturan Donasi agar perubahan tersimpan permanen.');
    } else {
      const created: DonationAccount = {
        id: `ACC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        type: newAccType,
        provider,
        accountNumber,
        accountName,
        note,
      };
      setDonationForm((prev) => ({
        ...prev,
        accounts: [...prev.accounts, created],
      }));
      onShowToast('Rekening Ditambahkan', 'Klik Simpan Pengaturan Donasi agar tampil di halaman Donasi.');
    }

    setNewAccType('bank');
    setNewAccProvider('');
    setNewAccNumber('');
    setNewAccName('');
    setNewAccNote('');
  };

  const handleEditAccount = (acc: DonationAccount) => {
    setEditingAccId(acc.id);
    setNewAccType(acc.type);
    setNewAccProvider(acc.provider);
    setNewAccNumber(acc.accountNumber);
    setNewAccName(acc.accountName);
    setNewAccNote(acc.note || '');
  };

  const handleRemoveAccount = (accId: string) => {
    setDonationForm((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accId),
    }));
    if (editingAccId === accId) {
      setEditingAccId(null);
      setNewAccProvider('');
      setNewAccNumber('');
      setNewAccName('');
      setNewAccNote('');
    }
  };

  const handleSaveDonationSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const perPage = Math.max(1, Math.min(50, Math.floor(Number(donationForm.commentsPerPage) || 5)));
    setSavingDonation(true);
    try {
      const resp = await fetch('/api/admin/donation-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...donationForm,
          commentsPerPage: perPage,
        }),
      });
      const data = (await resp.json()) as { donationSettings?: DonationSettings; error?: string };
      if (!resp.ok || !data.donationSettings) {
        onShowToast('Gagal Menyimpan Donasi', data.error || 'Periksa kembali data pengaturan donasi.', true);
        return;
      }
      setDonationForm(data.donationSettings);
      onDonationSettingsUpdated(data.donationSettings);
      onShowToast(
        'Pengaturan Donasi Disimpan',
        'Rekening, QRIS, dan pengaturan komentar donasi langsung diterapkan.'
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menyimpan pengaturan donasi.', true);
    } finally {
      setSavingDonation(false);
    }
  };

  const handleSaveChatSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingChat(true);
    try {
      const resp = await fetch('/api/admin/chat-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(chatForm),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        chatSettings?: ChatSettings;
        error?: string;
      };
      if (!resp.ok || !data.chatSettings) {
        onShowToast(
          'Gagal Menyimpan Pengaturan Obrolan',
          data.error || 'Periksa kembali template pesan WA dan URL akhir.',
          true
        );
        return;
      }
      setChatForm(data.chatSettings);
      onChatSettingsUpdated(data.chatSettings);
      onShowToast(
        'Pengaturan Obrolan & WA Disimpan',
        'Jadwal hapus otomatis, template pesan WhatsApp, dan URL akhir pesan langsung aktif.'
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menyimpan pengaturan obrolan & pesan WA.', true);
    } finally {
      setSavingChat(false);
    }
  };

  const handlePruneExpiredChats = async () => {
    setPruningExpiredChats(true);
    try {
      const resp = await fetch('/api/admin/chat/prune-now', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        prunedMessagesCount?: number;
        deletedMediaCount?: number;
        error?: string;
      };
      if (!resp.ok) {
        onShowToast(
          'Gagal Membersihkan Pesan Kedaluwarsa',
          data.error || 'Terjadi kesalahan saat membersihkan data obrolan.',
          true
        );
        return;
      }
      onShowToast(
        'Pembersihan Kedaluwarsa Selesai',
        `${data.prunedMessagesCount || 0} pesan kedaluwarsa & ${data.deletedMediaCount || 0} media foto obrolan dihapus dari D1.`
      );
      onChatCleared?.();
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghubungi server untuk pembersihan obrolan.', true);
    } finally {
      setPruningExpiredChats(false);
    }
  };

  const handleClearAllChats = async () => {
    setClearingAllChats(true);
    try {
      const resp = await fetch('/api/admin/chat/clear-all', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        deletedConversationsCount?: number;
        deletedMessagesCount?: number;
        deletedMediaCount?: number;
        error?: string;
      };
      if (!resp.ok) {
        onShowToast(
          'Gagal Membersihkan Semua Obrolan',
          data.error || 'Operasi pembersihan ditolak server.',
          true
        );
        return;
      }
      setConfirmClearAllChats(false);
      onShowToast(
        'Semua Obrolan & Media Dibersihkan',
        `${data.deletedConversationsCount || 0} percakapan, ${data.deletedMessagesCount || 0} pesan, dan ${data.deletedMediaCount || 0} media foto telah dihapus permanen dari D1.`
      );
      onChatCleared?.();
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus seluruh pesan & media chat.', true);
    } finally {
      setClearingAllChats(false);
    }
  };

  const handleLoadDemoAdsenseSlots = () => {
    const pub = extractAdsensePublisherId(siteForm.adsensePublisherId) || undefined;
    const nextSlots: Record<string, string> = {};
    for (const item of ADSENSE_PLACEMENT_LIST) {
      nextSlots[item.key] = buildDemoAdsenseSnippet(item.defaultDemoSlot, item.defaultFormat, pub);
    }
    setSiteForm((prev) => ({
      ...prev,
      adsenseDemoMode: true,
      adsenseSlots: nextSlots,
    }));
    onShowToast(
      'Kode Demo AdSense Dimuat',
      'Seluruh slot telah diisi contoh kode AdSense yang dapat Anda edit. Klik Simpan untuk menerapkan.'
    );
  };

  const handleDeleteDonationComment = async (commentId: string) => {
    setDeletingCommentId(commentId);
    try {
      const resp = await fetch(`/api/admin/donations/comments/${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        totalAmount?: number;
        error?: string;
      };
      if (!resp.ok) {
        onShowToast('Gagal Menghapus Komentar', data.error || 'Operasi ditolak.', true);
        return;
      }
      setDonationComments((prev) => prev.filter((c) => c.id !== commentId));
      setConfirmDeleteCommentId(null);
      if (typeof data.totalAmount === 'number') setDonationTotalAmount(data.totalAmount);
      onShowToast('Komentar Dihapus', 'Komentar donasi berhasil dihapus permanen.');
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus komentar donasi.', true);
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim() || !evLocationName.trim() || !evDate) {
      onShowToast('Form Belum Lengkap', 'Isi minimal judul aksi, tanggal, dan nama lokasi.', true);
      return;
    }
    setCreatingEvent(true);
    try {
      const resp = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: evTitle.trim(),
          organizer: evOrganizer.trim() || 'UTD PMI & Komunitas NadiDonor',
          date: evDate,
          startTime: evStartTime || '08:00',
          endTime: evEndTime || '13:00',
          locationName: evLocationName.trim(),
          address: evAddress.trim(),
          city: evCity.trim() || 'Kab. Landak',
          quota: Math.max(5, Math.min(2000, Number(evQuota) || 50)),
          contactPhone: evContactPhone.trim(),
          description: evDescription.trim(),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { event?: DonorEvent; error?: string };
      if (!resp.ok || !data.event) {
        onShowToast('Gagal Membuat Aksi Donor', data.error || 'Periksa kembali isian acara.', true);
        return;
      }
      setEvTitle('');
      setEvLocationName('');
      setEvAddress('');
      setEvDescription('');
      await onRefreshPlatformData();
      onShowToast('Aksi Donor Dipublikasikan', `${data.event.title} kini tampil di halaman Aksi Donor.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal membuat acara aksi donor.', true);
    } finally {
      setCreatingEvent(false);
    }
  };

  const handleUpdateEventStatus = async (eventId: string, status: DonorEventStatus) => {
    try {
      const resp = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        onShowToast('Gagal Mengubah Status', err.error || 'Operasi ditolak.', true);
        return;
      }
      await onRefreshPlatformData();
      onShowToast('Status Acara Diperbarui', `Status aksi donor diubah menjadi ${status.toUpperCase()}.`);
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal memperbarui status acara.', true);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      const resp = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        onShowToast('Gagal Menghapus Acara', err.error || 'Tidak dapat menghapus acara.', true);
        return;
      }
      setConfirmDeleteEventId(null);
      await onRefreshPlatformData();
      onShowToast('Acara Dihapus', 'Jadwal aksi donor berhasil dihapus.');
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal menghapus acara.', true);
    }
  };

  const handleAdminEventCheckIn = async (eventId: string, e: React.FormEvent) => {
    e.preventDefault();
    const code = (checkInCodes[eventId] || '').trim();
    if (!code) {
      onShowToast('Kode Kosong', 'Masukkan hasil pindai QR, ID Pendonor (ND-...), Kode Peserta, atau No. HP.', true);
      return;
    }
    const recordDonation = checkInRecordDonation[eventId] !== false;
    setCheckingInEventId(eventId);
    try {
      const resp = await fetch(`/api/events/${encodeURIComponent(eventId)}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code, recordDonation }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        registration?: { name: string; donationRecorded?: boolean };
        error?: string;
      };
      if (!resp.ok || !data.registration) {
        onShowToast('Check-in Gagal', data.error || 'Peserta atau pendonor tidak ditemukan.', true);
        return;
      }
      setCheckInCodes((prev) => ({ ...prev, [eventId]: '' }));
      await onRefreshPlatformData();
      onShowToast(
        'Check-in Berhasil',
        `${data.registration.name} berhasil check-in${
          data.registration.donationRecorded ? ' dan +1 donasi dicatat ke kartu digital.' : '.'
        }`
      );
      void loadOverview();
    } catch {
      onShowToast('Kesalahan Jaringan', 'Gagal memproses check-in QR.', true);
    } finally {
      setCheckingInEventId(null);
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const googleCallbackHere = `${currentOrigin}/auth/callback/google`;

  return (
    <div className="space-y-5">
      {/* Header + KPI Summary */}
      <section className="surface-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <span className="pill-crit px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
              Admin Panel · RBAC Aktif
            </span>
            <h1 className="fluid-h1 font-extrabold mt-1">Pusat Kendali NadiDonor</h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Kelola pengguna, SEO &amp; Google AdSense, media foto, serta moderasi stok &amp; permintaan darah darurat.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold"
          >
            {loading ? 'Memuat...' : 'Segarkan Data'}
          </button>
        </div>

        <div className="grid grid-cols-2 desk:grid-cols-4 gap-3">
          <div className="surface-inset rounded-2xl p-3.5">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Total Akun Terdaftar
            </p>
            <p className="text-xl font-extrabold mt-1 tabular-nums">{users.length}</p>
          </div>
          <div className="surface-inset rounded-2xl p-3.5">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Pendonor Terdaftar
            </p>
            <p className="text-xl font-extrabold mt-1 tabular-nums">{donorsCount}</p>
          </div>
          <div className="surface-inset rounded-2xl p-3.5">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Media Foto Tersimpan
            </p>
            <p className="text-xl font-extrabold mt-1 tabular-nums">{mediaAssets.length}</p>
          </div>
          <div className="surface-inset rounded-2xl p-3.5">
            <p className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
              Booking Jadwal UTD
            </p>
            <p className="text-xl font-extrabold mt-1 tabular-nums">{bookingsCount}</p>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 sm:grid-cols-4 desk:grid-cols-7 gap-1 mt-5">
          {[
            { id: 'users' as const, label: 'Pengguna & Akses' },
            { id: 'moderation' as const, label: 'Stok & Moderasi' },
            { id: 'events' as const, label: `Aksi Donor (${events.length})` },
            { id: 'donations' as const, label: 'Donasi & Komentar' },
            { id: 'chat' as const, label: 'Obrolan & Pesan WA' },
            { id: 'seo' as const, label: 'SEO, AdSense & Situs' },
            { id: 'integrations' as const, label: 'Integrasi & Audit' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className="py-2 px-2 rounded-xl text-xs font-extrabold transition truncate"
              style={
                subTab === tab.id
                  ? {
                      background: 'var(--surface-strong)',
                      color: 'var(--accent)',
                      boxShadow: 'var(--shadow-outset)',
                    }
                  : { background: 'transparent', color: 'var(--text-secondary)' }
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* Sub-tab 1: Users & RBAC */}
      {subTab === 'users' && (
        <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="fluid-h2 font-extrabold">Manajemen Pengguna ({filteredUsers.length})</h2>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, email, provider, atau peran..."
              className="field-control rounded-xl px-3.5 py-2 text-xs font-semibold w-full sm:w-72"
            />
          </div>

          <div className="space-y-3">
            {filteredUsers.map((u) => {
              const isSelf = u.id === currentUser.id;
              return (
                <div
                  key={u.id}
                  className="surface-inset rounded-2xl p-4 flex flex-col desk:flex-row desk:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center text-sm font-extrabold"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {u.avatarUrl ? (
                        <img
                          src={u.avatarUrl}
                          alt={u.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        u.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-extrabold truncate">{u.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            u.role === 'admin' ? 'pill-crit' : 'pill-ok'
                          }`}
                        >
                          {u.role}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            u.status === 'suspended' ? 'pill-warn' : 'surface-card'
                          }`}
                        >
                          {u.status === 'suspended' ? 'Nonaktif' : 'Aktif'}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full surface-card">
                          {u.provider}
                        </span>
                        {u.donorAvailable === false && (
                          <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                            Tidak Bisa Donor
                          </span>
                        )}
                      </div>
                      <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {u.email} · ID {u.id}
                        {u.linkedDonorId ? ` · Kartu ${u.linkedDonorId}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })
                      }
                      className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                    >
                      {u.role === 'admin' ? 'Turunkan ke User' : 'Jadikan Admin'}
                    </button>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateUser(u.id, {
                            status: u.status === 'suspended' ? 'active' : 'suspended',
                          })
                        }
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                      >
                        {u.status === 'suspended' ? 'Aktifkan' : 'Nonaktifkan'}
                      </button>
                    )}

                    {!isSelf &&
                      (confirmDeleteUserId === u.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteUser(u.id)}
                            className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                          >
                            Konfirmasi Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(null)}
                            className="btn-tactile min-h-0 px-2.5 py-1.5 rounded-xl text-xs font-bold"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUserId(u.id)}
                          className="pill-crit px-3 py-1.5 rounded-xl text-xs font-extrabold"
                        >
                          Hapus
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Sub-tab 2: Blood Stock & Requests Moderation */}
      {subTab === 'moderation' && (
        <div className="space-y-5">
          <section className="surface-card rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="fluid-h2 font-extrabold">Kendali Stok Darah UTD</h2>
              {confirmResetDemo ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResetDemo()}
                    className="btn-cta min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold"
                  >
                    Ya, Reset Data Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetDemo(false)}
                    className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetDemo(true)}
                  className="btn-tactile min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold"
                >
                  Reset Data Bursa &amp; UTD
                </button>
              )}
            </div>

            <div className="surface-inset rounded-2xl p-3.5 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-extrabold">Tampilkan Monitor Stok di Halaman Bursa</p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      siteSettings.showStockMonitor !== false ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {siteSettings.showStockMonitor !== false ? 'Tampil' : 'Disembunyikan'}
                  </span>
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Jika disembunyikan, panel stok kantong UTD di Bursa Darah otomatis diganti menjadi{' '}
                  <strong>Ringkasan Kesiapan Pendonor &amp; Kebutuhan Aktif</strong>.
                </p>
              </div>
              <button
                type="button"
                disabled={togglingStockMonitor}
                onClick={() => void handleToggleStockMonitor(siteSettings.showStockMonitor === false)}
                className="btn-tactile min-h-0 px-4 py-2 rounded-xl text-xs font-extrabold shrink-0 disabled:opacity-60"
              >
                {togglingStockMonitor
                  ? 'Menyimpan...'
                  : siteSettings.showStockMonitor !== false
                    ? 'Sembunyikan Monitor Stok'
                    : 'Tampilkan Monitor Stok'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stockData.map((s) => (
                <div key={s.type} className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold">{s.type}</p>
                    <p className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {s.bags} / {s.target} ktg
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleAdjustStock(s.type, -1)}
                      className="btn-tactile min-h-0 w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center"
                    >
                      -
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAdjustStock(s.type, 1)}
                      className="btn-tactile min-h-0 w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="fluid-h2 font-extrabold">Moderasi Permintaan Darah ({requests.length})</h2>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Hapus permintaan contoh/demo sekali klik tanpa mengganggu permintaan asli pengguna.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {demoRequestsCount > 0 &&
                  (confirmClearDemoRequests ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={clearingRequests}
                        onClick={() => void handleClearRequests('demo_only')}
                        className="btn-cta min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                      >
                        {clearingRequests ? 'Menghapus...' : `Ya, Hapus ${demoRequestsCount} Demo`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearDemoRequests(false)}
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearAllRequests(false);
                        setConfirmClearDemoRequests(true);
                      }}
                      className="pill-crit px-3.5 py-1.5 rounded-xl text-xs font-extrabold"
                    >
                      Hapus Permintaan Demo ({demoRequestsCount})
                    </button>
                  ))}

                {requests.length > 0 &&
                  (confirmClearAllRequests ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={clearingRequests}
                        onClick={() => void handleClearRequests('all')}
                        className="btn-cta min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                      >
                        {clearingRequests ? 'Menghapus...' : 'Ya, Kosongkan Semua'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAllRequests(false)}
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearDemoRequests(false);
                        setConfirmClearAllRequests(true);
                      }}
                      className="btn-tactile min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold"
                    >
                      Kosongkan Semua
                    </button>
                  ))}
              </div>
            </div>

            {requests.length === 0 ? (
              <div className="surface-inset rounded-2xl p-6 text-center space-y-1.5">
                <p className="text-sm font-extrabold">Belum ada permintaan darah aktif.</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Semua permintaan demo sudah dibersihkan. Permintaan baru dari pengguna akan muncul di sini.
                </p>
              </div>
            ) : (
              requests.map((r) => (
                <div
                  key={r.id}
                  className="surface-inset rounded-2xl p-4 flex flex-col desk:flex-row desk:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                        {r.bloodType} · {r.component}
                      </span>
                      {demoRequestIds.has(r.id) && (
                        <span className="pill-warn px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                          Demo
                        </span>
                      )}
                      <span className="text-sm font-extrabold">{r.patientName}</span>
                      <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {r.id} · Terpenuhi {r.bagsFulfilled}/{r.bagsNeeded}
                      </span>
                    </div>
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                      {r.hospital} · Kontak: {r.contactName} ({r.contactPhone})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={r.urgency}
                      onChange={(e) =>
                        void handleModerateRequest(r.id, { urgency: e.target.value as UrgencyLevel })
                      }
                      className="field-control min-h-0 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value="cito">CITO</option>
                      <option value="mendesak">Mendesak</option>
                      <option value="terjadwal">Terjadwal</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        void handleModerateRequest(r.id, {
                          bagsFulfilled: Math.min(r.bagsNeeded, r.bagsFulfilled + 1),
                        })
                      }
                      className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                    >
                      +1 Terpenuhi
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteRequest(r.id)}
                      className="pill-crit px-3 py-1.5 rounded-xl text-xs font-extrabold"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 2b: Community Donor Events & QR Check-in */}
      {subTab === 'events' && (
        <div className="space-y-5">
          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="fluid-h2 font-extrabold">Buat Jadwal Aksi Donor / Mobil Unit Baru</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Publikasikan kegiatan donor darah komunitas agar pendonor dapat mendaftar RSVP dan check-in QR di lokasi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSwitchTab('acara')}
                className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
              >
                Lihat Halaman Aksi Donor ↗
              </button>
            </div>

            <form onSubmit={handleCreateEvent} className="grid grid-cols-1 sm:grid-cols-2 desk:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Judul Aksi Donor *
                </label>
                <input
                  type="text"
                  required
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="Contoh: Aksi Donor Darah Mobil Unit PMI di Kantor Bupati"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Penyelenggara *
                </label>
                <input
                  type="text"
                  required
                  value={evOrganizer}
                  onChange={(e) => setEvOrganizer(e.target.value)}
                  placeholder="UTD PMI & Komunitas"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Tanggal Acara *
                </label>
                <input
                  type="date"
                  required
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm tabular-nums"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Mulai
                  </label>
                  <input
                    type="time"
                    value={evStartTime}
                    onChange={(e) => setEvStartTime(e.target.value)}
                    className="field-control w-full rounded-xl px-3 py-2 text-xs sm:text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Selesai
                  </label>
                  <input
                    type="time"
                    value={evEndTime}
                    onChange={(e) => setEvEndTime(e.target.value)}
                    className="field-control w-full rounded-xl px-3 py-2 text-xs sm:text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kuota Pendonor
                </label>
                <input
                  type="number"
                  min={5}
                  max={2000}
                  value={evQuota}
                  onChange={(e) => setEvQuota(Number(e.target.value) || 50)}
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nama Lokasi / Gedung *
                </label>
                <input
                  type="text"
                  required
                  value={evLocationName}
                  onChange={(e) => setEvLocationName(e.target.value)}
                  placeholder="Aula RSUD / Alun-alun / Kampus"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kota / Kabupaten *
                </label>
                <input
                  type="text"
                  required
                  value={evCity}
                  onChange={(e) => setEvCity(e.target.value)}
                  placeholder="Kab. Landak"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kontak Panitia (WA)
                </label>
                <input
                  type="tel"
                  value={evContactPhone}
                  onChange={(e) => setEvContactPhone(e.target.value)}
                  placeholder="0812-xxxx-xxxx"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm tabular-nums"
                />
              </div>

              <div className="sm:col-span-2 desk:col-span-3">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Alamat Lengkap
                </label>
                <input
                  type="text"
                  value={evAddress}
                  onChange={(e) => setEvAddress(e.target.value)}
                  placeholder="Jl. Raya Ngabang No. ..."
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="sm:col-span-2 desk:col-span-3">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Deskripsi / Informasi Tambahan
                </label>
                <textarea
                  rows={2}
                  value={evDescription}
                  onChange={(e) => setEvDescription(e.target.value)}
                  placeholder="Fasilitas konsumsi, syarat peserta, atau catatan panitia..."
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="sm:col-span-2 desk:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={creatingEvent}
                  className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                >
                  {creatingEvent ? 'Menyimpan...' : '+ Publikasikan Aksi Donor'}
                </button>
              </div>
            </form>
          </section>

          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="fluid-h2 font-extrabold">Daftar Aksi Donor &amp; QR Check-in ({events.length})</h2>
            {events.length === 0 ? (
              <p className="text-xs surface-inset rounded-2xl p-5 text-center" style={{ color: 'var(--text-muted)' }}>
                Belum ada acara aksi donor terdaftar.
              </p>
            ) : (
              <div className="space-y-4">
                {events.map((ev) => {
                  const regs = ev.registrations || [];
                  const checkedInCount = regs.filter((r) => r.status === 'checked_in').length;
                  const expanded = Boolean(expandedEventIds[ev.id]);
                  const recDonation = checkInRecordDonation[ev.id] !== false;
                  return (
                    <div key={ev.id} className="surface-inset rounded-2xl p-4 space-y-3">
                      <div className="flex flex-col desk:flex-row desk:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                ev.status === 'open'
                                  ? 'pill-ok'
                                  : ev.status === 'closed'
                                    ? 'pill-warn'
                                    : 'surface-card'
                              }`}
                            >
                              {ev.status === 'open'
                                ? 'Dibuka'
                                : ev.status === 'closed'
                                  ? 'Ditutup'
                                  : 'Selesai'}
                            </span>
                            <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              {ev.id} · {ev.date} ({ev.startTime}-{ev.endTime})
                            </span>
                          </div>
                          <h3 className="text-sm font-extrabold mt-1">{ev.title}</h3>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {ev.locationName} ({ev.city}) · Peserta {regs.length}/{ev.quota} · Hadir {checkedInCount}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            value={ev.status}
                            onChange={(e) =>
                              void handleUpdateEventStatus(ev.id, e.target.value as DonorEventStatus)
                            }
                            className="field-control min-h-0 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                          >
                            <option value="open">Dibuka</option>
                            <option value="closed">Ditutup</option>
                            <option value="completed">Selesai</option>
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedEventIds((prev) => ({ ...prev, [ev.id]: !prev[ev.id] }))
                            }
                            className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                          >
                            {expanded ? 'Tutup Peserta' : `Peserta (${regs.length})`}
                          </button>

                          {confirmDeleteEventId === ev.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteEvent(ev.id)}
                                className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEventId(null)}
                                className="btn-tactile min-h-0 px-2.5 py-1.5 rounded-xl text-xs font-bold"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEventId(ev.id)}
                              className="pill-crit px-3 py-1.5 rounded-xl text-xs font-extrabold"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Inline QR Check-in Bar */}
                      <form
                        onSubmit={(e) => void handleAdminEventCheckIn(ev.id, e)}
                        className="surface-card rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-2"
                      >
                        <input
                          type="text"
                          value={checkInCodes[ev.id] || ''}
                          onChange={(e) =>
                            setCheckInCodes((prev) => ({ ...prev, [ev.id]: e.target.value }))
                          }
                          placeholder="Pindai/tempel QR (NADIDONOR|ND-...), ID Pendonor, Kode Peserta, atau No. HP..."
                          className="field-control flex-1 rounded-xl px-3 py-2 text-xs font-semibold"
                        />
                        <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer whitespace-nowrap px-1">
                          <input
                            type="checkbox"
                            checked={recDonation}
                            onChange={(e) =>
                              setCheckInRecordDonation((prev) => ({
                                ...prev,
                                [ev.id]: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 accent-rose-600 rounded"
                          />
                          <span>Catat +1 Donasi</span>
                        </label>
                        <button
                          type="submit"
                          disabled={checkingInEventId === ev.id}
                          className="btn-cta min-h-0 px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap disabled:opacity-60"
                        >
                          {checkingInEventId === ev.id ? 'Memproses...' : 'Check-in QR'}
                        </button>
                      </form>

                      {expanded && (
                        <div className="surface-card rounded-xl p-3 space-y-1.5">
                          {regs.length === 0 ? (
                            <p className="text-xs text-center py-2" style={{ color: 'var(--text-muted)' }}>
                              Belum ada peserta mendaftar pada acara ini.
                            </p>
                          ) : (
                            <div className="divide-y" style={{ borderColor: 'var(--border-control)' }}>
                              {regs.map((r) => (
                                <div
                                  key={r.id}
                                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <span className="font-extrabold">{r.name}</span>{' '}
                                    <span className="font-bold" style={{ color: 'var(--accent)' }}>
                                      ({r.bloodType})
                                    </span>
                                    <span className="block text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                      {r.phone} · Kode {r.id}
                                      {r.donorId ? ` · Kartu ${r.donorId}` : ''}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                        r.status === 'checked_in' ? 'pill-ok' : 'pill-warn'
                                      }`}
                                    >
                                      {r.status === 'checked_in' ? 'Sudah Check-in' : 'Terdaftar'}
                                    </span>
                                    {r.donationRecorded && (
                                      <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                                        +1 Donasi
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 3: Donation Settings, Payment Accounts & Comment Moderation */}
      {subTab === 'donations' && (
        <div className="space-y-5">
          <form onSubmit={handleSaveDonationSettings} className="space-y-5">
            {/* General Donation Page Settings */}
            <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="fluid-h2 font-extrabold">Pengaturan Halaman Donasi</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Atur judul, deskripsi, target operasional, gambar QRIS, dan informasi konfirmasi untuk halaman Donasi.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSwitchTab('donasi')}
                    className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                  >
                    Lihat Halaman Donasi ↗
                  </button>
                  <button
                    type="button"
                    onClick={() => setDonationForm(DEFAULT_DONATION_SETTINGS)}
                    className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
                  >
                    Nilai Bawaan
                  </button>
                </div>
              </div>

              <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-xs font-extrabold">Aktifkan Penerimaan Donasi</p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Jika dinonaktifkan, daftar rekening dan QRIS akan disembunyikan sementara dari pengunjung.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={donationForm.enabled}
                  onChange={(e) =>
                    setDonationForm((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="w-5 h-5 accent-rose-600 rounded"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Judul Halaman Donasi *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    value={donationForm.title}
                    onChange={(e) => setDonationForm((prev) => ({ ...prev, title: e.target.value }))}
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Subjudul Singkat
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={donationForm.subtitle}
                    onChange={(e) => setDonationForm((prev) => ({ ...prev, subtitle: e.target.value }))}
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Deskripsi &amp; Tujuan Donasi
                  </label>
                  <textarea
                    rows={3}
                    maxLength={800}
                    value={donationForm.description}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Target Donasi (Rp, Angka Saja · 0 = Sembunyikan)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={donationForm.targetAmount ? String(donationForm.targetAmount) : ''}
                    onChange={(e) => {
                      const clean = sanitizeDigitsOnly(e.target.value, 12);
                      setDonationForm((prev) => ({
                        ...prev,
                        targetAmount: clean ? Number(clean) : 0,
                      }));
                    }}
                    placeholder="Mis. 5000000"
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Nomor WhatsApp Konfirmasi (Opsional)
                  </label>
                  <input
                    type="tel"
                    maxLength={32}
                    value={donationForm.contactWhatsapp}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, contactWhatsapp: e.target.value }))
                    }
                    placeholder="0812xxxxxxxx"
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Catatan Konfirmasi / Transparansi
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={donationForm.contactNote}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, contactNote: e.target.value }))
                    }
                    placeholder="Mis. Kirim bukti transfer ke WhatsApp konfirmasi atau tulis dukungan di bawah."
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                  />
                </div>
              </div>

              {/* QRIS Upload / URL */}
              <div className="surface-inset rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold">Gambar QRIS Donasi (Opsional)</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Unggah gambar QRIS atau masukkan tautan gambar HTTPS agar donatur bisa scan langsung.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={qrisFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadQris(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingQris}
                      onClick={() => qrisFileInputRef.current?.click()}
                      className="btn-tactile min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                    >
                      {uploadingQris ? 'Mengunggah...' : 'Unggah QRIS'}
                    </button>
                    {donationForm.qrisImageUrl && (
                      <button
                        type="button"
                        onClick={() => setDonationForm((prev) => ({ ...prev, qrisImageUrl: '' }))}
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="text"
                  value={donationForm.qrisImageUrl}
                  onChange={(e) =>
                    setDonationForm((prev) => ({ ...prev, qrisImageUrl: e.target.value }))
                  }
                  placeholder="/api/media/MED-... atau https://..."
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
                />
                {donationForm.qrisImageUrl && (
                  <div className="bg-white rounded-2xl p-2.5 inline-block border border-slate-200">
                    <img
                      src={donationForm.qrisImageUrl}
                      alt="Pratinjau QRIS"
                      referrerPolicy="no-referrer"
                      className="w-36 h-36 object-contain rounded-lg"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Bank Accounts & E-Wallets Manager */}
            <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="fluid-h2 font-extrabold">
                  Daftar Rekening Bank, E-Wallet &amp; Lainnya ({donationForm.accounts.length})
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Tambahkan satu atau lebih nomor rekening bank, e-wallet (DANA/OVO/GoPay/ShopeePay), atau metode transfer lainnya.
                </p>
              </div>

              {donationForm.accounts.length > 0 && (
                <div className="space-y-2.5">
                  {donationForm.accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="surface-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
                            {acc.type}
                          </span>
                          <span className="text-sm font-extrabold">{acc.provider}</span>
                          <span className="font-mono text-xs font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                            {acc.accountNumber}
                          </span>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          a.n. <strong>{acc.accountName}</strong>
                          {acc.note ? ` · ${acc.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditAccount(acc)}
                          className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAccount(acc.id)}
                          className="pill-crit px-3 py-1.5 rounded-xl text-xs font-extrabold"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add / Edit Account Inline Box */}
              <div className="surface-inset rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-extrabold">
                    {editingAccId ? 'Edit Rekening Terpilih' : '+ Tambah Rekening / Metode Pembayaran'}
                  </p>
                  {editingAccId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccId(null);
                        setNewAccProvider('');
                        setNewAccNumber('');
                        setNewAccName('');
                        setNewAccNote('');
                      }}
                      className="text-[11px] font-bold underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Batal Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <select
                    value={newAccType}
                    onChange={(e) => setNewAccType(e.target.value as DonationAccountType)}
                    className="field-control rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="bank">Transfer Bank</option>
                    <option value="ewallet">E-Wallet</option>
                    <option value="qris">QRIS</option>
                    <option value="other">Lainnya</option>
                  </select>
                  <input
                    type="text"
                    maxLength={80}
                    value={newAccProvider}
                    onChange={(e) => setNewAccProvider(e.target.value)}
                    placeholder="Nama Bank / E-Wallet (BCA, BRI, DANA)"
                    className="field-control rounded-xl px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    type="text"
                    maxLength={64}
                    value={newAccNumber}
                    onChange={(e) => setNewAccNumber(e.target.value)}
                    placeholder="Nomor Rekening / No. HP"
                    className="field-control rounded-xl px-3 py-2 text-xs font-mono font-bold tabular-nums"
                  />
                  <input
                    type="text"
                    maxLength={100}
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    placeholder="Atas Nama Pemilik"
                    className="field-control rounded-xl px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    type="text"
                    maxLength={140}
                    value={newAccNote}
                    onChange={(e) => setNewAccNote(e.target.value)}
                    placeholder="Catatan (opsional)"
                    className="field-control rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddOrUpdateAccount}
                    className="btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold"
                  >
                    {editingAccId ? 'Perbarui di Daftar' : '+ Tambahkan ke Daftar Rekening'}
                  </button>
                </div>
              </div>
            </section>

            {/* Comment Behavior Settings */}
            <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="fluid-h2 font-extrabold">Pengaturan Komentar Halaman Donasi</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Atur aktif/nonaktif fitur komentar, jumlah komentar yang dimuat per klik &ldquo;Muat Lebih Banyak&rdquo;, izin sembunyikan nama, dan kolom nominal donasi.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Aktifkan Fitur Komentar</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Tampilkan formulir dan daftar komentar di halaman Donasi.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={donationForm.commentsEnabled}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, commentsEnabled: e.target.checked }))
                    }
                    className="w-5 h-5 accent-rose-600 rounded"
                  />
                </label>

                <div className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold">Jumlah Komentar Ditampilkan (1–50)</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Jumlah komentar awal &amp; tiap klik &ldquo;Muat Lebih Banyak&rdquo;.
                    </p>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={donationForm.commentsPerPage}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      setDonationForm((prev) => ({
                        ...prev,
                        commentsPerPage: Number.isNaN(v) ? 1 : Math.max(1, Math.min(50, v)),
                      }));
                    }}
                    className="field-control w-20 rounded-xl px-3 py-1.5 text-sm font-extrabold text-center tabular-nums"
                  />
                </div>

                <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Izinkan Sembunyikan Nama (Anonim)</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Pengguna dapat memilih nama tampil atau disembunyikan sebagai Hamba Allah.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={donationForm.allowAnonymousName}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, allowAnonymousName: e.target.checked }))
                    }
                    className="w-5 h-5 accent-rose-600 rounded"
                  />
                </label>

                <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Tampilkan Kolom Jumlah Donasi</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Kolom input nominal khusus angka (tanpa huruf) di form komentar.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={donationForm.showAmountField}
                    onChange={(e) =>
                      setDonationForm((prev) => ({ ...prev, showAmountField: e.target.checked }))
                    }
                    className="w-5 h-5 accent-rose-600 rounded"
                  />
                </label>

                <label className="sm:col-span-2 surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Wajib Masuk Akun untuk Berkomentar</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Jika aktif, hanya pengguna yang sudah login yang dapat mengirim komentar donasi.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={donationForm.requireLoginToComment}
                    onChange={(e) =>
                      setDonationForm((prev) => ({
                        ...prev,
                        requireLoginToComment: e.target.checked,
                      }))
                    }
                    className="w-5 h-5 accent-rose-600 rounded"
                  />
                </label>
              </div>

              <div
                className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t"
                style={{ borderColor: 'var(--border-control)' }}
              >
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Terakhir disimpan:{' '}
                  {donationSettings.updatedAt
                    ? new Date(donationSettings.updatedAt).toLocaleString('id-ID')
                    : 'Bawaan'}
                </span>
                <button
                  type="submit"
                  disabled={savingDonation}
                  className="btn-cta px-6 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold disabled:opacity-60"
                >
                  {savingDonation ? 'Menyimpan...' : 'Simpan Pengaturan Donasi & Komentar'}
                </button>
              </div>
            </section>
          </form>

          {/* Donation Comments Moderation List */}
          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="fluid-h2 font-extrabold">
                  Moderasi Komentar Donasi ({donationComments.length})
                </h2>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Total nominal tercatat: <strong>{formatRupiah(donationTotalAmount)}</strong> · Admin dapat melihat identitas asli dan menghapus komentar yang tidak sesuai.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadDonationComments()}
                className="btn-tactile min-h-0 px-3.5 py-1.5 rounded-xl text-xs font-extrabold"
              >
                {loadingDonationComments ? 'Memuat...' : 'Segarkan Komentar'}
              </button>
            </div>

            {donationComments.length === 0 ? (
              <div className="surface-inset rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Belum ada komentar donasi yang masuk.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {donationComments.map((c) => (
                  <div
                    key={c.id}
                    className="surface-inset rounded-2xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-extrabold">
                          {c.authorName || c.displayName}
                        </span>
                        {c.hideName && (
                          <span className="pill-warn px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                            Disembunyikan di Publik (Anonim)
                          </span>
                        )}
                        {c.amount > 0 && (
                          <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums">
                            {formatRupiah(c.amount)}
                          </span>
                        )}
                        <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {new Date(c.createdAt).toLocaleString('id-ID')}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                        {c.message}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {confirmDeleteCommentId === c.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingCommentId === c.id}
                            onClick={() => void handleDeleteDonationComment(c.id)}
                            className="btn-cta min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                          >
                            {deletingCommentId === c.id ? '...' : 'Konfirmasi Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCommentId(null)}
                            className="btn-tactile min-h-0 px-2.5 py-1.5 rounded-xl text-xs font-bold"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCommentId(c.id)}
                          className="pill-crit px-3 py-1.5 rounded-xl text-xs font-extrabold"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 4: SEO, Search Engine Verification & Google AdSense */}
      {subTab === 'seo' && (
        <form onSubmit={handleSaveSiteSettings} className="space-y-5">
          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="fluid-h2 font-extrabold">Pengaturan SEO, Meta Tag &amp; Identitas Situs</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Semua perubahan diterapkan langsung ke tag <code>&lt;head&gt;</code>, OpenGraph, Schema.org, dan favicon situs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSiteForm(DEFAULT_SITE_SETTINGS)}
                className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold"
              >
                Isi Nilai Bawaan
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Judul Situs (Title Tag) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={siteForm.siteTitle}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, siteTitle: e.target.value }))}
                  placeholder="NadiDonor — Bursa Darah Darurat & Pendonor Digital"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nama Organisasi / Brand
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={siteForm.organizationName}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, organizationName: e.target.value }))}
                  placeholder="NadiDonor Indonesia"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Deskripsi Meta (Meta Description &amp; OpenGraph)
                </label>
                <textarea
                  rows={2}
                  maxLength={320}
                  value={siteForm.siteDescription}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, siteDescription: e.target.value }))}
                  placeholder="Platform Bursa Darah Darurat, Direktori Pendonor Terverifikasi, Kartu Donor Digital QR, dan Jadwal UTD."
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kata Kunci SEO (Keywords)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={siteForm.siteKeywords}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, siteKeywords: e.target.value }))}
                  placeholder="donor darah, bursa darah darurat, kartu donor digital, PMI"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Kebijakan Indexing Robot
                </label>
                <select
                  value={siteForm.robots}
                  onChange={(e) =>
                    setSiteForm((prev) => ({ ...prev, robots: e.target.value as SiteSettings['robots'] }))
                  }
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold"
                >
                  <option value="index, follow">index, follow (Direkomendasikan)</option>
                  <option value="index, nofollow">index, nofollow</option>
                  <option value="noindex, nofollow">noindex, nofollow</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  URL Kanonik (Canonical Domain)
                </label>
                <input
                  type="url"
                  value={siteForm.canonicalUrl}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, canonicalUrl: e.target.value }))}
                  placeholder="https://nadidonor.my.id"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  URL Favicon (/favicon.svg atau HTTPS)
                </label>
                <input
                  type="text"
                  value={siteForm.faviconUrl}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, faviconUrl: e.target.value }))}
                  placeholder="/favicon.svg"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  URL Gambar OpenGraph / Social Share (opsional)
                </label>
                <input
                  type="text"
                  value={siteForm.ogImageUrl}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, ogImageUrl: e.target.value }))}
                  placeholder="https://nadidonor.my.id/og-cover.png"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm"
                />
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 desk:grid-cols-2 gap-5">
            <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-3.5">
              <h2 className="fluid-h2 font-extrabold">Verifikasi Mesin Pencari &amp; Google Analytics</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Tempelkan kode verifikasi meta dari Search Console atau Measurement ID Google Analytics (GA4).
              </p>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Google Search Console (google-site-verification)
                </label>
                <input
                  type="text"
                  value={siteForm.googleSiteVerification}
                  onChange={(e) =>
                    setSiteForm((prev) => ({ ...prev, googleSiteVerification: e.target.value }))
                  }
                  placeholder="Contoh: AbCdEf123456_token"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Bing Webmaster Tools (msvalidate.01)
                </label>
                <input
                  type="text"
                  value={siteForm.bingSiteVerification}
                  onChange={(e) =>
                    setSiteForm((prev) => ({ ...prev, bingSiteVerification: e.target.value }))
                  }
                  placeholder="Kode verifikasi Bing (opsional)"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Yandex Webmaster (yandex-verification)
                </label>
                <input
                  type="text"
                  value={siteForm.yandexVerification}
                  onChange={(e) =>
                    setSiteForm((prev) => ({ ...prev, yandexVerification: e.target.value }))
                  }
                  placeholder="Kode verifikasi Yandex (opsional)"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Google Analytics 4 ID (Format: G-XXXXXXXXXX)
                </label>
                <input
                  type="text"
                  value={siteForm.googleAnalyticsId}
                  onChange={(e) =>
                    setSiteForm((prev) => ({ ...prev, googleAnalyticsId: e.target.value.toUpperCase() }))
                  }
                  placeholder="G-XXXXXXXXXX"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                />
              </div>
            </section>

            <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="fluid-h2 font-extrabold">Google AdSense &amp; ads.txt</h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      siteForm.adsenseEnabled
                        ? 'pill-ok'
                        : extractAdsensePublisherId(siteForm.adsensePublisherId)
                          ? 'pill-warn'
                          : 'surface-inset'
                    }`}
                  >
                    {siteForm.adsenseEnabled
                      ? 'Auto Ads Aktif'
                      : extractAdsensePublisherId(siteForm.adsensePublisherId)
                        ? 'Meta & ads.txt Siap'
                        : 'Belum Diisi'}
                  </span>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Cukup tempel <strong>meta tag AdSense</strong>, skrip <code>adsbygoogle.js</code>, baris <code>ads.txt</code>, atau Publisher ID — kode <code>ca-pub-...</code> akan <strong>otomatis terdeteksi</strong> dan mengisi meta tag serta file <code>/ads.txt</code>.
                </p>

                <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Aktifkan Skrip Google AdSense (Auto Ads)</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Meta tag <code>google-adsense-account</code> dan <code>/ads.txt</code> otomatis aktif begitu kode terisi; centang ini untuk memuat skrip <code>adsbygoogle.js</code>.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={siteForm.adsenseEnabled}
                    onChange={(e) =>
                      setSiteForm((prev) => ({ ...prev, adsenseEnabled: e.target.checked }))
                    }
                    className="w-5 h-5 accent-rose-600 rounded"
                  />
                </label>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-bold block" style={{ color: 'var(--text-secondary)' }}>
                      Publisher ID / Tempel Meta Tag AdSense (Deteksi Otomatis)
                    </label>
                    {extractAdsensePublisherId(siteForm.adsensePublisherId) && (
                      <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                        Kode Terdeteksi Otomatis
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={siteForm.adsensePublisherId}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const detected = extractAdsensePublisherId(raw);
                      if (detected) {
                        setSiteForm((prev) => ({
                          ...prev,
                          adsensePublisherId: detected,
                          adsTxtContent: syncAdsTxtWithPublisherId(prev.adsTxtContent || '', detected),
                        }));
                      } else {
                        setSiteForm((prev) => ({
                          ...prev,
                          adsensePublisherId: raw.trim(),
                        }));
                      }
                    }}
                    placeholder='<meta name="google-adsense-account" content="ca-pub-0000000000000000"> atau ca-pub-...'
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                  />
                  <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    Mendukung tempel langsung <code>&lt;meta name=&quot;google-adsense-account&quot; ...&gt;</code>, skrip AdSense, <code>pub-...</code>, atau <code>ca-pub-...</code>.
                  </p>
                </div>

                {/* Live Generated Meta Tag Preview */}
                {(() => {
                  const detectedPubId = extractAdsensePublisherId(siteForm.adsensePublisherId);
                  const metaHtml = buildAdsenseMetaTagHtml(detectedPubId);
                  if (!metaHtml) return null;
                  return (
                    <div className="surface-inset rounded-2xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                          Meta Tag AdSense Otomatis (Terpasang di &lt;head&gt;)
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopyText(metaHtml, 'Meta Tag AdSense Disalin')}
                          className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold"
                        >
                          Salin Meta Tag
                        </button>
                      </div>
                      <code className="block text-[11px] font-mono break-all select-all">
                        {metaHtml}
                      </code>
                    </div>
                  );
                })()}

                {/* Editable & Auto-Synced ads.txt */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Isi File <code>/ads.txt</code> (Otomatis Terisi &amp; Dapat Diedit)
                    </label>
                    <div className="flex items-center gap-2">
                      {extractAdsensePublisherId(siteForm.adsensePublisherId) && (
                        <button
                          type="button"
                          onClick={() => {
                            const pubId = extractAdsensePublisherId(siteForm.adsensePublisherId);
                            if (!pubId) return;
                            setSiteForm((prev) => ({
                              ...prev,
                              adsTxtContent: syncAdsTxtWithPublisherId(prev.adsTxtContent || '', pubId),
                            }));
                            onShowToast(
                              'ads.txt Disinkronkan',
                              `Baris ${buildDefaultAdsTxtLine(pubId)} siap disimpan.`
                            );
                          }}
                          className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold"
                        >
                          Sinkronkan Otomatis
                        </button>
                      )}
                      <a
                        href="/ads.txt"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-extrabold underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Buka /ads.txt ↗
                      </a>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={siteForm.adsTxtContent || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const detectedFromTxt = extractAdsensePublisherId(val);
                      setSiteForm((prev) => ({
                        ...prev,
                        adsTxtContent: val,
                        adsensePublisherId: prev.adsensePublisherId || detectedFromTxt,
                      }));
                    }}
                    placeholder="google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0"
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono leading-relaxed"
                  />
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Jika Anda menempel isi <code>ads.txt</code> di sini, Publisher ID &amp; meta tag di atas juga akan otomatis terisi.
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Terakhir disimpan: {siteSettings.updatedAt ? new Date(siteSettings.updatedAt).toLocaleString('id-ID') : 'Bawaan'}
                </span>
                <button
                  type="submit"
                  disabled={savingSeo}
                  className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                >
                  {savingSeo ? 'Menyimpan...' : 'Simpan Pengaturan SEO, Meta & ads.txt'}
                </button>
              </div>
            </section>
          </div>

          {/* AdSense Placements & Editable Demo/Live Ad Unit Codes */}
          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="fluid-h2 font-extrabold">
                  Pengaturan Letak Iklan &amp; Kode Unit AdSense
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Pilih posisi iklan yang ingin ditampilkan di aplikasi. Kode AdSense demo sudah terpasang siap pakai dan dapat langsung Anda edit atau ganti dengan kode unit iklan Google AdSense asli Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadDemoAdsenseSlots}
                className="btn-tactile min-h-0 px-3.5 py-2 rounded-xl text-[11px] font-extrabold shrink-0"
              >
                Muat Kode Demo Bawaan
              </button>
            </div>

            <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-extrabold">
                  Mode Pratinjau Iklan Demo (Editable oleh Admin)
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Saat aktif, posisi iklan yang dicentang menampilkan banner pratinjau AdSense Demo agar Anda dapat memeriksa tata letak. Matikan mode demo setelah mengisi Publisher ID &amp; Slot ID Google AdSense asli.
                </p>
              </div>
              <input
                type="checkbox"
                checked={siteForm.adsenseDemoMode !== false}
                onChange={(e) =>
                  setSiteForm((prev) => ({ ...prev, adsenseDemoMode: e.target.checked }))
                }
                className="w-5 h-5 accent-rose-600 rounded shrink-0"
              />
            </label>

            <div className="grid grid-cols-1 desk:grid-cols-2 gap-4">
              {ADSENSE_PLACEMENT_LIST.map((item) => {
                const enabled = Boolean(resolvedAdPlacements[item.key]);
                const slotCode = resolvedAdSlots[item.key] || '';
                const parsedSlot = parseAdsenseSlotSnippet(
                  slotCode,
                  siteForm.adsensePublisherId,
                  item.defaultFormat
                );

                return (
                  <div
                    key={item.key}
                    className="surface-inset rounded-2xl p-4 space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) =>
                              setSiteForm((prev) => ({
                                ...prev,
                                adsensePlacements: {
                                  ...resolveAdsensePlacements(prev.adsensePlacements),
                                  [item.key]: e.target.checked,
                                },
                              }))
                            }
                            className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold">{item.label}</p>
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {item.description}
                            </p>
                          </div>
                        </label>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                            !enabled
                              ? 'surface-card opacity-70'
                              : parsedSlot.isLiveReady && siteForm.adsenseEnabled && siteForm.adsenseDemoMode === false
                                ? 'pill-ok'
                                : 'pill-warn'
                          }`}
                        >
                          {!enabled
                            ? 'Nonaktif'
                            : parsedSlot.isLiveReady && siteForm.adsenseEnabled && siteForm.adsenseDemoMode === false
                              ? 'Live AdSense'
                              : 'Mode Demo'}
                        </span>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                            Kode Unit AdSense / Slot ID
                          </label>
                          <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            slot: {parsedSlot.slot} · {parsedSlot.format}
                          </span>
                        </div>
                        <textarea
                          rows={4}
                          value={slotCode}
                          onChange={(e) =>
                            setSiteForm((prev) => ({
                              ...prev,
                              adsenseSlots: {
                                ...resolveAdsenseSlots(prev.adsenseSlots),
                                [item.key]: e.target.value,
                              },
                            }))
                          }
                          placeholder={buildDemoAdsenseSnippet(item.defaultDemoSlot, item.defaultFormat)}
                          className="field-control w-full rounded-xl px-3 py-2 text-[11px] font-mono leading-relaxed"
                        />
                      </div>
                    </div>

                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      Tempel kode <code>&lt;ins class=&quot;adsbygoogle&quot; ...&gt;&lt;/ins&gt;</code> dari Google AdSense atau cukup masukkan angka <code>data-ad-slot</code>.
                    </p>
                  </div>
                );
              })}
            </div>

            <div
              className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t"
              style={{ borderColor: 'var(--border-control)' }}
            >
              <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {Object.values(resolvedAdPlacements).filter(Boolean).length} dari {ADSENSE_PLACEMENT_LIST.length} letak iklan aktif.
              </span>
              <button
                type="submit"
                disabled={savingSeo}
                className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
              >
                {savingSeo ? 'Menyimpan...' : 'Simpan Letak & Kode Iklan AdSense'}
              </button>
            </div>
          </section>

          {/* Inbound ("Reverse") Email Verification Configuration */}
          <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="fluid-h2 font-extrabold">
                  Verifikasi Email Arah Balik (Gratis Tanpa OTP)
                </h2>
                <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Digunakan untuk pendaftaran akun baru dan fitur Lupa Kata Sandi. Pengguna mengirim 1 email singkat ke alamat di bawah, lalu Cloudflare Email Worker memverifikasi otomatis di D1 tanpa biaya SMTP/OTP.
                </p>
              </div>
              <span className="pill-ok px-2.5 py-0.5 rounded-full text-[10px] font-extrabold">
                Cloudflare Email Worker Siap
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-bold block" style={{ color: 'var(--text-secondary)' }}>
                  Alamat Email Penerima Verifikasi
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={siteForm.inboundVerifyEmail || ''}
                    onChange={(e) =>
                      setSiteForm((prev) => ({
                        ...prev,
                        inboundVerifyEmail: e.target.value.trim().toLowerCase(),
                      }))
                    }
                    placeholder="verifikasi@nadidonor.my.id"
                    className="field-control flex-1 rounded-xl px-3.5 py-2 text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        siteForm.inboundVerifyEmail || 'verifikasi@nadidonor.my.id',
                        'Alamat Email Verifikasi Disalin'
                      )
                    }
                    className="btn-tactile min-h-0 px-3 py-2 rounded-xl text-xs font-extrabold shrink-0"
                  >
                    Salin
                  </button>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Bawaan: <code>verifikasi@nadidonor.my.id</code>. Alamat ini langsung muncul pada tombol Gmail Web, Outlook Web, Yahoo Mail, Aplikasi Email HP, dan QR Code verifikasi.
                </p>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 space-y-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold text-xs" style={{ color: 'var(--text-primary)' }}>
                    Cara Aktifkan di Dashboard Cloudflare (Gratis):
                  </p>
                  <div className="flex items-center gap-2.5">
                    <a
                      href="https://dash.cloudflare.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-extrabold underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Buka Cloudflare ↗
                    </a>
                    <a
                      href="https://developers.cloudflare.com/email-routing/email-workers/enable-email-workers/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold underline"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Panduan Resmi ↗
                    </a>
                  </div>
                </div>
                <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                  <li>
                    Buka domain Anda di{' '}
                    <a
                      href="https://dash.cloudflare.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Dashboard Cloudflare
                    </a>{' '}
                    → menu <strong>Email</strong> → <strong>Email Routing</strong> → klik <strong>Enable Email Routing</strong> (MX otomatis terpasang).
                  </li>
                  <li>
                    Buka tab <strong>Routing rules</strong> → <strong>Custom addresses</strong> → klik <strong>Create address</strong>.
                  </li>
                  <li>
                    Isi alamat <code>{siteForm.inboundVerifyEmail || 'verifikasi@nadidonor.my.id'}</code> → Action pilih <strong>Send to a Worker</strong> → pilih Worker <code>nadidonor</code> → <strong>Save</strong>.
                  </li>
                </ol>
              </div>
            </div>

            <div
              className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t"
              style={{ borderColor: 'var(--border-control)' }}
            >
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Mendukung PC (Gmail/Outlook/Yahoo Web + Scan QR HP) dan HP (aplikasi email bawaan).
              </span>
              <button
                type="submit"
                disabled={savingSeo}
                className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
              >
                {savingSeo ? 'Menyimpan...' : 'Simpan Pengaturan Email Verifikasi'}
              </button>
            </div>
          </section>
        </form>
      )}

      {/* Sub-tab: Direct Chat & WhatsApp Message Template Settings */}
      {subTab === 'chat' && (
        <form onSubmit={handleSaveChatSettings} className="space-y-5">
          <div className="grid grid-cols-1 desk:grid-cols-12 gap-5">
            <section className="desk:col-span-7 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="fluid-h2 font-extrabold">Pengaturan Obrolan &amp; Template Pesan WhatsApp</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Atur isi pesan otomatis saat menghubungi pendonor atau pencari donor lewat WhatsApp. URL di bawah otomatis disematkan di akhir setiap pesan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChatForm({ ...DEFAULT_CHAT_SETTINGS, chatFooterUrl: siteSettings.canonicalUrl || DEFAULT_CHAT_SETTINGS.chatFooterUrl })}
                  className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold"
                >
                  Reset Bawaan
                </button>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-extrabold">Aktifkan Obrolan Langsung Antar Akun Terdaftar</p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Jika aktif, akun terdaftar menampilkan pilihan Chat Langsung + WA. Nomor yang diinput tanpa akun hanya menampilkan tombol WA.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={chatForm.inAppChatEnabled !== false}
                    onChange={(e) =>
                      setChatForm((prev) => ({ ...prev, inAppChatEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-rose-600 rounded"
                  />
                  <span className="text-xs font-extrabold">
                    {chatForm.inAppChatEnabled !== false ? 'Aktif' : 'Nonaktif'}
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Jadwal Hapus Otomatis Default Obrolan &amp; Foto (Database)
                </label>
                <select
                  value={chatForm.defaultAutoDeleteHours ?? 168}
                  onChange={(e) => {
                    const parsed = parseChatAutoDeleteHours(e.target.value);
                    if (parsed !== null) {
                      setChatForm((prev) => ({ ...prev, defaultAutoDeleteHours: parsed }));
                    }
                  }}
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  {CHAT_AUTO_DELETE_OPTIONS.map((opt) => (
                    <option key={opt.hours} value={opt.hours}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Menjadi jadwal bawaan untuk percakapan baru. Pengguna tetap dapat mengatur jadwal hapus otomatis (24 Jam, 3 Hari, 7 Hari, 14 Hari, 30 Hari, atau Nonaktif) per obrolan, dan pesan beserta fotonya akan dihapus permanen dari database sesuai jadwal.
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  URL Wajib di Akhir Pesan WhatsApp &amp; Watermark Foto *
                </label>
                <input
                  type="url"
                  required
                  value={chatForm.chatFooterUrl}
                  onChange={(e) => setChatForm((prev) => ({ ...prev, chatFooterUrl: e.target.value }))}
                  placeholder="https://nadidonor.my.id"
                  className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                />
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Tautan ini selalu dipastikan tampil di bagian paling akhir pesan WhatsApp dan otomatis terpasang di watermark foto obrolan.
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  1. Template WA ke Pendonor (Direktori &amp; Kartu Digital)
                </label>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={chatForm.waDonorTemplate}
                  onChange={(e) => setChatForm((prev) => ({ ...prev, waDonorTemplate: e.target.value }))}
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                />
                <p className="text-[10px] mt-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                  Variabel: {'{{donorName}}'}, {'{{bloodType}}'}, {'{{city}}'}, {'{{siteUrl}}'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  2. Template WA Undangan Pendonor Cocok (dari Permintaan Darah)
                </label>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={chatForm.waRequestInviteTemplate}
                  onChange={(e) =>
                    setChatForm((prev) => ({ ...prev, waRequestInviteTemplate: e.target.value }))
                  }
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                />
                <p className="text-[10px] mt-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                  Variabel: {'{{donorName}}'}, {'{{bloodType}}'}, {'{{patientName}}'}, {'{{requestBloodType}}'}, {'{{component}}'}, {'{{hospital}}'}, {'{{ward}}'}, {'{{contactName}}'}, {'{{contactPhone}}'}, {'{{siteUrl}}'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  3. Template WA ke Pencari Donor (dari Bursa Darah)
                </label>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={chatForm.waSeekerTemplate}
                  onChange={(e) => setChatForm((prev) => ({ ...prev, waSeekerTemplate: e.target.value }))}
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                />
                <p className="text-[10px] mt-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                  Variabel: {'{{contactName}}'}, {'{{patientName}}'}, {'{{requestBloodType}}'}, {'{{component}}'}, {'{{hospital}}'}, {'{{ward}}'}, {'{{siteUrl}}'}
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Terakhir disimpan:{' '}
                  {chatSettings.updatedAt
                    ? new Date(chatSettings.updatedAt).toLocaleString('id-ID')
                    : 'Bawaan'}
                </span>
                <button
                  type="submit"
                  disabled={savingChat}
                  className="btn-cta px-5 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                >
                  {savingChat ? 'Menyimpan...' : 'Simpan Pengaturan Obrolan & WA'}
                </button>
              </div>
            </section>

            {/* Right Column: Chat Cleanup / D1 Media Controls + WhatsApp Preview */}
            <div className="desk:col-span-5 space-y-5">
              <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="fluid-h2 font-extrabold">Pembersihan Pesan &amp; Media Chat (D1)</h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Kelola ruang penyimpanan Cloudflare D1 dengan membersihkan pesan kedaluwarsa atau menghapus seluruh isi obrolan beserta foto media pengguna secara permanen.
                  </p>
                </div>

                <div className="surface-inset rounded-2xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>Foto Obrolan Tersimpan (D1)</span>
                    <span className="font-extrabold">{chatPhotosCount} berkas</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>Batas Hapus Otomatis Default</span>
                    <span className="font-extrabold">
                      {CHAT_AUTO_DELETE_OPTIONS.find(
                        (o) => o.hours === (chatForm.defaultAutoDeleteHours ?? 168)
                      )?.label || '7 Hari'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void handlePruneExpiredChats()}
                    disabled={pruningExpiredChats || clearingAllChats}
                    className="w-full btn-tactile px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
                  >
                    {pruningExpiredChats
                      ? 'Membersihkan Pesan Kedaluwarsa...'
                      : 'Bersihkan Pesan & Foto Kedaluwarsa Sekarang'}
                  </button>

                  <div
                    className="rounded-2xl p-3.5 border space-y-2.5"
                    style={{
                      borderColor: 'rgba(225, 29, 72, 0.35)',
                      background: 'rgba(225, 29, 72, 0.06)',
                    }}
                  >
                    <div>
                      <p className="text-xs font-extrabold text-rose-600 dark:text-rose-400">
                        Bersihkan Semua Isi Pesan &amp; Media Chat Pengguna
                      </p>
                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        Menghapus permanen seluruh riwayat percakapan, pesan teks, dan semua foto chat (<code>chat_photo</code>) dari database Cloudflare D1.
                      </p>
                    </div>

                    {!confirmClearAllChats ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAllChats(true)}
                        disabled={clearingAllChats}
                        className="w-full px-4 py-2 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white transition disabled:opacity-60"
                      >
                        Bersihkan Semua Pesan &amp; Media Chat
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                          Konfirmasi: Tindakan ini permanen dan menghapus seluruh chat + foto di D1. Lanjutkan?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleClearAllChats()}
                            disabled={clearingAllChats}
                            className="flex-1 px-3 py-2 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
                          >
                            {clearingAllChats ? 'Menghapus...' : 'Ya, Hapus Semua Permanen'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearAllChats(false)}
                            disabled={clearingAllChats}
                            className="px-3 py-2 rounded-xl text-xs font-extrabold btn-tactile"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                <h3 className="fluid-h2 font-extrabold">Pratinjau Pesan WhatsApp</h3>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Contoh tampilan pesan otomatis yang akan muncul di WhatsApp pengguna, dengan tautan URL di bagian akhir:
                </p>

              <div className="space-y-3">
                <div className="surface-inset rounded-2xl p-3.5 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    Pratinjau: Chat WA Pendonor (Direktori)
                  </span>
                  <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">
                    {renderChatTemplate(
                      chatForm.waDonorTemplate,
                      {
                        donorName: 'Budi Santoso',
                        bloodType: 'O+',
                        city: 'Kab. Landak',
                      },
                      resolveChatFooterUrl(chatForm, siteSettings)
                    )}
                  </p>
                </div>

                <div className="surface-inset rounded-2xl p-3.5 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    Pratinjau: Undangan Pendonor Cocok
                  </span>
                  <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">
                    {renderChatTemplate(
                      chatForm.waRequestInviteTemplate,
                      {
                        donorName: 'Budi Santoso',
                        bloodType: 'O+',
                        patientName: 'Tn. Yohanes',
                        requestBloodType: 'O+',
                        component: 'PRC',
                        hospital: 'RSUD Landak',
                        ward: 'IGD / Bed 02',
                        contactName: 'Ibu Marta',
                        contactPhone: '081345990121',
                      },
                      resolveChatFooterUrl(chatForm, siteSettings)
                    )}
                  </p>
                </div>

                <div className="surface-inset rounded-2xl p-3.5 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    Pratinjau: Chat WA ke Pencari Donor
                  </span>
                  <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">
                    {renderChatTemplate(
                      chatForm.waSeekerTemplate,
                      {
                        contactName: 'Ibu Marta',
                        patientName: 'Tn. Yohanes',
                        requestBloodType: 'O+',
                        component: 'PRC',
                        hospital: 'RSUD Landak',
                        ward: 'IGD / Bed 02',
                      },
                      resolveChatFooterUrl(chatForm, siteSettings)
                    )}
                  </p>
                </div>
              </div>
              </section>
            </div>
          </div>
        </form>
      )}

      {/* Sub-tab 4: Integrations, Media Assets & Audit Log */}
      {subTab === 'integrations' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 desk:grid-cols-12 gap-5">
            <section className="desk:col-span-5 surface-card rounded-3xl p-5 sm:p-6 space-y-3">
              <h2 className="fluid-h2 font-extrabold">Konsol, URI &amp; Integrasi</h2>
              <div className="space-y-2.5 text-xs">
                <div className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <span className="font-bold">Database &amp; Penyimpanan Media</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      d1Active ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {d1Active ? 'Terhubung' : 'Mode Memori'}
                  </span>
                </div>
                <div className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <span className="font-bold">Google OAuth 2.0</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      authConfig.googleConfigured ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {authConfig.googleConfigured ? 'Terhubung' : 'Belum Diset'}
                  </span>
                </div>
                <div className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <span className="font-bold">GarisKode QR API</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      authConfig.qrConfigured ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {authConfig.qrConfigured ? 'Aktif (API)' : 'Fallback SVG'}
                  </span>
                </div>
                <div className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <span className="font-bold">Cloudflare Turnstile (Opsional)</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      authConfig.turnstileEnforced ? 'pill-ok' : 'surface-card'
                    }`}
                  >
                    {authConfig.turnstileEnforced ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold">1. Google Cloud Console (OAuth URI)</p>
                  <a
                    href="https://console.cloud.google.com/apis/credentials"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-extrabold underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Google Credentials ↗
                  </a>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-bold block" style={{ color: 'var(--text-muted)' }}>
                    Authorized JavaScript Origin:
                  </span>
                  <code className="block text-[11px] break-all font-mono" style={{ color: 'var(--text-secondary)' }}>
                    {currentOrigin}
                  </code>
                  <span className="text-[10px] font-bold block pt-1" style={{ color: 'var(--text-muted)' }}>
                    Authorized Redirect URI:
                  </span>
                  <code className="block text-[11px] break-all font-mono" style={{ color: 'var(--text-secondary)' }}>
                    {googleCallbackHere}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onCopyText(currentOrigin, 'Origin URL Disalin')}
                    className="btn-tactile min-h-0 px-3 py-1 rounded-lg text-[11px] font-extrabold"
                  >
                    Salin Origin
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(googleCallbackHere, 'Callback Google Disalin')}
                    className="btn-tactile min-h-0 px-3 py-1 rounded-lg text-[11px] font-extrabold"
                  >
                    Salin Redirect URI
                  </button>
                  <a
                    href="https://console.cloud.google.com/apis/consent"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-tactile min-h-0 px-3 py-1 rounded-lg text-[11px] font-extrabold"
                  >
                    Consent Screen ↗
                  </a>
                </div>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold">2. Konsol GarisKode QR API</p>
                  <a
                    href="https://gariskode.my.id"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-extrabold underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Buka GarisKode ↗
                  </a>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Tambahkan secret <code>GARISKODE_API_KEY</code> agar kartu digital memakai QR PNG GarisKode melalui proxy <code>/api/qr</code>.
                </p>
              </div>
            </section>

            <section className="desk:col-span-7 surface-card rounded-3xl p-5 sm:p-6">
              <h2 className="fluid-h2 font-extrabold mb-3">
                Media Foto Tersimpan ({mediaAssets.length})
              </h2>
              {mediaAssets.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Belum ada foto profil atau lampiran permintaan darah yang diunggah.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[390px] overflow-y-auto pr-1">
                  {mediaAssets.map((m) => (
                    <div key={m.id} className="surface-inset rounded-2xl p-3 flex items-center gap-3">
                      <img
                        src={m.url}
                        alt={m.filename}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 border"
                        style={{ borderColor: 'var(--border-control)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold truncate">{m.filename}</p>
                        <p className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {m.purpose} · {Math.max(1, Math.round(m.byteSize / 1024))} KB
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <a
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] font-extrabold underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            Buka
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMedia(m.id)}
                            className="text-[10px] font-extrabold"
                            style={{ color: 'var(--crit-text)' }}
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="surface-card rounded-3xl p-5 sm:p-6">
            <h2 className="fluid-h2 font-extrabold mb-3">Log Aktivitas &amp; Keamanan ({auditLogs.length})</h2>
            <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
              {auditLogs.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Belum ada log aktivitas tercatat.
                </p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="surface-inset rounded-2xl p-3 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold">
                        {log.actorName} ·{' '}
                        <span style={{ color: 'var(--accent)' }}>{log.action}</span>
                      </span>
                      <span className="text-[10px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {new Date(log.timestamp).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {log.detail}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
