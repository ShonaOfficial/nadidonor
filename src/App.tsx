import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AcaraView } from './components/AcaraView';
import { AdminPanelView, type AdminSubTab } from './components/AdminPanelView';
import { AdSenseSlot } from './components/AdSenseSlot';
import { AuthModal } from './components/AuthModal';
import { BursaView } from './components/BursaView';
import { CertificateModal } from './components/CertificateModal';
import { ChatView } from './components/ChatView';
import { DaftarView, type BulkDonorItemInput } from './components/DaftarView';
import { DonasiView } from './components/DonasiView';
import { EmergencyPosterModal } from './components/EmergencyPosterModal';
import { HeaderNav } from './components/HeaderNav';
import { KartuView } from './components/KartuView';
import {
  BookingModal,
  CompatibleDonorsModal,
  EditDonorModal,
  HelpDonorModal,
  QrVerifyModal,
} from './components/Modals';
import { OfflineIndicator } from './components/PWAControls';
import { PageSkeleton } from './components/PageSkeletons';
import { RequestView } from './components/RequestView';
import { SeoHeadManager } from './components/SeoHeadManager';
import { ToastStack } from './components/ToastStack';
import { UserPanelView } from './components/UserPanelView';
import { UtdView } from './components/UtdView';
import {
  DEFAULT_CHAT_SETTINGS,
  DEFAULT_DONATION_SETTINGS,
  DEFAULT_DONORS,
  DEFAULT_EVENTS,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_STOCK_DATA,
  STORAGE_KEYS,
  UTD_LIST,
} from './constants/nadidonor';
import { useDirectChat, type StartChatPayload } from './hooks/useDirectChat';
import type {
  AuthConfig,
  AuthUser,
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
  CardSkin,
  ChatSettings,
  DonationSettings,
  Donor,
  DonorEvent,
  SiteSettings,
  TabId,
  ThemeMode,
  ToastMessage,
  UrgencyLevel,
} from './types/nadidonor';
import { formatDateID } from './utils/medical';

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  googleConfigured: false,
  d1Configured: false,
  qrConfigured: false,
  turnstileSiteKey: import.meta.env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY || '',
  turnstileEnforced: false,
  hasAdmin: false,
};

const TAB_PATHS: Record<TabId, string> = {
  bursa: '/',
  daftar: '/daftar',
  request: '/request',
  acara: '/acara',
  obrolan: '/obrolan',
  kartu: '/kartu',
  utd: '/utd',
  donasi: '/donasi',
  akun: '/akun',
  admin: '/admin',
};

function getTabFromPath(pathname: string): TabId {
  const seg = pathname.replace(/^\/+|\/+$/g, '').toLowerCase().split('/')[0] || '';
  switch (seg) {
    case 'daftar':
      return 'daftar';
    case 'request':
      return 'request';
    case 'acara':
      return 'acara';
    case 'obrolan':
    case 'chat':
      return 'obrolan';
    case 'kartu':
      return 'kartu';
    case 'utd':
      return 'utd';
    case 'donasi':
      return 'donasi';
    case 'akun':
      return 'akun';
    case 'admin':
      return 'admin';
    case 'bursa':
    case '':
    default:
      return 'bursa';
  }
}

function readCachedArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [appTheme, setAppTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as ThemeMode | null;
    return saved === 'glass' || saved === 'neon' || saved === 'neumorph' ? saved : 'neumorph';
  });

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window === 'undefined') return 'bursa';
    return getTabFromPath(window.location.pathname);
  });
  const [donors, setDonors] = useState<Donor[]>(() =>
    readCachedArray<Donor>(STORAGE_KEYS.DONORS, DEFAULT_DONORS)
  );
  const [requests, setRequests] = useState<BloodRequest[]>([]);
  const [bookings, setBookings] = useState<BookingTicket[]>([]);
  const [events, setEvents] = useState<DonorEvent[]>(() =>
    readCachedArray<DonorEvent>(STORAGE_KEYS.EVENTS, DEFAULT_EVENTS)
  );
  const [stockData, setStockData] = useState<BloodStockItem[]>(DEFAULT_STOCK_DATA);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [donationSettings, setDonationSettings] = useState<DonationSettings>(
    DEFAULT_DONATION_SETTINGS
  );
  const [chatSettings, setChatSettings] = useState<ChatSettings>(DEFAULT_CHAT_SETTINGS);
  const [selectedDonorId, setSelectedDonorId] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.SELECTED_DONOR);
    return saved || DEFAULT_DONORS[0].id;
  });
  const [cardSkin, setCardSkin] = useState<CardSkin>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.CARD_SKIN) as CardSkin | null;
    return saved || 'sync';
  });

  // Auth & initial bootstrap loading states (server-backed HttpOnly cookie session + data)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [isInitialDataLoading, setIsInitialDataLoading] = useState<boolean>(true);
  const [authConfig, setAuthConfig] = useState<AuthConfig>(DEFAULT_AUTH_CONFIG);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [claimAuthDonor, setClaimAuthDonor] = useState<Donor | null>(null);

  // Bursa filters
  const [filterBloodType, setFilterBloodType] = useState<BloodType | 'ALL'>('ALL');
  const [filterUrgency, setFilterUrgency] = useState<UrgencyLevel | 'ALL'>('ALL');
  const [highlightedRequestId, setHighlightedRequestId] = useState('');

  // Modal states
  const [helpRequestId, setHelpRequestId] = useState<string | null>(null);
  const [matchRequestId, setMatchRequestId] = useState<string | null>(null);
  const [bookingUtdId, setBookingUtdId] = useState<string | null>(null);
  const [qrVerifyDonor, setQrVerifyDonor] = useState<Donor | null>(null);
  const [editingDonor, setEditingDonor] = useState<Donor | null>(null);
  const [posterRequest, setPosterRequest] = useState<BloodRequest | null>(null);
  const [certificateDonor, setCertificateDonor] = useState<Donor | null>(null);
  const [adminInitialSubTab, setAdminInitialSubTab] = useState<AdminSubTab | undefined>(undefined);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((title: string, message: string, isError = false) => {
    const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, message, isError }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAuthConfig = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/config', { credentials: 'include' });
      if (resp.ok) {
        const cfg = (await resp.json()) as AuthConfig;
        setAuthConfig(cfg);
      }
    } catch {
      // keep defaults
    }
  }, []);

  const refreshPlatformData = useCallback(async () => {
    try {
      const resp = await fetch('/api/data', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        donors?: Donor[];
        requests?: BloodRequest[];
        bookings?: BookingTicket[];
        events?: DonorEvent[];
        stockData?: BloodStockItem[];
        siteSettings?: SiteSettings;
        donationSettings?: DonationSettings;
        chatSettings?: ChatSettings;
      };
      if (Array.isArray(data.donors)) {
        setDonors(data.donors);
        try {
          localStorage.setItem(STORAGE_KEYS.DONORS, JSON.stringify(data.donors));
        } catch {
          // ignore storage quota errors
        }
        setSelectedDonorId((prev) =>
          data.donors!.some((d) => d.id === prev) ? prev : data.donors![0]?.id || ''
        );
      }
      if (Array.isArray(data.requests)) setRequests(data.requests);
      if (Array.isArray(data.bookings)) setBookings(data.bookings);
      if (Array.isArray(data.events)) {
        setEvents(data.events);
        try {
          localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(data.events));
        } catch {
          // ignore storage quota errors
        }
      }
      if (Array.isArray(data.stockData) && data.stockData.length > 0) setStockData(data.stockData);
      if (data.siteSettings) setSiteSettings(data.siteSettings);
      if (data.donationSettings) setDonationSettings(data.donationSettings);
      if (data.chatSettings) setChatSettings(data.chatSettings);
    } catch {
      // keep cached/fallback state (supports offline Kartu Digital)
    } finally {
      setIsInitialDataLoading(false);
    }
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      if (!resp.ok) {
        setCurrentUser(null);
        return;
      }
      const data = (await resp.json()) as { authenticated?: boolean; user?: AuthUser | null };
      setCurrentUser(data.authenticated && data.user ? data.user : null);
    } catch {
      setCurrentUser(null);
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  // Listen for Google Maps Demo Key quota exceeded events
  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Sync browser Back/Forward buttons with activeTab
  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(getTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Initial server bootstrap
  useEffect(() => {
    void refreshAuthConfig();
    void refreshAuthStatus();
    void refreshPlatformData();
    void fetch('/api/site-settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { siteSettings?: SiteSettings } | null) => {
        if (d?.siteSettings) {
          setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...d.siteSettings });
        }
      })
      .catch(() => {});
    void fetch('/api/donations', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { donationSettings?: DonationSettings } | null) => {
        if (d?.donationSettings) setDonationSettings(d.donationSettings);
      })
      .catch(() => {});
  }, [refreshAuthConfig, refreshAuthStatus, refreshPlatformData]);

  // Sync theme attribute on <html> with smooth synchronized color transition
  useEffect(() => {
    const root = document.documentElement;
    const prevTheme = root.getAttribute('data-theme');
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (prevTheme && prevTheme !== appTheme) {
      root.classList.add('theme-transitioning');
      timer = setTimeout(() => {
        root.classList.remove('theme-transitioning');
      }, 620);
    }

    root.setAttribute('data-theme', appTheme);
    localStorage.setItem(STORAGE_KEYS.THEME, appTheme);

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [appTheme]);

  // Persist UI-only preferences
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SELECTED_DONOR, selectedDonorId);
  }, [selectedDonorId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CARD_SKIN, cardSkin);
  }, [cardSkin]);

  const copyText = useCallback(
    (text: string, successTitle: string) => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(text)
          .then(() => showToast(successTitle, 'Berhasil disalin ke papan klip.'))
          .catch(() => showToast('Gagal Menyalin', 'Silakan salin teks secara manual.', true));
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast(successTitle, 'Berhasil disalin ke papan klip.');
      } catch {
        showToast('Gagal Menyalin', 'Silakan salin teks secara manual.', true);
      }
      document.body.removeChild(ta);
    },
    [showToast]
  );

  const lastNonChatTabRef = useRef<TabId>(activeTab === 'obrolan' ? 'bursa' : activeTab);

  useEffect(() => {
    if (activeTab !== 'obrolan') {
      lastNonChatTabRef.current = activeTab;
    }
  }, [activeTab]);

  const switchTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const targetPath = TAB_PATHS[tab] || '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, '', targetPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCloseChat = useCallback(() => {
    const returnTab =
      lastNonChatTabRef.current && lastNonChatTabRef.current !== 'obrolan'
        ? lastNonChatTabRef.current
        : 'bursa';
    switchTab(returnTab);
  }, [switchTab]);

  const handleToggleChat = useCallback(() => {
    if (activeTab === 'obrolan') {
      handleCloseChat();
    } else {
      switchTab('obrolan');
    }
  }, [activeTab, handleCloseChat, switchTab]);

  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setClaimAuthDonor(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  // Handlers: Bursa & Stock
  const handleUpdateStock = async (bloodType: BloodType, delta: number) => {
    if (currentUser?.role !== 'admin') {
      showToast(
        'Khusus Administrator',
        'Masuk sebagai Admin untuk mengubah stok darah UTD secara persisten.',
        true
      );
      return;
    }

    try {
      const resp = await fetch('/api/admin/stock', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ bloodType, delta }),
      });
      const data = (await resp.json()) as { stockData?: BloodStockItem[]; error?: string };
      if (!resp.ok || !data.stockData) {
        showToast('Gagal Update Stok', data.error || 'Tidak dapat memperbarui stok.', true);
        return;
      }
      setStockData(data.stockData);
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menghubungi server stok.', true);
    }
  };

  const handleCreateRequest = async (
    payload: Omit<BloodRequest, 'id' | 'bagsFulfilled' | 'timeLabel' | 'pledges'>
  ) => {
    try {
      const resp = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as { request?: BloodRequest; error?: string };
      if (!resp.ok || !data.request) {
        showToast('Gagal Membuat Request', data.error || 'Periksa kelengkapan formulir.', true);
        return;
      }
      const newReq = data.request;
      setRequests((prev) => [newReq, ...prev]);
      setHighlightedRequestId(newReq.id);
      setFilterBloodType('ALL');
      setFilterUrgency('ALL');
      showToast(
        'Permintaan Dipublikasikan',
        `Kebutuhan ${newReq.bagsNeeded} kantong ${newReq.bloodType} untuk ${newReq.patientName} kini tayang.`
      );
      switchTab('bursa');
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mengirim permintaan ke server.', true);
    }
  };

  const handleDeleteRequest = async (reqId: string) => {
    if (currentUser?.role !== 'admin') {
      showToast('Akses Admin Diperlukan', 'Hanya Administrator yang dapat menghapus permintaan Bursa.', true);
      return;
    }
    try {
      const resp = await fetch(`/api/requests/${encodeURIComponent(reqId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        showToast('Gagal Menghapus', err.error || 'Permintaan tidak dapat dihapus.', true);
        return;
      }
      setRequests((prev) => prev.filter((r) => r.id !== reqId));
      showToast('Permintaan Dihapus', 'Permintaan darah telah dihapus dari Bursa Darah.');
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menghubungi server.', true);
    }
  };

  const handleClearDemoRequests = async () => {
    if (currentUser?.role !== 'admin') {
      showToast('Akses Admin Diperlukan', 'Hanya Administrator yang dapat menghapus permintaan demo.', true);
      return;
    }
    try {
      const resp = await fetch('/api/admin/clear-demo-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode: 'demo_only' }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        removedCount?: number;
        requests?: BloodRequest[];
        error?: string;
      };
      if (!resp.ok) {
        showToast('Gagal Menghapus', data.error || 'Permintaan demo tidak dapat dihapus.', true);
        return;
      }
      if (Array.isArray(data.requests)) {
        setRequests(data.requests);
      } else {
        await refreshPlatformData();
      }
      showToast(
        'Permintaan Demo Dihapus',
        `${data.removedCount ?? 0} permintaan contoh telah dihapus dari Bursa Darah.`
      );
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menghubungi server.', true);
    }
  };

  const applyDonorPledgeToRequest = async (
    reqId: string,
    donorName: string,
    donorBlood: BloodType,
    donorPhone: string
  ) => {
    try {
      const resp = await fetch(`/api/requests/${encodeURIComponent(reqId)}/pledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ donorName, donorBlood, donorPhone }),
      });
      const data = (await resp.json()) as { request?: BloodRequest; error?: string };
      if (!resp.ok || !data.request) {
        showToast('Konfirmasi Gagal', data.error || 'Tidak dapat mencatat kesediaan donor.', true);
        return;
      }
      await refreshPlatformData();
      showToast(
        'Konfirmasi Berhasil',
        `Terima kasih ${donorName} (${donorBlood}). Progres kantong ${data.request.patientName} bertambah +1.`
      );
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menyimpan kesediaan donor.', true);
    }
  };

  // Handlers: Donors
  const handleRegisterDonor = async (
    payload: Omit<Donor, 'id' | 'registeredAt' | 'donations'>,
    linkToMyAccount = false,
    duplicateStrategy?: 'keep_existing' | 'replace_existing'
  ): Promise<{ ok: boolean; conflictDonor?: Donor }> => {
    try {
      const resp = await fetch('/api/donors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...payload, linkToMyAccount, duplicateStrategy }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        donor?: Donor;
        user?: AuthUser;
        code?: string;
        existingDonor?: Donor;
        replaced?: boolean;
        keptExisting?: boolean;
        error?: string;
      };
      if (resp.status === 409 && data.code === 'DUPLICATE_PHONE' && data.existingDonor) {
        return { ok: false, conflictDonor: data.existingDonor };
      }
      if (!resp.ok || !data.donor) {
        showToast('Gagal Menyimpan', data.error || 'Periksa kembali data pendonor.', true);
        return { ok: false };
      }
      const savedDonor = data.donor;
      if (data.user) {
        setCurrentUser(data.user);
      } else {
        await refreshAuthStatus();
      }
      await refreshPlatformData();
      setSelectedDonorId(savedDonor.id);
      if (data.keptExisting) {
        showToast(
          'Data Lama Dipertahankan',
          `Nomor HP tetap menggunakan data tersimpan atas nama ${savedDonor.name} (${savedDonor.id}).`
        );
      } else if (data.replaced) {
        showToast(
          'Data Pendonor Diperbarui',
          `Data lama pada nomor HP tersebut diperbarui menjadi ${savedDonor.name} (${savedDonor.bloodType}).`
        );
        switchTab('kartu');
      } else {
        showToast(
          linkToMyAccount ? 'Kartu Digital Diterbitkan' : 'Pendonor Ditambahkan',
          `${savedDonor.name} (${savedDonor.id}) siap digunakan.`
        );
        switchTab('kartu');
      }
      return { ok: true };
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mendaftarkan pendonor.', true);
      return { ok: false };
    }
  };

  const handleBulkRegisterDonors = async (
    entries: BulkDonorItemInput[],
    defaultCity: string,
    defaultBloodType: BloodType
  ): Promise<boolean> => {
    try {
      const resp = await fetch('/api/donors/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          donors: entries,
          defaultCity,
          defaultBloodType,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        createdCount?: number;
        updatedCount?: number;
        keptExistingCount?: number;
        skippedCount?: number;
        error?: string;
      };
      const totalHandled =
        (data.createdCount || 0) + (data.updatedCount || 0) + (data.keptExistingCount || 0);
      if (!resp.ok || totalHandled === 0) {
        showToast('Gagal Impor Pendonor', data.error || 'Periksa kembali format daftar pendonor.', true);
        return false;
      }
      await refreshPlatformData();
      const parts: string[] = [];
      if (data.createdCount) parts.push(`${data.createdCount} baru ditambahkan`);
      if (data.updatedCount) parts.push(`${data.updatedCount} data lama diperbarui`);
      if (data.keptExistingCount) parts.push(`${data.keptExistingCount} pertahankan data lama`);
      if (data.skippedCount) parts.push(`${data.skippedCount} baris dilewati`);
      showToast('Impor Pendonor Selesai', parts.join(' · ') + '.');
      return true;
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mengimpor pendonor ke server.', true);
      return false;
    }
  };

  const handleSaveEditedDonor = async (updated: Donor) => {
    if (!currentUser) {
      showToast('Silakan Masuk', 'Masuk akun atau akses Admin untuk menyimpan perubahan data pendonor.', true);
      openAuthModal('login');
      return;
    }
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(updated.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: updated.name,
          weight: updated.weight,
          phone: updated.phone,
          city: updated.city,
          lastDonorDate: updated.lastDonorDate,
          bloodType: updated.bloodType,
          donorAvailable: updated.donorAvailable !== false,
          donorUnavailableReason:
            updated.donorAvailable === false ? updated.donorUnavailableReason || '' : '',
        }),
      });
      const data = (await resp.json()) as { donor?: Donor; error?: string };
      if (!resp.ok || !data.donor) {
        showToast('Gagal Memperbarui', data.error || 'Akses ditolak atau data tidak valid.', true);
        return;
      }
      await refreshPlatformData();
      await refreshAuthStatus();
      setEditingDonor(null);
      showToast('Profil & Kartu Diperbarui', `Data pendonor ${data.donor.name} berhasil disimpan.`);
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal memperbarui pendonor.', true);
    }
  };

  const handleSaveDonorCardSkin = async (donorId: string, nextSkin: CardSkin): Promise<boolean> => {
    if (!currentUser) {
      showToast('Silakan Masuk', 'Masuk akun terlebih dahulu untuk menyimpan gaya Kartu Digital Anda.', true);
      openAuthModal('login');
      return false;
    }
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(donorId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ cardSkin: nextSkin }),
      });
      const data = (await resp.json().catch(() => ({}))) as { donor?: Donor; error?: string };
      if (!resp.ok || !data.donor) {
        showToast('Gagal Menyimpan Gaya Kartu', data.error || 'Akses ditolak atau data tidak valid.', true);
        return false;
      }
      setDonors((prev) => prev.map((d) => (d.id === donorId ? { ...d, cardSkin: data.donor!.cardSkin } : d)));
      setCardSkin(nextSkin);
      await refreshPlatformData();
      showToast('Desain Kartu Tersimpan', `Gaya kartu pilihan Anda kini tersimpan dan tampil otomatis untuk ${data.donor.name}.`);
      return true;
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menyimpan desain kartu digital.', true);
      return false;
    }
  };

  const handleToggleDonorAvailability = async (donor: Donor, nextAvailable: boolean) => {
    if (!currentUser) {
      showToast('Silakan Masuk', 'Masuk akun terlebih dahulu untuk mengubah status pendonor.', true);
      openAuthModal('login');
      return;
    }
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(donor.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          donorAvailable: nextAvailable,
          donorUnavailableReason: nextAvailable ? '' : donor.donorUnavailableReason || '',
        }),
      });
      const data = (await resp.json()) as { donor?: Donor; error?: string };
      if (!resp.ok || !data.donor) {
        showToast('Gagal Mengubah Status', data.error || 'Akses ditolak.', true);
        return;
      }
      await refreshPlatformData();
      await refreshAuthStatus();
      showToast(
        nextAvailable ? 'Status Pendonor Diaktifkan' : 'Status Pendonor Dinonaktifkan',
        nextAvailable
          ? `${data.donor.name} kembali aktif dan siap mendonor.`
          : `${data.donor.name} kini ditandai Tidak Bisa Donor.`
      );
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mengubah status pendonor.', true);
    }
  };

  const handleDeleteDonor = async (donorId: string) => {
    if (donors.length <= 1) return;
    if (currentUser?.role !== 'admin') {
      showToast('Khusus Administrator', 'Hanya Admin yang dapat menghapus pendonor dari direktori.', true);
      return;
    }
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(donorId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        showToast('Gagal Menghapus', err.error || 'Pendonor tidak dapat dihapus.', true);
        return;
      }
      await refreshPlatformData();
      showToast('Pendonor Dihapus', 'Profil pendonor dihapus dari server.');
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal menghapus pendonor.', true);
    }
  };

  const handleClaimDonor = async (donor: Donor): Promise<boolean> => {
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(donor.id)}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ confirmPhone: donor.phone }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        donor?: Donor;
        user?: AuthUser;
        error?: string;
      };
      if (!resp.ok || !data.donor) {
        showToast('Gagal Mengklaim Kartu', data.error || 'Kartu pendonor tidak dapat diklaim.', true);
        return false;
      }
      if (data.user) {
        setCurrentUser(data.user);
      } else {
        await refreshAuthStatus();
      }
      await refreshPlatformData();
      setSelectedDonorId(data.donor.id);
      switchTab('kartu');
      showToast(
        'Kartu Pendonor Diklaim',
        `Kartu ${data.donor.id} (${data.donor.phone}) kini resmi terhubung ke akun Anda.`
      );
      return true;
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mengklaim kartu pendonor ke server.', true);
      return false;
    }
  };

  const handleRecordDonationToday = async (
    donorId: string,
    location = 'UTD PMI',
    note = 'Donor sukarela',
    donationDate?: string
  ) => {
    if (!currentUser) {
      showToast('Silakan Masuk', 'Masuk terlebih dahulu untuk mencatat donasi ke kartu digital.', true);
      openAuthModal('login');
      return;
    }
    const effectiveDate = donationDate || new Date().toISOString().split('T')[0];
    try {
      const resp = await fetch(`/api/donors/${encodeURIComponent(donorId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          recordDonation: true,
          donationDate: effectiveDate,
          location,
          note,
        }),
      });
      const data = (await resp.json()) as { donor?: Donor; error?: string };
      if (!resp.ok || !data.donor) {
        showToast('Gagal Mencatat Donasi', data.error || 'Hanya pemilik kartu atau Admin yang diizinkan.', true);
        return;
      }
      await refreshPlatformData();
      showToast('Donasi Dicatat', `Riwayat donor (${formatDateID(effectiveDate)}) ditambahkan ke kartu.`);
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mencatat donasi.', true);
    }
  };

  // Handlers: Bookings & Backup
  const handleCreateBooking = async (
    utdId: string,
    donorId: string,
    date: string,
    slot: string,
    type: string
  ) => {
    const utd = UTD_LIST.find((u) => u.id === utdId);
    const donor = donors.find((d) => d.id === donorId);
    if (!utd || !donor) return;

    try {
      const resp = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ utdId, donorId, date, slot, type }),
      });
      const data = (await resp.json()) as { ticket?: BookingTicket; error?: string };
      if (!resp.ok || !data.ticket) {
        showToast('Booking Gagal', data.error || 'Data booking tidak valid.', true);
        return;
      }
      setBookings((prev) => [data.ticket!, ...prev]);
      setBookingUtdId(null);
      showToast('Booking Jadwal Berhasil', `Kode Booking ${data.ticket.code} telah diterbitkan.`);
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal membuat jadwal UTD.', true);
    }
  };

  const handleCancelBooking = async (code: string) => {
    try {
      const resp = await fetch(`/api/bookings/${encodeURIComponent(code)}/cancel`, {
        method: 'PATCH',
        credentials: 'include',
      });
      if (!resp.ok) {
        showToast('Gagal Membatalkan', 'Tiket booking tidak dapat dibatalkan.', true);
        return;
      }
      setBookings((prev) =>
        prev.map((b) => (b.code === code ? { ...b, status: 'Dibatalkan' } : b))
      );
      showToast('Booking Dibatalkan', `Tiket ${code} telah ditandai dibatalkan.`);
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal membatalkan booking.', true);
    }
  };

  // Handlers: Community Donor Events & QR Check-in
  const handleRegisterEvent = async (
    eventId: string,
    payload: { name: string; phone: string; bloodType: BloodType; donorId?: string }
  ): Promise<boolean> => {
    try {
      const resp = await fetch(`/api/events/${encodeURIComponent(eventId)}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        registration?: { id: string; name: string };
        error?: string;
      };
      if (!resp.ok || !data.registration) {
        showToast('Pendaftaran Gagal', data.error || 'Tidak dapat mendaftar pada aksi donor ini.', true);
        return false;
      }
      await refreshPlatformData();
      showToast(
        'Terdaftar di Aksi Donor',
        `Atas nama ${data.registration.name} (Kode ${data.registration.id}). Tunjukkan Kartu QR saat hadir.`
      );
      return true;
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mengirim pendaftaran aksi donor.', true);
      return false;
    }
  };

  const handleCheckInEvent = async (
    eventId: string,
    payload: { code: string; recordDonation: boolean }
  ): Promise<boolean> => {
    try {
      const resp = await fetch(`/api/events/${encodeURIComponent(eventId)}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        registration?: { name: string; donationRecorded?: boolean };
        error?: string;
      };
      if (!resp.ok || !data.registration) {
        showToast('Check-in Gagal', data.error || 'Kode QR atau peserta tidak ditemukan.', true);
        return false;
      }
      await refreshPlatformData();
      showToast(
        'Check-in QR Berhasil',
        `${data.registration.name} berhasil hadir${
          data.registration.donationRecorded ? ' dan +1 donasi dicatat otomatis.' : '.'
        }`
      );
      return true;
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal memproses check-in QR.', true);
      return false;
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'NadiDonor',
      donors,
      requests,
      bookings,
      events,
      stockData,
      siteSettings,
      donationSettings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NadiDonor-Backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup Diekspor', 'File JSON cadangan data NadiDonor berhasil diunduh.');
  };

  const handleImportBackup = async (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as {
        donors?: Donor[];
        requests?: BloodRequest[];
        bookings?: BookingTicket[];
        stockData?: BloodStockItem[];
        siteSettings?: Partial<SiteSettings>;
      };

      if (currentUser?.role !== 'admin') {
        showToast(
          'Khusus Administrator',
          'Masuk sebagai Admin terlebih dahulu agar pemulihan cadangan tersimpan permanen ke database.',
          true
        );
        return;
      }

      const resp = await fetch('/api/admin/restore-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(parsed),
      });
      const data = (await resp.json().catch(() => ({}))) as { restored?: string[]; error?: string };
      if (!resp.ok) {
        showToast('Gagal Memulihkan Backup', data.error || 'Format cadangan ditolak server.', true);
        return;
      }
      await refreshPlatformData();
      showToast(
        'Backup Tersimpan Permanen',
        `Berhasil memulihkan ${data.restored?.join(', ') || 'data'} ke database.`
      );
    } catch {
      showToast('File Tidak Valid', 'Pastikan file JSON adalah hasil ekspor NadiDonor yang sah.', true);
    }
  };

  const handleResetDemoData = async () => {
    if (currentUser?.role !== 'admin') {
      showToast('Khusus Administrator', 'Masuk sebagai Admin untuk mereset data server.', true);
      return;
    }
    try {
      const resp = await fetch('/api/admin/reset-demo', {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) {
        showToast('Gagal Reset', 'Operasi reset ditolak.', true);
        return;
      }
      await refreshPlatformData();
      setHighlightedRequestId('');
      showToast('Data Direset', 'Seluruh data dikembalikan ke kondisi awal NadiDonor.');
    } catch {
      showToast('Koneksi Bermasalah', 'Gagal mereset data demo.', true);
    }
  };

  const directChat = useDirectChat(currentUser, showToast);

  const handleStartDirectChat = useCallback(
    async (payload: StartChatPayload) => {
      if (!currentUser) {
        showToast(
          'Masuk untuk Chat Langsung',
          'Silakan masuk atau daftar akun untuk mengirim pesan langsung di dalam aplikasi.',
          true
        );
        openAuthModal('login');
        return;
      }
      const conv = await directChat.startConversation(payload);
      if (conv) {
        switchTab('obrolan');
      }
    },
    [currentUser, directChat, openAuthModal, showToast, switchTab]
  );

  const openRequestCount = useMemo(
    () => requests.filter((r) => r.bagsFulfilled < r.bagsNeeded).length,
    [requests]
  );

  const activeHelpRequest = useMemo(
    () => requests.find((r) => r.id === helpRequestId) || null,
    [requests, helpRequestId]
  );

  const activeMatchRequest = useMemo(
    () => requests.find((r) => r.id === matchRequestId) || null,
    [requests, matchRequestId]
  );

  return (
    <div className="min-h-screen flex flex-col selection:bg-rose-500 selection:text-white">
      <SeoHeadManager settings={siteSettings} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <OfflineIndicator />

      {/* Google Maps Demo Key Quota Warning Banner (shown only if quota is exceeded) */}
      {gmpQuotaExceeded && (
        <div
          className="sticky top-0 z-50 bg-amber-600 text-white px-4 py-2.5 text-xs font-bold flex flex-wrap items-center justify-center gap-2 text-center shadow-md print:hidden"
          role="alert"
        >
          <span>
            Kuota sementara Google Maps Demo Key telah tercapai. Untuk melanjutkan pemakaian peta penuh, hubungkan kunci API proyek Cloud Anda sendiri.
          </span>
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-extrabold whitespace-nowrap"
          >
            Pelajari Selengkapnya ↗
          </a>
        </div>
      )}

      <HeaderNav
        activeTab={activeTab}
        onSwitchTab={switchTab}
        onToggleChat={handleToggleChat}
        appTheme={appTheme}
        onSetTheme={setAppTheme}
        openRequestCount={openRequestCount}
        unreadChatCount={directChat.unreadTotal}
        currentUser={currentUser}
        isAuthLoading={isAuthLoading}
        onOpenAuthModal={openAuthModal}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {isAuthLoading || isInitialDataLoading ? (
          <PageSkeleton tab={activeTab} />
        ) : (
          <>
        {activeTab !== 'admin' && activeTab !== 'obrolan' && (
          <AdSenseSlot
            placement="topBanner"
            settings={siteSettings}
            className="mb-4 sm:mb-5"
            isAdmin={currentUser?.role === 'admin'}
            onManageAds={() => {
              setAdminInitialSubTab('seo');
              switchTab('admin');
            }}
          />
        )}

        {activeTab === 'bursa' && (
          <>
            <BursaView
              stockData={stockData}
              showStockMonitor={siteSettings.showStockMonitor !== false}
              onUpdateStock={handleUpdateStock}
              requests={requests}
              donors={donors}
              filterBloodType={filterBloodType}
              onSetFilterBloodType={setFilterBloodType}
              filterUrgency={filterUrgency}
              onSetFilterUrgency={setFilterUrgency}
              highlightedRequestId={highlightedRequestId}
              onSwitchTab={switchTab}
              onOpenHelpModal={(id) => setHelpRequestId(id)}
              onOpenMatchModal={(id) => setMatchRequestId(id)}
              onOpenPosterModal={(req) => setPosterRequest(req)}
              onDeleteRequest={handleDeleteRequest}
              onClearDemoRequests={handleClearDemoRequests}
              isAdmin={currentUser?.role === 'admin'}
              onCopyText={copyText}
              currentUser={currentUser}
              chatSettings={chatSettings}
              siteSettings={siteSettings}
              onStartDirectChat={(p) => void handleStartDirectChat(p)}
            />
            <AdSenseSlot
              placement="bursaFeed"
              settings={siteSettings}
              className="mt-5"
              isAdmin={currentUser?.role === 'admin'}
              onManageAds={() => {
                setAdminInitialSubTab('seo');
                switchTab('admin');
              }}
            />
          </>
        )}

        {activeTab === 'daftar' && (
          <>
            <DaftarView
              currentUser={currentUser}
              isAuthLoading={isAuthLoading}
              donors={donors}
              onRegisterDonor={handleRegisterDonor}
              onBulkRegisterDonors={handleBulkRegisterDonors}
              onSelectDonorCard={(id) => {
                setSelectedDonorId(id);
                switchTab('kartu');
              }}
              onOpenEditDonor={(d) => setEditingDonor(d)}
              onDeleteDonor={handleDeleteDonor}
              onClaimDonor={handleClaimDonor}
              onStartClaimRegister={(donor) => {
                setClaimAuthDonor(donor);
                setAuthModalMode('register');
                setAuthModalOpen(true);
              }}
              onOpenAuthModal={openAuthModal}
              onSwitchTab={switchTab}
              onShowToast={showToast}
              chatSettings={chatSettings}
              siteSettings={siteSettings}
              onStartDirectChat={(p) => void handleStartDirectChat(p)}
            />
            <AdSenseSlot
              placement="daftarPage"
              settings={siteSettings}
              className="mt-5"
              isAdmin={currentUser?.role === 'admin'}
              onManageAds={() => {
                setAdminInitialSubTab('seo');
                switchTab('admin');
              }}
            />
          </>
        )}

        {activeTab === 'request' && (
          <RequestView
            currentUser={currentUser}
            isAuthLoading={isAuthLoading}
            onOpenAuthModal={openAuthModal}
            onShowToast={showToast}
            onCreateRequest={handleCreateRequest}
          />
        )}

        {activeTab === 'acara' && (
          <AcaraView
            events={events}
            donors={donors}
            currentUser={currentUser}
            onRegisterEvent={handleRegisterEvent}
            onCheckInEvent={handleCheckInEvent}
            onOpenAdminEvents={() => {
              setAdminInitialSubTab('events');
              switchTab('admin');
            }}
            onSelectDonorCard={(id) => {
              setSelectedDonorId(id);
              switchTab('kartu');
            }}
            onOpenCertificate={(d) => setCertificateDonor(d)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'obrolan' && (
          <ChatView
            currentUser={currentUser}
            isAuthLoading={isAuthLoading}
            donors={donors}
            conversations={directChat.conversations}
            activeConversationId={directChat.activeConversationId}
            onlineUserIds={directChat.onlineUserIds}
            typingByConv={directChat.typingByConv}
            loading={directChat.loading}
            sending={directChat.sending}
            chatSettings={chatSettings}
            siteSettings={siteSettings}
            onSelectConversation={(id) => directChat.setActiveConversationId(id)}
            onStartConversation={directChat.startConversation}
            onSendMessage={directChat.sendMessage}
            onUpdateRetention={directChat.updateConversationRetention}
            onMarkRead={(id) => void directChat.markRead(id)}
            onSendTyping={directChat.sendTyping}
            onRefresh={() => void directChat.refreshConversations()}
            onClose={handleCloseChat}
            onOpenAuthModal={() => openAuthModal('login')}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'kartu' && (
          <>
            <KartuView
              currentUser={currentUser}
              donors={donors}
              selectedDonorId={selectedDonorId}
              onSelectDonor={setSelectedDonorId}
              cardSkin={cardSkin}
              onSetCardSkin={setCardSkin}
              onSaveDonorCardSkin={handleSaveDonorCardSkin}
              appTheme={appTheme}
              onRecordDonationToday={handleRecordDonationToday}
              onCopyText={copyText}
              onOpenQrVerify={(d) => setQrVerifyDonor(d)}
              onOpenCertificate={(d) => setCertificateDonor(d)}
              onToggleDonorAvailability={handleToggleDonorAvailability}
              onShowToast={showToast}
              chatSettings={chatSettings}
              siteSettings={siteSettings}
              onStartDirectChat={(p) => void handleStartDirectChat(p)}
            />
            <AdSenseSlot
              placement="kartuPage"
              settings={siteSettings}
              className="mt-5"
              isAdmin={currentUser?.role === 'admin'}
              onManageAds={() => {
                setAdminInitialSubTab('seo');
                switchTab('admin');
              }}
            />
          </>
        )}

        {activeTab === 'utd' && (
          <>
            <UtdView
              bookings={bookings}
              onOpenBookingModal={(utdId) => setBookingUtdId(utdId)}
              onCancelBooking={handleCancelBooking}
              onCopyText={copyText}
              onFilterBursaByBlood={(bt) => setFilterBloodType(bt)}
              onSwitchTab={switchTab}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onResetDemoData={handleResetDemoData}
              onShowToast={showToast}
            />
            <AdSenseSlot
              placement="utdPage"
              settings={siteSettings}
              className="mt-5"
              isAdmin={currentUser?.role === 'admin'}
              onManageAds={() => {
                setAdminInitialSubTab('seo');
                switchTab('admin');
              }}
            />
          </>
        )}

        {activeTab === 'donasi' && (
          <>
            <DonasiView
              currentUser={currentUser}
              isAuthLoading={isAuthLoading}
              donationSettings={donationSettings}
              onCopyText={copyText}
              onOpenAuthModal={openAuthModal}
              onSwitchTab={switchTab}
              onShowToast={showToast}
            />
            <AdSenseSlot
              placement="donasiPage"
              settings={siteSettings}
              className="mt-5"
              isAdmin={currentUser?.role === 'admin'}
              onManageAds={() => {
                setAdminInitialSubTab('seo');
                switchTab('admin');
              }}
            />
          </>
        )}

        {activeTab === 'akun' && (
          <UserPanelView
            user={currentUser}
            isAuthLoading={isAuthLoading}
            donors={donors}
            bookings={bookings}
            onOpenAuthModal={openAuthModal}
            onUserUpdated={(updated) => {
              setCurrentUser(updated);
              void refreshAuthConfig();
            }}
            onRefreshPlatformData={refreshPlatformData}
            onLoggedOut={() => {
              setCurrentUser(null);
              switchTab('bursa');
            }}
            onSwitchTab={switchTab}
            onSelectDonorCard={(id) => {
              setSelectedDonorId(id);
              switchTab('kartu');
            }}
            onOpenCertificate={(d) => setCertificateDonor(d)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'admin' && (
          <AdminPanelView
            currentUser={currentUser}
            isAuthLoading={isAuthLoading}
            authConfig={authConfig}
            requests={requests}
            events={events}
            stockData={stockData}
            siteSettings={siteSettings}
            onSiteSettingsUpdated={setSiteSettings}
            donationSettings={donationSettings}
            onDonationSettingsUpdated={setDonationSettings}
            chatSettings={chatSettings}
            onChatSettingsUpdated={setChatSettings}
            onChatCleared={() => void directChat.refreshConversations({ silent: true })}
            initialSubTab={adminInitialSubTab}
            onSwitchTab={switchTab}
            onCopyText={copyText}
            onRefreshPlatformData={refreshPlatformData}
            onShowToast={showToast}
          />
        )}

        {activeTab !== 'admin' && activeTab !== 'obrolan' && (
          <AdSenseSlot
            placement="footerBanner"
            settings={siteSettings}
            className="mt-6 mb-2"
            isAdmin={currentUser?.role === 'admin'}
            onManageAds={() => {
              setAdminInitialSubTab('seo');
              switchTab('admin');
            }}
          />
        )}
          </>
        )}
      </main>

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        authConfig={{
          ...authConfig,
          inboundVerifyEmail: siteSettings.inboundVerifyEmail || authConfig.inboundVerifyEmail,
        }}
        claimDonor={claimAuthDonor}
        onClose={() => {
          setAuthModalOpen(false);
          setClaimAuthDonor(null);
        }}
        onAuthenticated={async (user, msg) => {
          const pendingClaim = claimAuthDonor;
          setClaimAuthDonor(null);
          setCurrentUser(user);
          setIsAuthLoading(false);
          void refreshAuthConfig();

          if (pendingClaim) {
            if (user.linkedDonorId === pendingClaim.id) {
              await refreshPlatformData();
              setSelectedDonorId(pendingClaim.id);
              switchTab('kartu');
              return;
            }
            if (!user.linkedDonorId) {
              const claimed = await handleClaimDonor(pendingClaim);
              if (claimed) return;
              await refreshPlatformData();
              switchTab('akun');
              return;
            }
            await refreshPlatformData();
            showToast(
              'Akun Sudah Memiliki Kartu',
              `Akun Anda sudah memiliki Kartu Pendonor pribadi (${user.linkedDonorId}), sehingga tidak dapat mengklaim kartu lain.`,
              true
            );
            switchTab('akun');
            return;
          }

          void refreshPlatformData();
          if (msg) showToast('Autentikasi Berhasil', msg);
          switchTab('akun');
        }}
        onShowToast={showToast}
      />

      <HelpDonorModal
        request={activeHelpRequest}
        donors={donors}
        onClose={() => setHelpRequestId(null)}
        onConfirm={(reqId, name, blood, phone) => {
          void applyDonorPledgeToRequest(reqId, name, blood, phone);
          setHelpRequestId(null);
        }}
      />

      <BookingModal
        utdId={bookingUtdId}
        donors={donors}
        onClose={() => setBookingUtdId(null)}
        onCreateBooking={handleCreateBooking}
      />

      <CompatibleDonorsModal
        request={activeMatchRequest}
        donors={donors}
        currentUser={currentUser}
        chatSettings={chatSettings}
        siteSettings={siteSettings}
        onStartDirectChat={(p) => void handleStartDirectChat(p)}
        onClose={() => setMatchRequestId(null)}
        onQuickPledge={(reqId, donor) => {
          void applyDonorPledgeToRequest(reqId, donor.name, donor.bloodType, donor.phone);
          setMatchRequestId(null);
        }}
        onCopyText={copyText}
      />

      <QrVerifyModal donor={qrVerifyDonor} onClose={() => setQrVerifyDonor(null)} />

      <EditDonorModal
        donor={editingDonor}
        onClose={() => setEditingDonor(null)}
        onSave={handleSaveEditedDonor}
      />

      <EmergencyPosterModal
        request={posterRequest}
        onClose={() => setPosterRequest(null)}
        onShowToast={showToast}
      />

      <CertificateModal
        donor={certificateDonor}
        onClose={() => setCertificateDonor(null)}
        onShowToast={showToast}
      />
    </div>
  );
}
