import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuditLogEntry,
  AuthConfig,
  AuthUser,
  BloodRequest,
  BloodStockItem,
  BloodType,
  MediaAssetSummary,
  TabId,
  UrgencyLevel,
} from '../types/nadidonor';

interface AdminPanelViewProps {
  currentUser: AuthUser | null;
  authConfig: AuthConfig;
  requests: BloodRequest[];
  stockData: BloodStockItem[];
  onSwitchTab: (tab: TabId) => void;
  onCopyText: (text: string, title: string) => void;
  onRefreshPlatformData: () => Promise<void>;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

type AdminSubTab = 'users' | 'moderation' | 'integrations';

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  authConfig,
  requests,
  stockData,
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
          Anda harus masuk menggunakan akun Administrator untuk mengelola pengguna, media Cloudflare D1, serta moderasi stok &amp; permintaan darah.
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
              Kelola pengguna Google/Email, penyimpanan Cloudflare D1 &amp; media foto, serta moderasi permintaan darah darurat.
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
              Foto &amp; Media D1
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
        <div className="surface-inset p-1 rounded-2xl grid grid-cols-3 gap-1 mt-5">
          {[
            { id: 'users' as const, label: 'Pengguna & Akses' },
            { id: 'moderation' as const, label: 'Stok & Moderasi' },
            { id: 'integrations' as const, label: 'Cloudflare D1, Media & Audit' },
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
            <h2 className="fluid-h2 font-extrabold">Moderasi Permintaan Darah ({requests.length})</h2>
            {requests.map((r) => (
              <div
                key={r.id}
                className="surface-inset rounded-2xl p-4 flex flex-col desk:flex-row desk:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                      {r.bloodType} · {r.component}
                    </span>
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
            ))}
          </section>
        </div>
      )}

      {/* Sub-tab 3: Cloudflare D1, Google OAuth, GarisKode QR, Media Assets & Audit Log */}
      {subTab === 'integrations' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 desk:grid-cols-12 gap-5">
            <section className="desk:col-span-5 surface-card rounded-3xl p-5 sm:p-6 space-y-3">
              <h2 className="fluid-h2 font-extrabold">Konsol, URI &amp; Integrasi</h2>
              <div className="space-y-2.5 text-xs">
                <div className="surface-inset rounded-2xl p-3 flex items-center justify-between gap-2">
                  <span className="font-bold">Cloudflare D1 Database &amp; Media</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      d1Active ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {d1Active ? 'Terhubung D1' : 'Fallback Lokal'}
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
                  <p className="text-[11px] font-extrabold">1. Konsol Cloudflare (D1 &amp; Turnstile)</p>
                  <a
                    href="https://dash.cloudflare.com/?to=/:account/workers-and-pages/d1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-extrabold underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Buka Cloudflare D1 ↗
                  </a>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Isi di Settings &gt; Secrets: <code>CLOUDFLARE_ACCOUNT_ID</code>, <code>CLOUDFLARE_D1_DATABASE_ID</code>, dan <code>CLOUDFLARE_API_TOKEN</code>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://dash.cloudflare.com/profile/api-tokens"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-tactile min-h-0 px-3 py-1 rounded-lg text-[11px] font-extrabold"
                  >
                    Buat API Token ↗
                  </a>
                  <a
                    href="https://dash.cloudflare.com/?to=/:account/turnstile"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-tactile min-h-0 px-3 py-1 rounded-lg text-[11px] font-extrabold"
                  >
                    Turnstile Widget ↗
                  </a>
                </div>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold">2. Google Cloud Console (OAuth URI)</p>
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
                  <p className="text-[11px] font-extrabold">3. Konsol GarisKode QR API</p>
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
                  Tambahkan secret <code>GARISKODE_API_KEY</code> di Settings &gt; Secrets agar kartu digital memakai QR PNG GarisKode melalui proxy <code>/api/qr</code>.
                </p>
              </div>
            </section>

            <section className="desk:col-span-7 surface-card rounded-3xl p-5 sm:p-6">
              <h2 className="fluid-h2 font-extrabold mb-3">
                Media Foto Tersimpan ({mediaAssets.length})
              </h2>
              {mediaAssets.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Belum ada foto profil atau lampiran permintaan darah yang diunggah ke penyimpanan D1.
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
