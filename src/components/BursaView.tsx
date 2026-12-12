import React, { useMemo, useState } from 'react';
import { BLOOD_TYPES, COMPONENT_NAMES, DEFAULT_REQUESTS } from '../constants/nadidonor';
import type {
  AuthUser,
  BloodComponent,
  BloodRequest,
  BloodStockItem,
  BloodType,
  ChatSettings,
  Donor,
  SiteSettings,
  TabId,
  UrgencyLevel,
} from '../types/nadidonor';
import type { StartChatPayload } from '../hooks/useDirectChat';
import { calculateEligibility, findCompatibleDonors } from '../utils/medical';
import { buildSeekerWaLink, ensureMessageEndsWithUrl, resolveChatFooterUrl } from '../utils/whatsappChat';

interface BursaViewProps {
  stockData: BloodStockItem[];
  showStockMonitor?: boolean;
  onUpdateStock: (bloodType: BloodType, delta: number) => void;
  requests: BloodRequest[];
  donors: Donor[];
  filterBloodType: BloodType | 'ALL';
  onSetFilterBloodType: (bt: BloodType | 'ALL') => void;
  filterUrgency: UrgencyLevel | 'ALL';
  onSetFilterUrgency: (urg: UrgencyLevel | 'ALL') => void;
  highlightedRequestId: string;
  onSwitchTab: (tab: TabId) => void;
  onOpenHelpModal: (reqId: string) => void;
  onOpenMatchModal: (reqId: string) => void;
  onOpenPosterModal: (req: BloodRequest) => void;
  onDeleteRequest: (reqId: string) => void;
  onClearDemoRequests?: () => Promise<void>;
  isAdmin?: boolean;
  onCopyText: (text: string, title: string) => void;
  currentUser: AuthUser | null;
  chatSettings: ChatSettings;
  siteSettings: SiteSettings;
  onStartDirectChat: (payload: StartChatPayload) => void;
}

type SortOption = 'urgency' | 'newest' | 'remaining';

export const BursaView: React.FC<BursaViewProps> = ({
  stockData,
  showStockMonitor = true,
  onUpdateStock,
  requests,
  donors,
  filterBloodType,
  onSetFilterBloodType,
  filterUrgency,
  onSetFilterUrgency,
  highlightedRequestId,
  onSwitchTab,
  onOpenHelpModal,
  onOpenMatchModal,
  onOpenPosterModal,
  onDeleteRequest,
  onClearDemoRequests,
  isAdmin = false,
  onCopyText,
  currentUser,
  chatSettings,
  siteSettings,
  onStartDirectChat,
}) => {
  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [componentFilter, setComponentFilter] = useState<BloodComponent | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('urgency');
  const [hideFulfilled, setHideFulfilled] = useState(false);
  const [editingStock, setEditingStock] = useState(false);
  const [expandedPledgeIds, setExpandedPledgeIds] = useState<Record<string, boolean>>({});
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);

  const demoRequestIds = useMemo(() => new Set(DEFAULT_REQUESTS.map((r) => r.id)), []);
  const demoRequestsCount = useMemo(
    () => requests.filter((r) => demoRequestIds.has(r.id)).length,
    [requests, demoRequestIds]
  );

  // Compute open bag demand per blood type from active requests
  const openDemandByBlood = useMemo(() => {
    const map: Partial<Record<BloodType, number>> = {};
    requests.forEach((r) => {
      const rem = Math.max(0, r.bagsNeeded - r.bagsFulfilled);
      if (rem > 0) {
        map[r.bloodType] = (map[r.bloodType] || 0) + rem;
      }
    });
    return map;
  }, [requests]);

  const availableCities = useMemo(() => {
    const set = new Set<string>();
    requests.forEach((r) => {
      if (r.city?.trim()) set.add(r.city.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = requests.filter((r) => {
      if (hideFulfilled && r.bagsFulfilled >= r.bagsNeeded) return false;
      if (filterBloodType !== 'ALL' && r.bloodType !== filterBloodType) return false;
      if (filterUrgency !== 'ALL' && r.urgency !== filterUrgency) return false;
      if (componentFilter !== 'ALL' && r.component !== componentFilter) return false;
      if (cityFilter !== 'ALL' && (r.city || '').trim().toLowerCase() !== cityFilter.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${r.patientName} ${r.hospital} ${r.city} ${r.diagnosis} ${r.ward} ${r.mrn} ${r.doctor}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const urgencyWeight: Record<UrgencyLevel, number> = { cito: 0, mendesak: 1, terjadwal: 2 };
    return [...list].sort((a, b) => {
      const aDone = a.bagsFulfilled >= a.bagsNeeded;
      const bDone = b.bagsFulfilled >= b.bagsNeeded;
      if (aDone !== bDone) return aDone ? 1 : -1;

      if (sortBy === 'urgency') {
        if (urgencyWeight[a.urgency] !== urgencyWeight[b.urgency]) {
          return urgencyWeight[a.urgency] - urgencyWeight[b.urgency];
        }
        return (b.bagsNeeded - b.bagsFulfilled) - (a.bagsNeeded - a.bagsFulfilled);
      }
      if (sortBy === 'remaining') {
        return (b.bagsNeeded - b.bagsFulfilled) - (a.bagsNeeded - a.bagsFulfilled);
      }
      return 0; // newest keeps insertion order
    });
  }, [requests, hideFulfilled, filterBloodType, filterUrgency, componentFilter, cityFilter, search, sortBy]);

  const totalOpenBags = useMemo(
    () => requests.reduce((sum, r) => sum + Math.max(0, r.bagsNeeded - r.bagsFulfilled), 0),
    [requests]
  );

  const openRequestsCount = useMemo(
    () => requests.filter((r) => r.bagsFulfilled < r.bagsNeeded).length,
    [requests]
  );

  const citoRequestsCount = useMemo(
    () => requests.filter((r) => r.bagsFulfilled < r.bagsNeeded && r.urgency === 'cito').length,
    [requests]
  );

  const donorReadinessByBlood = useMemo(() => {
    const ready: Partial<Record<BloodType, number>> = {};
    const total: Partial<Record<BloodType, number>> = {};
    donors.forEach((d) => {
      total[d.bloodType] = (total[d.bloodType] || 0) + 1;
      if (calculateEligibility(d.lastDonorDate, d.donorAvailable).eligible) {
        ready[d.bloodType] = (ready[d.bloodType] || 0) + 1;
      }
    });
    return { ready, total };
  }, [donors]);

  const eligibleDonorCount = useMemo(
    () =>
      donors.filter((d) => calculateEligibility(d.lastDonorDate, d.donorAvailable).eligible).length,
    [donors]
  );

  const shareBroadcastWA = (req: BloodRequest) => {
    const remaining = Math.max(0, req.bagsNeeded - req.bagsFulfilled);
    const footerUrl = resolveChatFooterUrl(chatSettings, siteSettings);
    const rawMsg = `*[BUTUH DONOR DARAH DARURAT - NADIDONOR]*
Pasien: ${req.patientName} (${req.patientAge} thn)
Golongan Darah: *${req.bloodType}* (${COMPONENT_NAMES[req.component] || req.component})
Kebutuhan: *${remaining} Kantong*
Lokasi RS: ${req.hospital} - ${req.ward} (${req.city})
No. RM: ${req.mrn}
Narahubung Keluarga: ${req.contactName} (${req.contactPhone})
Catatan: ${req.notes || '-'}

Mohon bantu sebarkan atau hubungi narahubung di atas. Terima kasih.`;
    onCopyText(ensureMessageEndsWithUrl(rawMsg, footerUrl), 'Format Broadcast WA Disalin');
  };

  const togglePledgeExpand = (reqId: string) => {
    setExpandedPledgeIds((prev) => ({ ...prev, [reqId]: !prev[reqId] }));
  };

  const urgencyChips: { id: UrgencyLevel | 'ALL'; label: string }[] = [
    { id: 'ALL', label: 'Semua Permintaan' },
    { id: 'cito', label: 'Cito / Darurat (<2 Jam)' },
    { id: 'mendesak', label: 'Mendesak (<12 Jam)' },
    { id: 'terjadwal', label: 'Terjadwal' },
  ];

  return (
    <section className="space-y-4 sm:space-y-5">
      {/* Command & Interactive Stock OR Donor Readiness Strip */}
      <div className="surface-card rounded-3xl p-4 sm:p-5">
        <div className="flex flex-col desk:flex-row desk:items-center justify-between gap-3 mb-3.5">
          <div>
            <h1 className="fluid-h1 font-extrabold">
              {showStockMonitor
                ? 'Monitor Stok & Bursa Kebutuhan Darah'
                : 'Bursa Kebutuhan Darah & Kesiapan Pendonor'}
            </h1>
            <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Klik kartu golongan darah untuk memfilter permintaan pasien secara instan ·{' '}
              <span className="font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                {totalOpenBags} kantong
              </span>{' '}
              dibutuhkan ·{' '}
              <span className="font-bold tabular-nums">{eligibleDonorCount} pendonor</span> siap donor
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && demoRequestsCount > 0 && onClearDemoRequests && (
              confirmClearDemo ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingDemo}
                    onClick={async () => {
                      setClearingDemo(true);
                      try {
                        await onClearDemoRequests();
                        setConfirmClearDemo(false);
                      } finally {
                        setClearingDemo(false);
                      }
                    }}
                    className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-cta whitespace-nowrap disabled:opacity-60"
                  >
                    {clearingDemo ? 'Menghapus...' : `Ya, Hapus ${demoRequestsCount} Demo`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearDemo(false)}
                    className="px-3 py-2.5 rounded-xl text-xs font-bold btn-tactile whitespace-nowrap"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearDemo(true)}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold pill-crit whitespace-nowrap"
                >
                  Hapus Permintaan Demo ({demoRequestsCount})
                </button>
              )
            )}
            {showStockMonitor ? (
              <button
                type="button"
                onClick={() => setEditingStock((v) => !v)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
              >
                {editingStock ? 'Selesai Atur Stok' : 'Sesuaikan Stok'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSwitchTab('donasi')}
                className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
              >
                Dukung Donasi
              </button>
            )}
            <button
              type="button"
              onClick={() => onSwitchTab('acara')}
              className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
            >
              Aksi Donor
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('request')}
              className="px-4 py-2.5 rounded-xl text-xs font-extrabold btn-cta whitespace-nowrap"
            >
              + Request Darah
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('daftar')}
              className="px-4 py-2.5 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
            >
              Daftar Pendonor
            </button>
          </div>
        </div>

        {showStockMonitor ? (
          /* Interactive Blood Type Stock Strip */
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 sm:gap-2.5">
            {stockData.map((item) => {
              const isCrit = item.bags < Math.ceil(item.target * 0.45);
              const pct = Math.min(100, Math.round((item.bags / item.target) * 100));
              const isSelected = filterBloodType === item.type;
              const demand = openDemandByBlood[item.type] || 0;

              return (
                <div
                  key={item.type}
                  className={`rounded-2xl p-2.5 sm:p-3 transition flex flex-col justify-between ${
                    isSelected ? 'btn-cta' : 'surface-inset'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSetFilterBloodType(isSelected ? 'ALL' : item.type)}
                    className="text-left w-full focus:outline-none"
                    title={`Filter permintaan golongan ${item.type}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="text-sm sm:text-base font-extrabold tabular-nums"
                        style={!isSelected && isCrit ? { color: 'var(--accent)' } : undefined}
                      >
                        {item.type}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                          isSelected ? 'bg-white/20 text-white' : isCrit ? 'pill-crit' : 'pill-ok'
                        }`}
                      >
                        {isCrit ? 'KRITIS' : 'AMAN'}
                      </span>
                    </div>
                    <div className="mt-2">
                      <div className="flex items-baseline justify-between">
                        <span className="text-base sm:text-lg font-extrabold tabular-nums">{item.bags}</span>
                        <span className="text-[9px] opacity-75">
                          {demand > 0 ? `butuh ${demand}` : 'ktg'}
                        </span>
                      </div>
                      <div
                        className="w-full h-1.5 rounded-full mt-1 overflow-hidden"
                        style={{
                          background: isSelected ? 'rgba(255,255,255,0.28)' : 'rgba(148,163,184,0.25)',
                        }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            background: isSelected ? '#ffffff' : isCrit ? 'var(--accent)' : '#10b981',
                          }}
                        />
                      </div>
                    </div>
                  </button>

                  {editingStock && (
                    <div className="flex items-center justify-between gap-1 mt-2 pt-1.5 border-t border-slate-400/20">
                      <button
                        type="button"
                        onClick={() => onUpdateStock(item.type, -1)}
                        className="w-6 h-6 rounded-lg text-xs font-extrabold flex items-center justify-center bg-black/10 hover:bg-black/20"
                        aria-label={`Kurangi stok ${item.type}`}
                      >
                        -
                      </button>
                      <span className="text-[10px] font-bold tabular-nums opacity-80">/{item.target}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateStock(item.type, 1)}
                        className="w-6 h-6 rounded-lg text-xs font-extrabold flex items-center justify-center bg-black/10 hover:bg-black/20"
                        aria-label={`Tambah stok ${item.type}`}
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* Replacement Panel when Stock Monitor is Hidden: Live Community Readiness & Demand */
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider block" style={{ color: 'var(--text-muted)' }}>
                    Permintaan Terbuka
                  </span>
                  <span className="text-lg font-extrabold tabular-nums">
                    {openRequestsCount} Kasus
                  </span>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold tabular-nums ${citoRequestsCount > 0 ? 'pill-crit' : 'pill-ok'}`}>
                  {citoRequestsCount > 0 ? `${citoRequestsCount} CITO` : 'Terkendali'}
                </span>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider block" style={{ color: 'var(--text-muted)' }}>
                    Total Kebutuhan Pasien
                  </span>
                  <span className="text-lg font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                    {totalOpenBags} Kantong
                  </span>
                </div>
                <span className="surface-card px-2.5 py-1 rounded-full text-[10px] font-bold">
                  Aktif
                </span>
              </div>

              <div className="surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider block" style={{ color: 'var(--text-muted)' }}>
                    Pendonor Komunitas Siap
                  </span>
                  <span className="text-lg font-extrabold tabular-nums">
                    {eligibleDonorCount} / {donors.length} Orang
                  </span>
                </div>
                <span className="pill-ok px-2.5 py-1 rounded-full text-[10px] font-extrabold">
                  Siap Bantu
                </span>
              </div>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 sm:gap-2.5">
              {BLOOD_TYPES.map((bt) => {
                const isSelected = filterBloodType === bt;
                const readyCount = donorReadinessByBlood.ready[bt] || 0;
                const totalCount = donorReadinessByBlood.total[bt] || 0;
                const demand = openDemandByBlood[bt] || 0;
                const needsAttention = demand > 0 && readyCount === 0;

                return (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => onSetFilterBloodType(isSelected ? 'ALL' : bt)}
                    className={`rounded-2xl p-2.5 sm:p-3 text-left transition flex flex-col justify-between focus:outline-none ${
                      isSelected ? 'btn-cta' : 'surface-inset'
                    }`}
                    title={`Filter permintaan golongan ${bt}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="text-sm sm:text-base font-extrabold tabular-nums"
                        style={!isSelected && needsAttention ? { color: 'var(--accent)' } : undefined}
                      >
                        {bt}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : needsAttention
                              ? 'pill-crit'
                              : demand > 0
                                ? 'pill-warn'
                                : readyCount > 0
                                  ? 'pill-ok'
                                  : 'surface-card'
                        }`}
                      >
                        {demand > 0 ? `BUTUH ${demand}` : readyCount > 0 ? 'SIAP' : 'PANTAU'}
                      </span>
                    </div>
                    <div className="mt-2">
                      <div className="flex items-baseline justify-between">
                        <span className="text-base sm:text-lg font-extrabold tabular-nums">{readyCount}</span>
                        <span className="text-[9px] opacity-75">siap/{totalCount}</span>
                      </div>
                      <p className="text-[9px] font-bold opacity-80 truncate mt-0.5">
                        {demand > 0 ? `${demand} ktg diminta` : 'Pendonor aktif'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Filter & Search Controls */}
      <div className="surface-card rounded-3xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col desk:flex-row gap-2.5">
          <div className="relative flex-1">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari rumah sakit, kota, diagnosis, No. RM, atau nama pasien..."
              className="w-full rounded-xl pl-9 pr-3.5 py-2 text-xs sm:text-sm field-control"
            />
            <svg
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="rounded-xl px-3 py-2 text-xs font-bold field-control flex-1 sm:w-40"
              aria-label="Filter Wilayah Kota"
            >
              <option value="ALL">Semua Wilayah</option>
              {availableCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={componentFilter}
              onChange={(e) => setComponentFilter(e.target.value as BloodComponent | 'ALL')}
              className="rounded-xl px-3 py-2 text-xs font-bold field-control flex-1 sm:w-44"
              aria-label="Filter Komponen Darah"
            >
              <option value="ALL">Semua Komponen</option>
              <option value="PRC">PRC (Sel Darah Merah)</option>
              <option value="WB">WB (Whole Blood)</option>
              <option value="TC">TC (Trombosit)</option>
              <option value="FFP">FFP (Plasma)</option>
              <option value="Cryo">Cryoprecipitate</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-xl px-3 py-2 text-xs font-bold field-control flex-1 sm:w-44"
              aria-label="Urutkan Permintaan"
            >
              <option value="urgency">Prioritas Urgensi</option>
              <option value="remaining">Sisa Kantong Terbanyak</option>
              <option value="newest">Terbaru Ditambahkan</option>
            </select>
            {filterBloodType !== 'ALL' && (
              <button
                type="button"
                onClick={() => onSetFilterBloodType('ALL')}
                className="px-3 py-2 rounded-xl text-xs font-extrabold pill-crit shrink-0 whitespace-nowrap min-h-[44px]"
              >
                Gol. {filterBloodType} ✕
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Urgency Filter Chips + Hide Fulfilled Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
            role="group"
            aria-label="Filter Tingkat Urgensi"
          >
            {urgencyChips.map((chip) => {
              const active = filterUrgency === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => onSetFilterUrgency(chip.id)}
                  className="whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition min-h-[36px] shrink-0"
                  style={
                    active
                      ? {
                          background: 'var(--accent)',
                          color: '#ffffff',
                          boxShadow: 'var(--shadow-cta)',
                        }
                      : {
                          background: 'var(--surface-inset)',
                          color: 'var(--text-secondary)',
                          boxShadow: 'none',
                        }
                  }
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer select-none px-2 py-1" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={hideFulfilled}
              onChange={(e) => setHideFulfilled(e.target.checked)}
              className="w-4 h-4 accent-rose-600 rounded"
            />
            <span>Sembunyikan terpenuhi</span>
          </label>
        </div>
      </div>

      {/* Live Request Cards Feed */}
      {filteredRequests.length === 0 ? (
        <div className="surface-card rounded-3xl p-8 text-center space-y-3">
          <p className="text-sm sm:text-base font-extrabold">
            {requests.length === 0
              ? 'Belum ada permintaan darah aktif saat ini.'
              : 'Tidak ada permintaan darah yang sesuai filter saat ini.'}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {requests.length === 0
              ? 'Klik tombol di bawah untuk mempublikasikan kebutuhan darah darurat pertama.'
              : 'Coba ubah filter golongan darah, komponen, atau urgensi di atas.'}
          </p>
          {requests.length === 0 ? (
            <button
              type="button"
              onClick={() => onSwitchTab('request')}
              className="px-4 py-2 rounded-xl text-xs font-extrabold btn-cta"
            >
              + Buat Request Darah
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCityFilter('ALL');
                setComponentFilter('ALL');
                setHideFulfilled(false);
                onSetFilterBloodType('ALL');
                onSetFilterUrgency('ALL');
              }}
              className="px-4 py-2 rounded-xl text-xs font-extrabold btn-tactile"
            >
              Reset Semua Filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 desk:grid-cols-2 gap-4 sm:gap-5">
          {filteredRequests.map((req) => {
            const isDone = req.bagsFulfilled >= req.bagsNeeded;
            const pct = Math.min(100, Math.round((req.bagsFulfilled / req.bagsNeeded) * 100));
            const isHighlighted = req.id === highlightedRequestId;
            const pledges = req.pledges || [];
            const isExpanded = !!expandedPledgeIds[req.id];
            const compatibleEligibleCount = findCompatibleDonors(req.bloodType, donors).filter(
              (m) => m.eligibility.eligible
            ).length;

            return (
              <article
                key={req.id}
                className={`surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 ${
                  isHighlighted ? 'newly-created-highlight' : ''
                }`}
              >
                <div>
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl text-white flex flex-col items-center justify-center shrink-0"
                        style={{
                          background: isDone ? '#10b981' : 'var(--accent)',
                          boxShadow: 'var(--shadow-cta)',
                        }}
                      >
                        <span className="text-lg sm:text-xl font-extrabold leading-none tabular-nums">
                          {req.bloodType}
                        </span>
                        <span className="text-[9px] font-extrabold tracking-wider mt-0.5">
                          {req.component}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {req.urgency === 'cito' && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold pill-crit inline-flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-current animate-ping" />
                              Cito (&lt;2 Jam)
                            </span>
                          )}
                          {req.urgency === 'mendesak' && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold pill-warn">
                              Mendesak (&lt;12 Jam)
                            </span>
                          )}
                          {req.urgency === 'terjadwal' && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold pill-ok">
                              Terjadwal
                            </span>
                          )}
                          <span
                            className="text-[10px] font-bold tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {req.timeLabel || 'Baru saja'}
                          </span>
                        </div>
                        <h2 className="text-sm sm:text-base font-extrabold mt-1 truncate">
                          {req.patientName}{' '}
                          <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                            ({req.patientAge} thn)
                          </span>
                        </h2>
                      </div>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onDeleteRequest(req.id)}
                        className="text-xs font-bold px-2 py-1 rounded-lg opacity-65 hover:opacity-100 transition shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                        title="Hapus permintaan ini"
                        aria-label={`Hapus permintaan ${req.patientName}`}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Clinical Details */}
                  <div className="mt-3 surface-inset rounded-2xl p-3 text-xs space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Rumah Sakit:</span>
                      <span className="font-bold text-right">
                        {req.hospital} ({req.city})
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Ruang / No. RM:</span>
                      <span className="font-semibold text-right tabular-nums">
                        {req.ward} · {req.mrn}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Diagnosis:</span>
                      <span className="font-semibold text-right">{req.diagnosis}</span>
                    </div>
                    {req.doctor && (
                      <div className="flex justify-between gap-2">
                        <span style={{ color: 'var(--text-muted)' }}>DPJP:</span>
                        <span className="font-semibold text-right">{req.doctor}</span>
                      </div>
                    )}
                  </div>

                  {req.notes && (
                    <p className="mt-2 text-[11px] italic" style={{ color: 'var(--text-secondary)' }}>
                      &ldquo;{req.notes}&rdquo;
                    </p>
                  )}

                  {req.attachmentUrl && (
                    <div className="mt-2.5 surface-inset rounded-2xl p-2.5 flex items-center gap-3">
                      <img
                        src={req.attachmentUrl}
                        alt={`Lampiran surat permintaan ${req.patientName}`}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 border"
                        style={{ borderColor: 'var(--border-control)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-extrabold">Lampiran Foto Permintaan RS</p>
                        <a
                          href={req.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-bold underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          Lihat Gambar Penuh ↗
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Pledges Accordion */}
                  {pledges.length > 0 && (
                    <div className="mt-2.5">
                      <button
                        type="button"
                        onClick={() => togglePledgeExpand(req.id)}
                        className="text-[11px] font-extrabold flex items-center gap-1.5"
                        style={{ color: 'var(--accent-alt)' }}
                      >
                        <span>
                          {isExpanded ? '▾' : '▸'} {pledges.length} Pendonor Terkonfirmasi
                        </span>
                      </button>
                      {isExpanded && (
                        <ul className="mt-1.5 surface-inset rounded-xl p-2.5 space-y-1.5 text-[11px]">
                          {pledges.map((pl) => (
                            <li key={pl.id} className="flex items-center justify-between gap-2">
                              <span className="font-bold truncate">
                                {pl.donorName} ({pl.donorBlood})
                              </span>
                              <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                                {pl.createdAt}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {/* Progress & One-Tap Actions */}
                <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-control)' }}>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-bold" style={{ color: 'var(--text-secondary)' }}>
                        Progres Kantong
                      </span>
                      <span
                        className="font-extrabold tabular-nums"
                        style={{ color: isDone ? '#10b981' : 'var(--accent)' }}
                      >
                        {req.bagsFulfilled} / {req.bagsNeeded} Kantong ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-400/20 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          background: isDone ? '#10b981' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-between gap-2">
                    {chatSettings.inAppChatEnabled !== false &&
                      req.createdByUserId &&
                      req.createdByUserId !== currentUser?.id && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartDirectChat({
                              requestId: req.id,
                              targetUserId: req.createdByUserId,
                              contextLabel: `Permintaan ${req.bloodType} · ${req.patientName}`,
                            })
                          }
                          className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] truncate whitespace-nowrap"
                          style={{ color: 'var(--accent)' }}
                        >
                          Chat Pencari
                        </button>
                      )}
                    {(() => {
                      const seekerWaUrl = buildSeekerWaLink(req, chatSettings, siteSettings);
                      return seekerWaUrl ? (
                        <a
                          href={seekerWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] inline-flex items-center justify-center truncate whitespace-nowrap"
                          style={{ color: '#059669' }}
                        >
                          Chat WA Keluarga
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(req.contactPhone, `Kontak ${req.contactName} Disalin`)
                          }
                          className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] truncate whitespace-nowrap"
                        >
                          Hubungi Keluarga
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => shareBroadcastWA(req)}
                      className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] truncate whitespace-nowrap"
                    >
                      Salin Broadcast WA
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPosterModal(req)}
                      className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] truncate whitespace-nowrap"
                    >
                      Buat Poster
                    </button>

                    {!isDone && (
                      <button
                        type="button"
                        onClick={() => onOpenMatchModal(req.id)}
                        className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[40px] whitespace-nowrap"
                      >
                        Cari Cocok ({compatibleEligibleCount})
                      </button>
                    )}

                    {isDone ? (
                      <span className="col-span-2 sm:ml-auto px-3.5 py-2 rounded-xl text-xs font-extrabold pill-ok text-center">
                        Terpenuhi
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenHelpModal(req.id)}
                        className="col-span-2 sm:ml-auto px-4 py-2 rounded-xl text-xs font-extrabold btn-cta min-h-[44px] whitespace-nowrap"
                      >
                        Saya Siap Donor
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
