import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_REQUESTS, DEFAULT_SITE_SETTINGS } from '../constants/nadidonor';
import type {
  AuditLogEntry,
  AuthConfig,
  AuthUser,
  BloodRequest,
  BloodStockItem,
  BloodType,
  MediaAssetSummary,
  SiteSettings,
  TabId,
  UrgencyLevel,
} from '../types/nadidonor';

interface AdminPanelViewProps {
  currentUser: AuthUser | null;
  authConfig: AuthConfig;
  requests: BloodRequest[];
  stockData: BloodStockItem[];
  siteSettings: SiteSettings;
  onSiteSettingsUpdated: (settings: SiteSettings) => void;
  onSwitchTab: (tab: TabId) => void;
  onCopyText: (text: string, title: string) => void;
  onRefreshPlatformData: () => Promise<void>;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

type AdminSubTab = 'users' | 'moderation' | 'seo' | 'integrations';

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  authConfig,
  requests,
  stockData,
  siteSettings,
  onSiteSettingsUpdated,
  onSwitchTab,
  onCopyText,
  onRefreshPlatformData,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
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

  useEffect(() => {
    setSiteForm(siteSettings);
  }, [siteSettings]);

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

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      void loadOverview();
    }
  }, [currentUser?.role, loadOverview]);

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
        <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 sm:grid-cols-4 gap-1 mt-5">
          {[
            { id: 'users' as const, label: 'Pengguna & Akses' },
            { id: 'moderation' as const, label: 'Stok & Moderasi' },
            { id: 'seo' as const, label: 'SEO, AdSense & Situs' },
            { id: 'integrations' as const, label: 'Integrasi, Media & Audit' },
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

      {/* Sub-tab 3: SEO, Search Engine Verification & Google AdSense */}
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
                  <h2 className="fluid-h2 font-extrabold">Google AdSense</h2>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${siteForm.adsenseEnabled ? 'pill-ok' : 'surface-inset'}`}>
                    {siteForm.adsenseEnabled ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Aktifkan Auto Ads &amp; verifikasi meta <code>google-adsense-account</code> dengan Publisher ID resmi Anda.
                </p>

                <label className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-extrabold">Aktifkan Skrip Google AdSense</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Memuat <code>adsbygoogle.js</code> dan tag verifikasi Publisher ID secara aman.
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
                  <label className="text-xs font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Publisher ID AdSense (Format: ca-pub-XXXXXXXXXXXXXXXX)
                  </label>
                  <input
                    type="text"
                    value={siteForm.adsensePublisherId}
                    onChange={(e) =>
                      setSiteForm((prev) => ({ ...prev, adsensePublisherId: e.target.value.trim() }))
                    }
                    placeholder="ca-pub-0000000000000000"
                    className="field-control w-full rounded-xl px-3.5 py-2 text-xs font-mono"
                  />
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
                  {savingSeo ? 'Menyimpan...' : 'Simpan Pengaturan SEO & AdSense'}
                </button>
              </div>
            </section>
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
