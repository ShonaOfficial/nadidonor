import { useCallback, useEffect, useMemo, useState } from 'react';
import { BursaView } from './components/BursaView';
import { DaftarView } from './components/DaftarView';
import { HeaderNav } from './components/HeaderNav';
import { KartuView } from './components/KartuView';
import {
  BookingModal,
  CompatibleDonorsModal,
  EditDonorModal,
  HelpDonorModal,
  QrVerifyModal,
} from './components/Modals';
import { RequestView } from './components/RequestView';
import { ToastStack } from './components/ToastStack';
import { UtdView } from './components/UtdView';
import {
  DEFAULT_DONORS,
  DEFAULT_REQUESTS,
  DEFAULT_STOCK_DATA,
  STORAGE_KEYS,
  UTD_LIST,
} from './data/constants';
import type {
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
  CardSkin,
  Donor,
  TabId,
  ThemeMode,
  ToastMessage,
  UrgencyLevel,
} from './types/nadidonor';
import { formatDateID } from './utils/medical';

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [appTheme, setAppTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as ThemeMode | null;
    return saved === 'glass' || saved === 'neon' || saved === 'neumorph' ? saved : 'glass';
  });

  const [activeTab, setActiveTab] = useState<TabId>('bursa');
  const [donors, setDonors] = useState<Donor[]>(() =>
    readStoredJson<Donor[]>(STORAGE_KEYS.DONORS, DEFAULT_DONORS)
  );
  const [requests, setRequests] = useState<BloodRequest[]>(() =>
    readStoredJson<BloodRequest[]>(STORAGE_KEYS.REQUESTS, DEFAULT_REQUESTS)
  );
  const [bookings, setBookings] = useState<BookingTicket[]>(() =>
    readStoredJson<BookingTicket[]>(STORAGE_KEYS.BOOKINGS, [])
  );
  const [stockData, setStockData] = useState<BloodStockItem[]>(() =>
    readStoredJson<BloodStockItem[]>(STORAGE_KEYS.STOCK, DEFAULT_STOCK_DATA)
  );
  const [selectedDonorId, setSelectedDonorId] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.SELECTED_DONOR);
    return saved || DEFAULT_DONORS[0].id;
  });
  const [cardSkin, setCardSkin] = useState<CardSkin>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.CARD_SKIN) as CardSkin | null;
    return saved || 'sync';
  });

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

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  // Persist domain state
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DONORS, JSON.stringify(donors));
  }, [donors]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(requests));
  }, [requests]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(bookings));
  }, [bookings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.STOCK, JSON.stringify(stockData));
  }, [stockData]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SELECTED_DONOR, selectedDonorId);
  }, [selectedDonorId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CARD_SKIN, cardSkin);
  }, [cardSkin]);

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

  const switchTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Handlers: Bursa & Stock
  const handleUpdateStock = (bloodType: BloodType, delta: number) => {
    setStockData((prev) =>
      prev.map((item) =>
        item.type === bloodType ? { ...item, bags: Math.max(0, item.bags + delta) } : item
      )
    );
  };

  const handleCreateRequest = (
    payload: Omit<BloodRequest, 'id' | 'bagsFulfilled' | 'timeLabel' | 'pledges'>
  ) => {
    const newReq: BloodRequest = {
      ...payload,
      id: `REQ-${Math.floor(100 + Math.random() * 899)}`,
      bagsFulfilled: 0,
      timeLabel: 'Baru saja',
      pledges: [],
    };
    setRequests((prev) => [newReq, ...prev]);
    setHighlightedRequestId(newReq.id);
    setFilterBloodType('ALL');
    setFilterUrgency('ALL');
    showToast(
      'Permintaan Dipublikasikan',
      `Kebutuhan ${newReq.bagsNeeded} kantong ${newReq.bloodType} untuk ${newReq.patientName} kini tayang.`
    );
    switchTab('bursa');
  };

  const handleDeleteRequest = (reqId: string) => {
    setRequests((prev) => prev.filter((r) => r.id !== reqId));
    showToast('Permintaan Dihapus', 'Permintaan darah telah dihapus dari Bursa Darah.');
  };

  const applyDonorPledgeToRequest = (
    reqId: string,
    donorName: string,
    donorBlood: BloodType,
    donorPhone: string
  ) => {
    const targetReq = requests.find((r) => r.id === reqId);
    if (!targetReq || targetReq.bagsFulfilled >= targetReq.bagsNeeded) return;

    const todayStr = new Date().toISOString().split('T')[0];

    setRequests((prev) =>
      prev.map((r) => {
        if (r.id !== reqId || r.bagsFulfilled >= r.bagsNeeded) return r;
        const nextPledge = {
          id: `PLG-${Date.now()}`,
          donorName,
          donorBlood,
          donorPhone,
          createdAt: 'Baru saja',
        };
        return {
          ...r,
          bagsFulfilled: r.bagsFulfilled + 1,
          pledges: [nextPledge, ...(r.pledges || [])],
        };
      })
    );

    // Update registered donor history if matched by name
    setDonors((prev) =>
      prev.map((d) => {
        if (d.name.toLowerCase() !== donorName.toLowerCase()) return d;
        const nextRecord = {
          id: `DON-${Date.now()}`,
          date: todayStr,
          location: targetReq.hospital,
          component: targetReq.component,
          bags: 1,
          note: `Bantu pasien ${targetReq.patientName}`,
        };
        return {
          ...d,
          donationCount: (d.donationCount || 0) + 1,
          lastDonorDate: todayStr,
          donations: [nextRecord, ...(d.donations || [])],
        };
      })
    );

    showToast(
      'Konfirmasi Berhasil',
      `Terima kasih ${donorName} (${donorBlood}). Progres kantong ${targetReq.patientName} bertambah +1.`
    );
  };

  // Handlers: Donors
  const handleRegisterDonor = (payload: Omit<Donor, 'id' | 'registeredAt' | 'donations'>) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const newDonor: Donor = {
      ...payload,
      id: `ND-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      registeredAt: todayStr,
      donations: payload.lastDonorDate
        ? [
            {
              id: `DON-${Date.now()}`,
              date: payload.lastDonorDate,
              location: payload.city,
              component: 'Whole Blood',
              bags: 1,
              note: 'Riwayat donasi sebelum registrasi digital',
            },
          ]
        : [],
    };

    setDonors((prev) => [newDonor, ...prev]);
    setSelectedDonorId(newDonor.id);
    showToast('Kartu Digital Diterbitkan', `Selamat bergabung ${newDonor.name}! ID: ${newDonor.id}`);
    switchTab('kartu');
  };

  const handleSaveEditedDonor = (updated: Donor) => {
    setDonors((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    setEditingDonor(null);
    showToast('Profil Diperbarui', `Data pendonor ${updated.name} berhasil disimpan.`);
  };

  const handleDeleteDonor = (donorId: string) => {
    if (donors.length <= 1) return;
    setDonors((prev) => {
      const next = prev.filter((d) => d.id !== donorId);
      if (selectedDonorId === donorId && next[0]) {
        setSelectedDonorId(next[0].id);
      }
      return next;
    });
    showToast('Pendonor Dihapus', 'Profil pendonor dihapus dari direktori lokal.');
  };

  const handleRecordDonationToday = (donorId: string, location = 'UTD PMI', note = 'Donor sukarela') => {
    const todayStr = new Date().toISOString().split('T')[0];
    setDonors((prev) =>
      prev.map((d) => {
        if (d.id !== donorId) return d;
        const record = {
          id: `DON-${Date.now()}`,
          date: todayStr,
          location,
          component: 'Whole Blood' as const,
          bags: 1,
          note,
        };
        return {
          ...d,
          lastDonorDate: todayStr,
          donationCount: (d.donationCount || 0) + 1,
          donations: [record, ...(d.donations || [])],
        };
      })
    );
    showToast('Donasi Dicatat', `Kontribusi hari ini (${formatDateID(todayStr)}) ditambahkan ke kartu Anda.`);
  };

  // Handlers: Bookings & Backup
  const handleCreateBooking = (
    utdId: string,
    donorId: string,
    date: string,
    slot: string,
    type: string
  ) => {
    const utd = UTD_LIST.find((u) => u.id === utdId);
    const donor = donors.find((d) => d.id === donorId);
    if (!utd || !donor) return;

    const ticket: BookingTicket = {
      code: `BKG-${Math.floor(10000 + Math.random() * 89999)}`,
      utdId: utd.id,
      utdName: utd.name,
      donorId: donor.id,
      donorName: donor.name,
      donorBlood: donor.bloodType,
      date,
      slot,
      type,
      status: 'Terjadwal',
    };

    setBookings((prev) => [ticket, ...prev]);
    setBookingUtdId(null);
    showToast('Booking Jadwal Berhasil', `Kode Booking ${ticket.code} telah diterbitkan.`);
  };

  const handleCancelBooking = (code: string) => {
    setBookings((prev) =>
      prev.map((b) => (b.code === code ? { ...b, status: 'Dibatalkan' } : b))
    );
    showToast('Booking Dibatalkan', `Tiket ${code} telah ditandai dibatalkan.`);
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'NadiDonor',
      donors,
      requests,
      bookings,
      stockData,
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

  const handleImportBackup = (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText);
      if (Array.isArray(parsed.donors) && parsed.donors.length > 0) {
        setDonors(parsed.donors);
        setSelectedDonorId(parsed.donors[0].id);
      }
      if (Array.isArray(parsed.requests)) setRequests(parsed.requests);
      if (Array.isArray(parsed.bookings)) setBookings(parsed.bookings);
      if (Array.isArray(parsed.stockData)) setStockData(parsed.stockData);
      showToast('Backup Dipulihkan', 'Data NadiDonor berhasil dimuat dari file JSON.');
    } catch {
      showToast('File Tidak Valid', 'Pastikan file JSON adalah hasil ekspor NadiDonor yang sah.', true);
    }
  };

  const handleResetDemoData = () => {
    setDonors(DEFAULT_DONORS);
    setRequests(DEFAULT_REQUESTS);
    setBookings([]);
    setStockData(DEFAULT_STOCK_DATA);
    setSelectedDonorId(DEFAULT_DONORS[0].id);
    setHighlightedRequestId('');
    showToast('Data Direset', 'Seluruh data dikembalikan ke kondisi awal NadiDonor.');
  };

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
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <HeaderNav
        activeTab={activeTab}
        onSwitchTab={switchTab}
        appTheme={appTheme}
        onSetTheme={setAppTheme}
        openRequestCount={openRequestCount}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {activeTab === 'bursa' && (
          <BursaView
            stockData={stockData}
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
            onDeleteRequest={handleDeleteRequest}
            onCopyText={copyText}
          />
        )}

        {activeTab === 'daftar' && (
          <DaftarView
            donors={donors}
            onRegisterDonor={handleRegisterDonor}
            onSelectDonorCard={(id) => {
              setSelectedDonorId(id);
              switchTab('kartu');
            }}
            onOpenEditDonor={(d) => setEditingDonor(d)}
            onDeleteDonor={handleDeleteDonor}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'request' && <RequestView onCreateRequest={handleCreateRequest} />}

        {activeTab === 'kartu' && (
          <KartuView
            donors={donors}
            selectedDonorId={selectedDonorId}
            onSelectDonor={setSelectedDonorId}
            cardSkin={cardSkin}
            onSetCardSkin={setCardSkin}
            appTheme={appTheme}
            onRecordDonationToday={handleRecordDonationToday}
            onCopyText={copyText}
            onOpenQrVerify={(d) => setQrVerifyDonor(d)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'utd' && (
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
          />
        )}
      </main>

      {/* Modals */}
      <HelpDonorModal
        request={activeHelpRequest}
        donors={donors}
        onClose={() => setHelpRequestId(null)}
        onConfirm={(reqId, name, blood, phone) => {
          applyDonorPledgeToRequest(reqId, name, blood, phone);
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
        onClose={() => setMatchRequestId(null)}
        onQuickPledge={(reqId, donor) => {
          applyDonorPledgeToRequest(reqId, donor.name, donor.bloodType, donor.phone);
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
    </div>
  );
}
