import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BLOOD_TYPES } from '../constants/nadidonor';
import type {
  AboGroup,
  AuthUser,
  BloodType,
  ChatSettings,
  Donor,
  RhFactor,
  SiteSettings,
  TabId,
} from '../types/nadidonor';
import type { StartChatPayload } from '../hooks/useDirectChat';
import {
  QUICK_CITIES,
  canonicalPhoneKey,
  normalizePhoneToken,
  parseDonorImportText,
  type ParsedDonorRow,
} from '../utils/donorImport';
import { calculateAge, calculateEligibility, formatDateID } from '../utils/medical';
import { buildDonorWaLink } from '../utils/whatsappChat';

export interface SingleDonorRegisterInput {
  donor: Omit<Donor, 'id' | 'registeredAt' | 'donations'>;
  linkToMyAccount: boolean;
}

export interface BulkDonorItemInput {
  name: string;
  phone: string;
  city: string;
  bloodType: BloodType;
  conflictAction?: 'keep_existing' | 'replace_existing';
}

interface DaftarViewProps {
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  donors: Donor[];
  onRegisterDonor: (
    donor: Omit<Donor, 'id' | 'registeredAt' | 'donations'>,
    linkToMyAccount?: boolean,
    duplicateStrategy?: 'keep_existing' | 'replace_existing'
  ) => Promise<{ ok: boolean; conflictDonor?: Donor }>;
  onBulkRegisterDonors: (
    entries: BulkDonorItemInput[],
    defaultCity: string,
    defaultBloodType: BloodType
  ) => Promise<boolean>;
  onSelectDonorCard: (donorId: string) => void;
  onOpenEditDonor: (donor: Donor) => void;
  onDeleteDonor: (donorId: string) => void;
  onClaimDonor: (donor: Donor) => Promise<boolean>;
  onStartClaimRegister: (donor: Donor) => void;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
  onSwitchTab: (tab: TabId) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
  chatSettings: ChatSettings;
  siteSettings: SiteSettings;
  onStartDirectChat: (payload: StartChatPayload) => void;
}

export const DaftarView: React.FC<DaftarViewProps> = ({
  currentUser,
  isAuthLoading = false,
  donors,
  onRegisterDonor,
  onBulkRegisterDonors,
  onSelectDonorCard,
  onOpenEditDonor,
  onDeleteDonor,
  onClaimDonor,
  onStartClaimRegister,
  onOpenAuthModal,
  onShowToast,
  chatSettings,
  siteSettings,
  onStartDirectChat,
}) => {
  const [subTab, setSubTab] = useState<'form' | 'directory'>('form');
  const [entryMode, setEntryMode] = useState<'single' | 'bulk'>('single');

  // Single Donor Form State (Name & Phone mandatory; rest optional or 1-click)
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Kab. Landak');
  const [bloodType, setBloodType] = useState<BloodType>('O+');
  const [linkToMyAccount, setLinkToMyAccount] = useState(false);

  // Optional Medical Fields
  const [showOptionalMedical, setShowOptionalMedical] = useState(false);
  const [nik, setNik] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'Laki-laki' | 'Perempuan'>('Laki-laki');
  const [weight, setWeight] = useState('');
  const [lastDonorDate, setLastDonorDate] = useState('');
  const [donorAvailable, setDonorAvailable] = useState(true);
  const [donorUnavailableReason, setDonorUnavailableReason] = useState('');

  // Bulk Import State (Text, CSV, TSV, TXT, JSON)
  const [bulkText, setBulkText] = useState('');
  const [bulkDefaultCity, setBulkDefaultCity] = useState('Kab. Landak');
  const [bulkDefaultBlood, setBulkDefaultBlood] = useState<BloodType>('O+');
  const [parsedRows, setParsedRows] = useState<ParsedDonorRow[]>([]);
  const [rowConflictActions, setRowConflictActions] = useState<
    Record<string, 'keep_existing' | 'replace_existing'>
  >({});
  const [importingBulk, setImportingBulk] = useState(false);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);

  // Single Donor Duplicate Phone Conflict Modal State
  const [pendingSingleConflict, setPendingSingleConflict] = useState<{
    existing: Donor;
    incoming: Omit<Donor, 'id' | 'registeredAt' | 'donations'>;
    linkToMyAccount: boolean;
  } | null>(null);
  const [resolvingSingleConflict, setResolvingSingleConflict] = useState(false);

  // Claim Unowned Directory Donor Modal State
  const [pendingClaimDonor, setPendingClaimDonor] = useState<Donor | null>(null);
  const [claimingDonor, setClaimingDonor] = useState(false);

  // Directory Filter State
  const [dirSearch, setDirSearch] = useState('');
  const [dirBloodFilter, setDirBloodFilter] = useState<BloodType | 'ALL'>('ALL');
  const [dirCityFilter, setDirCityFilter] = useState('ALL');
  const [dirOnlyReady, setDirOnlyReady] = useState(false);

  const myLinkedDonor = useMemo(() => {
    if (!currentUser) return null;
    return (
      donors.find((d) => d.id === currentUser.linkedDonorId || d.ownerUserId === currentUser.id) || null
    );
  }, [currentUser, donors]);

  // If user has no linked personal card yet, default linkToMyAccount to true & prefill once
  useEffect(() => {
    if (!currentUser) {
      setLinkToMyAccount(false);
      return;
    }
    const noPersonalCardYet = !myLinkedDonor;
    setLinkToMyAccount(noPersonalCardYet);
    if (noPersonalCardYet) {
      setName((prev) => prev || currentUser.name || '');
      setPhone((prev) => prev || currentUser.phone || '');
      setCity((prev) => (prev && prev !== 'Kab. Landak' ? prev : currentUser.city || 'Kab. Landak'));
      if (currentUser.bloodType) setBloodType(currentUser.bloodType);
      setDonorAvailable(currentUser.donorAvailable !== false);
      setDonorUnavailableReason(currentUser.donorUnavailableReason || '');
    }
    if (currentUser.city) {
      setBulkDefaultCity((prev) => (prev === 'Kab. Landak' ? currentUser.city || 'Kab. Landak' : prev));
    }
  }, [currentUser, myLinkedDonor]);

  const age = useMemo(() => calculateAge(dob), [dob]);
  const parsedWeight = useMemo(() => parseFloat(weight), [weight]);
  const elig = useMemo(
    () => calculateEligibility(lastDonorDate, donorAvailable),
    [lastDonorDate, donorAvailable]
  );

  const cityQuickChoices = useMemo(() => {
    const list: string[] = [...QUICK_CITIES];
    if (currentUser?.city && !list.includes(currentUser.city)) {
      list.unshift(currentUser.city);
    }
    return list;
  }, [currentUser?.city]);

  const directoryCities = useMemo(() => {
    const set = new Set<string>();
    donors.forEach((d) => {
      if (d.city?.trim()) set.add(d.city.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [donors]);

  const filteredDonors = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return donors.filter((d) => {
      if (dirBloodFilter !== 'ALL' && d.bloodType !== dirBloodFilter) return false;
      if (dirCityFilter !== 'ALL' && (d.city || '').trim().toLowerCase() !== dirCityFilter.toLowerCase()) {
        return false;
      }
      if (dirOnlyReady && !calculateEligibility(d.lastDonorDate, d.donorAvailable).eligible) return false;
      if (q) {
        const hay = `${d.name} ${d.id} ${d.city} ${d.phone} ${d.bloodType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [donors, dirSearch, dirBloodFilter, dirCityFilter, dirOnlyReady]);

  const handleNikChange = (val: string) => {
    setNik(val.replace(/\D/g, '').slice(0, 16));
  };

  const resetForm = () => {
    const shouldPrefill = Boolean(currentUser && !myLinkedDonor);
    setName(shouldPrefill ? currentUser!.name || '' : '');
    setPhone(shouldPrefill ? currentUser!.phone || '' : '');
    setCity(shouldPrefill ? currentUser!.city || 'Kab. Landak' : 'Kab. Landak');
    setBloodType(shouldPrefill && currentUser!.bloodType ? currentUser!.bloodType : 'O+');
    setNik('');
    setDob('');
    setGender('Laki-laki');
    setWeight('');
    setLastDonorDate('');
    setDonorAvailable(shouldPrefill ? currentUser!.donorAvailable !== false : true);
    setDonorUnavailableReason(shouldPrefill ? currentUser!.donorUnavailableReason || '' : '');
  };

  const existingDonorByPhoneMap = useMemo(() => {
    const map = new Map<string, Donor>();
    for (const d of donors) {
      const key = canonicalPhoneKey(d.phone);
      if (key && !map.has(key)) map.set(key, d);
    }
    return map;
  }, [donors]);

  const singleMatchedExisting = useMemo(() => {
    const key = canonicalPhoneKey(phone);
    if (!key) return null;
    return existingDonorByPhoneMap.get(key) || null;
  }, [phone, existingDonorByPhoneMap]);

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onShowToast('Masuk Diperlukan', 'Silakan masuk akun terlebih dahulu untuk menambahkan pendonor.', true);
      onOpenAuthModal('login');
      return;
    }

    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (cleanName.length < 2 || !canonicalPhoneKey(cleanPhone)) {
      onShowToast(
        'Nama & Nomor HP Wajib Diisi',
        'Masukkan nama pendonor (min. 2 huruf) dan nomor HP aktif (min. 6 angka).',
        true
      );
      return;
    }

    if (nik && nik.length !== 16) {
      onShowToast('NIK Tidak Lengkap', 'Jika diisi, NIK harus tepat 16 digit angka (atau kosongkan).', true);
      return;
    }

    if (!Number.isNaN(parsedWeight) && parsedWeight > 0 && parsedWeight < 45) {
      onShowToast('Berat Badan Minimal 45 kg', 'Kosongkan atau isi >= 45 kg.', true);
      return;
    }

    const incomingPayload: Omit<Donor, 'id' | 'registeredAt' | 'donations'> = {
      name: cleanName,
      nik,
      dob,
      gender,
      weight: !Number.isNaN(parsedWeight) && parsedWeight > 0 ? parsedWeight : 0,
      bloodType,
      phone: cleanPhone,
      city: city.trim() || 'Kab. Landak',
      lastDonorDate,
      donationCount: lastDonorDate ? 1 : 0,
      donorAvailable,
      donorUnavailableReason: donorAvailable ? '' : donorUnavailableReason.trim(),
    };
    const shouldLink = !myLinkedDonor && linkToMyAccount;

    // Immediate client check so user gets conflict choice modal right away
    if (singleMatchedExisting) {
      setPendingSingleConflict({
        existing: singleMatchedExisting,
        incoming: incomingPayload,
        linkToMyAccount: shouldLink,
      });
      return;
    }

    const res = await onRegisterDonor(incomingPayload, shouldLink);
    if (res.conflictDonor) {
      setPendingSingleConflict({
        existing: res.conflictDonor,
        incoming: incomingPayload,
        linkToMyAccount: shouldLink,
      });
      return;
    }
    if (res.ok) {
      resetForm();
    }
  };

  const handleResolveSingleConflict = async (choice: 'keep_existing' | 'replace_existing') => {
    if (!pendingSingleConflict) return;
    setResolvingSingleConflict(true);
    try {
      const res = await onRegisterDonor(
        pendingSingleConflict.incoming,
        pendingSingleConflict.linkToMyAccount,
        choice
      );
      if (res.ok) {
        setPendingSingleConflict(null);
        resetForm();
      }
    } finally {
      setResolvingSingleConflict(false);
    }
  };

  // Parse bulk text whenever user clicks Parse or uploads a file
  const handleParseBulkText = (textOverride?: string) => {
    const source = textOverride !== undefined ? textOverride : bulkText;
    const rows = parseDonorImportText(source, bulkDefaultCity, bulkDefaultBlood);
    setParsedRows(rows);
    if (rows.length === 0 && source.trim()) {
      onShowToast(
        'Belum Ada Data Terbaca',
        'Pastikan setiap baris memuat minimal Nama dan Nomor HP (contoh: Budi - 081234567890).',
        true
      );
    } else if (rows.length > 0) {
      onShowToast('Data Terbaca', `${rows.length} baris berhasil diproses. Periksa pratinjau lalu simpan.`);
    }
  };

  const handleBulkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setBulkText(content);
      handleParseBulkText(content);
    } catch {
      onShowToast('Gagal Membaca File', 'Pastikan file berformat CSV, TSV, TXT, atau JSON.', true);
    } finally {
      if (bulkFileInputRef.current) bulkFileInputRef.current.value = '';
    }
  };

  const applyCityToAllRows = (targetCity: string) => {
    const trimmed = targetCity.trim() || 'Kab. Landak';
    setBulkDefaultCity(trimmed);
    setParsedRows((prev) => prev.map((r) => ({ ...r, city: trimmed })));
  };

  const applyBloodToAllRows = (targetBlood: BloodType) => {
    setBulkDefaultBlood(targetBlood);
    setParsedRows((prev) => prev.map((r) => ({ ...r, bloodType: targetBlood })));
  };

  const updateParsedRow = (
    rowKey: string,
    patch: Partial<Pick<ParsedDonorRow, 'name' | 'phone' | 'city' | 'bloodType'>>
  ) => {
    setParsedRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const next = { ...r, ...patch };
        const cleanDigits = normalizePhoneToken(next.phone) || next.phone.replace(/\D/g, '');
        return {
          ...next,
          valid: next.name.trim().length >= 2 && cleanDigits.length >= 6,
        };
      })
    );
  };

  const addEmptyPreviewRow = () => {
    setParsedRows((prev) => [
      ...prev,
      {
        rowKey: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: '',
        phone: '',
        city: bulkDefaultCity || 'Kab. Landak',
        bloodType: bulkDefaultBlood,
        valid: false,
      },
    ]);
  };

  const validParsedRows = useMemo(() => parsedRows.filter((r) => r.valid), [parsedRows]);

  // Detect duplicate phone conflicts against existing directory AND within the uploaded batch
  const bulkConflictInfo = useMemo(() => {
    const infoByRowKey: Record<
      string,
      {
        kind: 'existing' | 'batch';
        otherName: string;
        otherBlood: BloodType;
        otherCity: string;
        otherId?: string;
        otherRowNumber?: number;
        lockedByOtherAccount?: boolean;
      }
    > = {};

    const firstRowByPhone = new Map<string, { row: ParsedDonorRow; rowNumber: number }>();

    parsedRows.forEach((row, idx) => {
      if (!row.valid) return;
      const key = canonicalPhoneKey(row.phone);
      if (!key) return;

      const existing = existingDonorByPhoneMap.get(key);
      if (existing) {
        const lockedByOtherAccount = Boolean(
          existing.ownerUserId &&
            currentUser &&
            existing.ownerUserId !== currentUser.id &&
            currentUser.role !== 'admin'
        );
        infoByRowKey[row.rowKey] = {
          kind: 'existing',
          otherName: existing.name,
          otherBlood: existing.bloodType,
          otherCity: existing.city,
          otherId: existing.id,
          lockedByOtherAccount,
        };
        return;
      }

      const prior = firstRowByPhone.get(key);
      if (prior) {
        infoByRowKey[row.rowKey] = {
          kind: 'batch',
          otherName: prior.row.name,
          otherBlood: prior.row.bloodType,
          otherCity: prior.row.city,
          otherRowNumber: prior.rowNumber,
        };
      } else {
        firstRowByPhone.set(key, { row, rowNumber: idx + 1 });
      }
    });

    return infoByRowKey;
  }, [parsedRows, existingDonorByPhoneMap, currentUser]);

  const conflictRowKeys = useMemo(() => Object.keys(bulkConflictInfo), [bulkConflictInfo]);

  const setAllConflictActions = (action: 'keep_existing' | 'replace_existing') => {
    const next: Record<string, 'keep_existing' | 'replace_existing'> = {};
    for (const key of conflictRowKeys) {
      const info = bulkConflictInfo[key];
      if (action === 'replace_existing' && info?.lockedByOtherAccount) {
        next[key] = 'keep_existing';
      } else {
        next[key] = action;
      }
    }
    setRowConflictActions(next);
  };

  const handleSubmitBulk = async () => {
    if (!currentUser) {
      onShowToast('Masuk Diperlukan', 'Silakan masuk akun terlebih dahulu untuk mengimpor pendonor.', true);
      onOpenAuthModal('login');
      return;
    }
    if (validParsedRows.length === 0) {
      onShowToast('Belum Ada Baris Valid', 'Minimal isi Nama dan Nomor HP yang valid.', true);
      return;
    }
    setImportingBulk(true);
    try {
      const ok = await onBulkRegisterDonors(
        validParsedRows.map((r) => ({
          name: r.name.trim(),
          phone: r.phone.trim(),
          city: r.city.trim() || bulkDefaultCity || 'Kab. Landak',
          bloodType: r.bloodType,
          conflictAction: bulkConflictInfo[r.rowKey]
            ? rowConflictActions[r.rowKey] || 'keep_existing'
            : undefined,
        })),
        bulkDefaultCity || 'Kab. Landak',
        bulkDefaultBlood
      );
      if (ok) {
        setBulkText('');
        setParsedRows([]);
        setRowConflictActions({});
        setSubTab('directory');
      }
    } finally {
      setImportingBulk(false);
    }
  };

  const previewAvatar = linkToMyAccount && !myLinkedDonor ? currentUser?.avatarUrl : undefined;
  const previewInitials = (name.trim() || 'ND')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  // Keep Abo/Rh synced with bloodType helper for TypeScript cleanliness
  const _abo: AboGroup = (bloodType.slice(0, -1) as AboGroup) || 'O';
  const _rh: RhFactor = bloodType.endsWith('-') ? '-' : '+';
  void _abo;
  void _rh;

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="fluid-h1 font-extrabold">Tambah &amp; Direktori Pendonor Darah</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Tambahkan pendonor satu per satu atau impor massal dari teks, WhatsApp, CSV, TSV, dan file daftar lainnya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="surface-inset p-1 rounded-xl flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSubTab('form')}
              className="px-3 py-1.5 rounded-lg text-xs font-extrabold transition whitespace-nowrap"
              style={
                subTab === 'form'
                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              Tambah Pendonor
            </button>
            <button
              type="button"
              onClick={() => setSubTab('directory')}
              className="px-3 py-1.5 rounded-lg text-xs font-extrabold transition whitespace-nowrap tabular-nums"
              style={
                subTab === 'directory'
                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              Direktori Pendonor ({donors.length})
            </button>
          </div>
        </div>
      </div>

      {subTab === 'form' ? (
        isAuthLoading ? (
          <div
            className="space-y-4"
            role="status"
            aria-busy="true"
            aria-label="Memeriksa sesi pendaftaran pendonor"
          >
            <div className="surface-card rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
              <div className="h-10 w-64 rounded-xl auth-skeleton" />
              <div className="h-5 w-44 rounded-full auth-skeleton" />
            </div>
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="space-y-2">
                <div className="h-5 w-52 rounded-lg auth-skeleton" />
                <div className="h-3.5 w-72 max-w-full rounded-md auth-skeleton" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="h-11 rounded-xl auth-skeleton" />
                <div className="h-11 rounded-xl auth-skeleton" />
                <div className="h-11 rounded-xl auth-skeleton" />
                <div className="h-11 rounded-xl auth-skeleton" />
              </div>
              <div className="flex justify-end">
                <div className="h-11 w-48 rounded-xl auth-skeleton" />
              </div>
            </div>
          </div>
        ) : !currentUser ? (
          <div className="surface-card rounded-3xl p-6 sm:p-10 text-center max-w-2xl mx-auto space-y-4">
            <span className="pill-warn px-3 py-1 rounded-full text-[11px] font-extrabold uppercase inline-block">
              Masuk Akun Diperlukan
            </span>
            <h2 className="fluid-h1 font-extrabold">Masuk untuk Menambahkan Pendonor</h2>
            <p className="text-xs sm:text-sm max-w-lg mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Semua pengguna yang sudah masuk dapat menambahkan pendonor satu per satu maupun mengimpor daftar teks/CSV dengan cepat cukup bermodal Nama dan Nomor HP.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onOpenAuthModal('login')}
                className="btn-cta px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold"
              >
                Masuk Akun
              </button>
              <button
                type="button"
                onClick={() => onOpenAuthModal('register')}
                className="btn-tactile px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold"
              >
                Daftar Akun Baru
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Switcher: Tambah Satu per Satu vs Impor Teks / CSV / Lainnya */}
            <div className="surface-card rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
              <div className="surface-inset p-1 rounded-xl grid grid-cols-2 gap-1 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setEntryMode('single')}
                  className="px-4 py-2 rounded-lg text-xs font-extrabold transition whitespace-nowrap"
                  style={
                    entryMode === 'single'
                      ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  Tambah Satu per Satu
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode('bulk')}
                  className="px-4 py-2 rounded-lg text-xs font-extrabold transition whitespace-nowrap"
                  style={
                    entryMode === 'bulk'
                      ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  Impor Teks / CSV / Lainnya
                </button>
              </div>
              {myLinkedDonor && (
                <button
                  type="button"
                  onClick={() => onSelectDonorCard(myLinkedDonor.id)}
                  className="btn-tactile min-h-0 px-3.5 py-2 rounded-xl text-xs font-extrabold"
                >
                  Kartu Saya: {myLinkedDonor.id} ↗
                </button>
              )}
            </div>

            {entryMode === 'single' ? (
              <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
                {/* Single Donor Form Column */}
                <form onSubmit={handleSubmitSingle} className="desk:col-span-7 surface-card rounded-3xl p-4 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-control)' }}>
                    <h2 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                      Input Cepat Pendonor (Wajib Nama &amp; Nomor HP)
                    </h2>
                    {!myLinkedDonor && (
                      <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkToMyAccount}
                          onChange={(e) => setLinkToMyAccount(e.target.checked)}
                          className="w-4 h-4 accent-rose-600 rounded"
                        />
                        <span>Jadikan Kartu Pribadi Saya</span>
                      </label>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="reg-name" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Nama Lengkap Pendonor *
                      </label>
                      <input
                        type="text"
                        id="reg-name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className="w-full rounded-xl px-3.5 py-2.5 text-sm field-control"
                      />
                    </div>

                    <div>
                      <label htmlFor="reg-phone" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                        No. HP / WhatsApp Aktif *
                      </label>
                      <input
                        type="tel"
                        id="reg-phone"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="081256789012"
                        className="w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums field-control"
                      />
                      {singleMatchedExisting && (
                        <p className="mt-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold pill-warn">
                          Nomor HP ini sudah terdaftar atas nama{' '}
                          <strong>{singleMatchedExisting.name}</strong> ({singleMatchedExisting.bloodType} ·{' '}
                          {singleMatchedExisting.city}). Saat disimpan, Anda dapat memilih data mana yang dipakai.
                        </p>
                      )}
                    </div>

                    {/* 1-Click Blood Type Selector */}
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        Golongan Darah (1x Klik)
                      </label>
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                        {BLOOD_TYPES.map((bt) => {
                          const active = bloodType === bt;
                          return (
                            <button
                              key={bt}
                              type="button"
                              onClick={() => setBloodType(bt)}
                              className="py-2 rounded-xl text-xs font-extrabold transition tabular-nums"
                              style={
                                active
                                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                                  : { background: 'var(--surface-inset)', color: 'var(--text-primary)' }
                              }
                            >
                              {bt}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* City + 1-Click Chips */}
                    <div className="sm:col-span-2 space-y-2">
                      <label htmlFor="reg-city" className="block text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                        Kota / Kabupaten Domisili (Ketik atau 1x Klik)
                      </label>
                      <input
                        type="text"
                        id="reg-city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Kab. Landak / Pontianak"
                        className="w-full rounded-xl px-3.5 py-2.5 text-sm field-control"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {cityQuickChoices.map((c) => {
                          const selected = city.trim().toLowerCase() === c.toLowerCase();
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setCity(c)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold transition"
                              style={
                                selected
                                  ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                                  : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }
                              }
                            >
                              {c}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Donor Availability Opt-Out Toggle */}
                  <div className="surface-inset rounded-2xl p-3.5 space-y-2.5">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!donorAvailable}
                        onChange={(e) => setDonorAvailable(!e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="text-xs font-extrabold block">
                          Nonaktifkan status pendonor (saat ini tidak bisa mendonor)
                        </span>
                        <span className="text-[11px] block mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                          Pendonor tetap tercatat di sistem namun ditandai &ldquo;Tidak Bisa Donor&rdquo; sampai diaktifkan kembali.
                        </span>
                      </span>
                    </label>
                    {!donorAvailable && (
                      <input
                        type="text"
                        maxLength={140}
                        value={donorUnavailableReason}
                        onChange={(e) => setDonorUnavailableReason(e.target.value)}
                        placeholder="Catatan / alasan singkat (opsional)"
                        className="w-full rounded-xl px-3 py-2 text-xs field-control"
                      />
                    )}
                  </div>

                  {/* Collapsible Optional Biometrics */}
                  <div className="surface-inset rounded-2xl p-3.5">
                    <button
                      type="button"
                      onClick={() => setShowOptionalMedical((v) => !v)}
                      className="w-full flex items-center justify-between text-xs font-extrabold"
                    >
                      <span>Data Medis Lengkap (Opsional: NIK, Tgl Lahir, Berat Badan, Donor Terakhir)</span>
                      <span style={{ color: 'var(--accent)' }}>{showOptionalMedical ? 'Tutup ▲' : 'Buka ▼'}</span>
                    </button>

                    {showOptionalMedical && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-control)' }}>
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                            NIK (16 Digit, Opsional)
                          </label>
                          <input
                            type="text"
                            maxLength={16}
                            inputMode="numeric"
                            value={nik}
                            onChange={(e) => handleNikChange(e.target.value)}
                            placeholder="Kosongkan jika tidak ada"
                            className="w-full rounded-xl px-3 py-2 text-xs tabular-nums field-control"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                            Tanggal Lahir (Opsional)
                          </label>
                          <input
                            type="date"
                            value={dob}
                            onChange={(e) => setDob(e.target.value)}
                            className="w-full rounded-xl px-3 py-2 text-xs tabular-nums field-control"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                            Jenis Kelamin
                          </label>
                          <select
                            value={gender}
                            onChange={(e) => setGender(e.target.value as 'Laki-laki' | 'Perempuan')}
                            className="w-full rounded-xl px-3 py-2 text-xs font-semibold field-control"
                          >
                            <option value="Laki-laki">Laki-laki</option>
                            <option value="Perempuan">Perempuan</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                            Berat Badan (kg, Opsional)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step={0.5}
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            placeholder="Opsional (min. 45 jika diisi)"
                            className="w-full rounded-xl px-3 py-2 text-xs tabular-nums field-control"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                            Tanggal Donor Terakhir (Opsional)
                          </label>
                          <input
                            type="date"
                            value={lastDonorDate}
                            onChange={(e) => setLastDonorDate(e.target.value)}
                            className="w-full rounded-xl px-3 py-2 text-xs tabular-nums field-control"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-1 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold btn-tactile"
                    >
                      Reset Form
                    </button>
                    <button
                      type="submit"
                      className="w-full sm:w-auto px-6 py-3 rounded-xl text-xs sm:text-sm font-extrabold btn-cta"
                    >
                      {!myLinkedDonor && linkToMyAccount
                        ? 'Simpan & Terbitkan Kartu Pribadi'
                        : 'Tambahkan Pendonor'}
                    </button>
                  </div>
                </form>

                {/* Live Mini Preview */}
                <div className="desk:col-span-5 space-y-4 desk:sticky desk:top-20">
                  <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs sm:text-sm font-extrabold">Pratinjau Kartu Pendonor</h3>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                          elig.unavailable ? 'pill-crit' : elig.eligible ? 'pill-ok' : 'pill-warn'
                        }`}
                      >
                        {elig.label}
                      </span>
                    </div>

                    <div className="rounded-2xl bg-gradient-to-br from-rose-600 via-red-700 to-slate-900 text-white p-5 shadow-xl relative overflow-hidden">
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-[10px] uppercase tracking-widest text-white/75 font-bold block">
                            NadiDonor Official ID
                          </span>
                          <span className="text-sm font-extrabold">Kartu Pendonor Digital</span>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-white text-rose-600 flex items-center justify-center font-extrabold text-xl tabular-nums shadow">
                          {bloodType}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-white/30 bg-white/15 flex items-center justify-center font-extrabold text-sm">
                          {previewAvatar ? (
                            <img
                              src={previewAvatar}
                              alt={name || 'Profil'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{previewInitials}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] uppercase text-white/70 block">Nama Lengkap Pendonor</span>
                          <p className="text-base sm:text-lg font-extrabold truncate">
                            {name.trim() || 'Nama Pendonor'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-white/20 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-[10px] text-white/70 block">Domisili</span>
                          <span className="font-bold truncate block">{city.trim() || '-'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-white/70 block">Kontak</span>
                          <span className="font-bold tabular-nums truncate block">{phone.trim() || '-'}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-white/70 block">Biometrik</span>
                          <span className="font-bold tabular-nums">
                            {!Number.isNaN(parsedWeight) && parsedWeight > 0 ? `${parsedWeight} kg` : '-'} /{' '}
                            {age !== null ? `${age} th` : '-'}
                          </span>
                        </div>
                      </div>
                      <p className="mt-2.5 text-[9px] text-center tracking-wide text-white/75 font-semibold">
                        Kartu Digital Resmi · Dicetak di https://nadidonor.my.id
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Bulk Text / CSV / TSV / File Importer */
              <div className="space-y-5">
                <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
                  {/* Left: Text Paste & File Upload */}
                  <div className="desk:col-span-6 surface-card rounded-3xl p-4 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="fluid-h2 font-extrabold">Tempel Teks atau Unggah CSV / File</h2>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          Mendukung daftar WhatsApp, baris teks nama &amp; HP, salinan Excel/Sheets, CSV, TSV, TXT, maupun JSON.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const sample =
                            '1. Budi Santoso - 081234567890 - Pontianak - O+\nSiti Aminah, 085211223344, Kab. Landak, A+\nAndi Wijaya | 081399887766\nRina Kusuma 082198765432 (Ngabang) AB+';
                          setBulkText(sample);
                          handleParseBulkText(sample);
                        }}
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold"
                      >
                        Isi Contoh Format
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={bulkFileInputRef}
                        type="file"
                        accept=".csv,.tsv,.txt,.json,text/csv,text/plain,application/json"
                        onChange={(e) => void handleBulkFileUpload(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => bulkFileInputRef.current?.click()}
                        className="btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold"
                      >
                        Unggah File (.csv / .tsv / .txt / .json)
                      </button>
                      {bulkText && (
                        <button
                          type="button"
                          onClick={() => {
                            setBulkText('');
                            setParsedRows([]);
                          }}
                          className="btn-tactile px-3 py-2 rounded-xl text-xs font-bold"
                        >
                          Bersihkan
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Tempel Teks Daftar Nama &amp; Nomor HP di Sini:
                      </label>
                      <textarea
                        rows={7}
                        value={bulkText}
                        onChange={(e) => setBulkText(e.target.value)}
                        placeholder={
                          'Contoh bebas:\nBudi Santoso - 081234567890\nSiti Aminah, 085211223344, Ngabang, A+\natau salin langsung kolom dari Excel / CSV...'
                        }
                        className="w-full rounded-2xl p-3.5 text-xs sm:text-sm font-mono field-control"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleParseBulkText()}
                      className="btn-cta w-full py-3 rounded-xl text-xs sm:text-sm font-extrabold"
                    >
                      Baca &amp; Pratinjau Daftar Pendonor
                    </button>
                  </div>

                  {/* Right: 1-Click Domisili & Golongan Darah Controls */}
                  <div className="desk:col-span-6 surface-card rounded-3xl p-4 sm:p-6 space-y-4">
                    <div>
                      <h2 className="fluid-h2 font-extrabold">Atur Domisili &amp; Gol. Darah 1x Klik</h2>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        Jika daftar teks/CSV tidak memuat kota atau golongan darah, pilih di bawah lalu klik sekali untuk menerapkan ke seluruh daftar sekaligus.
                      </p>
                    </div>

                    {/* 1-Click Domisili */}
                    <div className="surface-inset rounded-2xl p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">1. Domisili Bawaan &amp; Massal</span>
                        <button
                          type="button"
                          onClick={() => applyCityToAllRows(bulkDefaultCity)}
                          className="btn-cta min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold"
                        >
                          1x Klik Terapkan ke Semua
                        </button>
                      </div>
                      <input
                        type="text"
                        value={bulkDefaultCity}
                        onChange={(e) => setBulkDefaultCity(e.target.value)}
                        placeholder="Contoh: Kab. Landak"
                        className="w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm field-control"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {cityQuickChoices.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => applyCityToAllRows(c)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold transition"
                            style={
                              bulkDefaultCity.trim().toLowerCase() === c.toLowerCase()
                                ? { background: 'var(--accent)', color: '#ffffff' }
                                : { background: 'var(--surface-card)', color: 'var(--text-secondary)' }
                            }
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 1-Click Blood Type */}
                    <div className="surface-inset rounded-2xl p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">2. Golongan Darah Bawaan &amp; Massal</span>
                        <button
                          type="button"
                          onClick={() => applyBloodToAllRows(bulkDefaultBlood)}
                          className="btn-cta min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold"
                        >
                          1x Klik Terapkan ({bulkDefaultBlood}) ke Semua
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {BLOOD_TYPES.map((bt) => {
                          const active = bulkDefaultBlood === bt;
                          return (
                            <button
                              key={bt}
                              type="button"
                              onClick={() => applyBloodToAllRows(bt)}
                              className="py-2 rounded-xl text-xs font-extrabold transition tabular-nums"
                              style={
                                active
                                  ? { background: 'var(--accent)', color: '#ffffff', boxShadow: 'var(--shadow-cta)' }
                                  : { background: 'var(--surface-card)', color: 'var(--text-primary)' }
                              }
                            >
                              {bt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Parsed Preview & Edit Table */}
                {parsedRows.length > 0 && (
                  <div className="surface-card rounded-3xl p-4 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="fluid-h2 font-extrabold">
                          Pratinjau Pendonor Siap Impor ({validParsedRows.length} Valid dari {parsedRows.length} Baris)
                        </h3>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          Anda masih dapat mengedit nama, nomor HP, domisili, atau golongan darah langsung di tabel sebelum disimpan.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={addEmptyPreviewRow}
                          className="btn-tactile px-3.5 py-2 rounded-xl text-xs font-extrabold"
                        >
                          + Tambah Baris
                        </button>
                        <button
                          type="button"
                          disabled={importingBulk || validParsedRows.length === 0}
                          onClick={() => void handleSubmitBulk()}
                          className="btn-cta px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold disabled:opacity-60"
                        >
                          {importingBulk
                            ? 'Menyimpan...'
                            : `Simpan Semua Pendonor (${validParsedRows.length})`}
                        </button>
                      </div>
                    </div>

                    {conflictRowKeys.length > 0 && (
                      <div className="surface-inset rounded-2xl p-4 space-y-2.5 border" style={{ borderColor: 'var(--accent)' }}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs sm:text-sm font-extrabold" style={{ color: 'var(--accent)' }}>
                              Terdeteksi {conflictRowKeys.length} Nomor HP Sama (Bentrok)
                            </p>
                            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              Nomor HP tidak boleh ganda. Pilih di tiap baris apakah ingin mempertahankan{' '}
                              <strong>Data Lama</strong> atau memperbarui dengan <strong>Data Baru</strong>.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAllConflictActions('keep_existing')}
                              className="btn-tactile min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold"
                            >
                              Semua: Simpan Data Lama
                            </button>
                            <button
                              type="button"
                              onClick={() => setAllConflictActions('replace_existing')}
                              className="btn-cta min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold"
                            >
                              Semua: Simpan Data Baru
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b" style={{ borderColor: 'var(--border-control)', color: 'var(--text-muted)' }}>
                            <th className="py-2 px-2">No</th>
                            <th className="py-2 px-2">Nama *</th>
                            <th className="py-2 px-2">No. HP / WA *</th>
                            <th className="py-2 px-2">Domisili</th>
                            <th className="py-2 px-2">Gol. Darah</th>
                            <th className="py-2 px-2 text-right">Status &amp; Pilihan Data</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: 'var(--border-control)' }}>
                          {parsedRows.map((row, idx) => {
                            const conflict = bulkConflictInfo[row.rowKey];
                            const selectedAction = rowConflictActions[row.rowKey] || 'keep_existing';
                            return (
                              <tr key={row.rowKey}>
                                <td className="py-2 px-2 tabular-nums font-bold align-top pt-3" style={{ color: 'var(--text-muted)' }}>
                                  {idx + 1}
                                </td>
                                <td className="py-2 px-2 min-w-[160px] align-top">
                                  <input
                                    type="text"
                                    value={row.name}
                                    onChange={(e) => updateParsedRow(row.rowKey, { name: e.target.value })}
                                    placeholder="Nama lengkap"
                                    className="field-control w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                  />
                                  {conflict && (
                                    <p className="text-[10px] mt-1 font-bold" style={{ color: 'var(--accent)' }}>
                                      {conflict.kind === 'existing'
                                        ? `Lama (${conflict.otherId}): ${conflict.otherName} · ${conflict.otherBlood} · ${conflict.otherCity}`
                                        : `Sama dgn baris #${conflict.otherRowNumber}: ${conflict.otherName} · ${conflict.otherBlood}`}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2 px-2 min-w-[140px] align-top">
                                  <input
                                    type="tel"
                                    value={row.phone}
                                    onChange={(e) => updateParsedRow(row.rowKey, { phone: e.target.value })}
                                    placeholder="0812..."
                                    className="field-control w-full rounded-lg px-2.5 py-1.5 text-xs tabular-nums"
                                  />
                                </td>
                                <td className="py-2 px-2 min-w-[140px] align-top">
                                  <input
                                    type="text"
                                    value={row.city}
                                    onChange={(e) => updateParsedRow(row.rowKey, { city: e.target.value })}
                                    placeholder="Domisili"
                                    className="field-control w-full rounded-lg px-2.5 py-1.5 text-xs"
                                  />
                                </td>
                                <td className="py-2 px-2 min-w-[95px] align-top">
                                  <select
                                    value={row.bloodType}
                                    onChange={(e) =>
                                      updateParsedRow(row.rowKey, { bloodType: e.target.value as BloodType })
                                    }
                                    className="field-control w-full rounded-lg px-2 py-1.5 text-xs font-extrabold"
                                  >
                                    {BLOOD_TYPES.map((bt) => (
                                      <option key={bt} value={bt}>
                                        {bt}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="py-2 px-2 text-right whitespace-nowrap align-top">
                                  <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                    {conflict ? (
                                      <div className="inline-flex items-center rounded-lg p-0.5 surface-inset gap-0.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setRowConflictActions((prev) => ({
                                              ...prev,
                                              [row.rowKey]: 'keep_existing',
                                            }))
                                          }
                                          className="px-2 py-1 rounded-md text-[10px] font-extrabold transition"
                                          style={
                                            selectedAction === 'keep_existing'
                                              ? { background: 'var(--surface-strong)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-outset)' }
                                              : { color: 'var(--text-muted)' }
                                          }
                                        >
                                          Simpan Lama
                                        </button>
                                        <button
                                          type="button"
                                          disabled={conflict.lockedByOtherAccount}
                                          title={
                                            conflict.lockedByOtherAccount
                                              ? 'Tertaut ke Kartu Pribadi akun lain (hanya pemilik/Admin yang bisa menimpa)'
                                              : 'Timpa data lama dengan baris ini'
                                          }
                                          onClick={() =>
                                            setRowConflictActions((prev) => ({
                                              ...prev,
                                              [row.rowKey]: 'replace_existing',
                                            }))
                                          }
                                          className="px-2 py-1 rounded-md text-[10px] font-extrabold transition disabled:opacity-40"
                                          style={
                                            selectedAction === 'replace_existing'
                                              ? { background: 'var(--accent)', color: '#ffffff' }
                                              : { color: 'var(--text-muted)' }
                                          }
                                        >
                                          Simpan Baru
                                        </button>
                                      </div>
                                    ) : (
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                          row.valid ? 'pill-ok' : 'pill-warn'
                                        }`}
                                      >
                                        {row.valid ? 'Siap' : 'Cek HP/Nama'}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setParsedRows((prev) => prev.filter((r) => r.rowKey !== row.rowKey))
                                      }
                                      className="btn-tactile min-h-0 px-2 py-1 rounded-lg text-[11px] font-extrabold"
                                      title="Hapus baris"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      ) : (
        /* Registered Donor Directory */
        <div className="space-y-4">
          <div className="surface-card rounded-3xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="Cari nama, ID pendonor, kota, atau nomor WA..."
              className="flex-1 rounded-xl px-3.5 py-2 text-xs sm:text-sm field-control"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={dirCityFilter}
                onChange={(e) => setDirCityFilter(e.target.value)}
                className="rounded-xl px-3 py-2 text-xs font-bold field-control"
                aria-label="Filter Wilayah Pendonor"
              >
                <option value="ALL">Semua Wilayah</option>
                {directoryCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={dirBloodFilter}
                onChange={(e) => setDirBloodFilter(e.target.value as BloodType | 'ALL')}
                className="rounded-xl px-3 py-2 text-xs font-bold field-control"
              >
                <option value="ALL">Semua Golongan</option>
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    Gol. {bt}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer px-2" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={dirOnlyReady}
                  onChange={(e) => setDirOnlyReady(e.target.checked)}
                  className="w-4 h-4 accent-rose-600 rounded"
                />
                <span>Hanya Siap Donor</span>
              </label>
            </div>
          </div>

          {filteredDonors.length === 0 ? (
            <div className="surface-card rounded-3xl p-8 text-center space-y-2">
              <p className="text-sm font-extrabold">Belum ada pendonor yang cocok dengan filter.</p>
              <button
                type="button"
                onClick={() => setSubTab('form')}
                className="px-4 py-2 rounded-xl text-xs font-extrabold btn-cta"
              >
                + Tambah Pendonor Baru
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 desk:grid-cols-3 gap-4">
              {filteredDonors.map((d) => {
                const dElig = calculateEligibility(d.lastDonorDate, d.donorAvailable);
                const dAge = calculateAge(d.dob);
                const canEdit =
                  Boolean(currentUser) &&
                  (currentUser!.role === 'admin' ||
                    currentUser!.linkedDonorId === d.id ||
                    (Boolean(d.ownerUserId) && d.ownerUserId === currentUser!.id) ||
                    (Boolean(d.createdByUserId) && d.createdByUserId === currentUser!.id));
                const isCreatorOwnedDir =
                  Boolean(currentUser) &&
                  Boolean(d.createdByUserId) &&
                  d.createdByUserId === currentUser!.id &&
                  d.id !== currentUser!.linkedDonorId &&
                  (!d.ownerUserId || d.ownerUserId === currentUser!.id);
                const canDelete = Boolean(
                  currentUser && donors.length > 1 && (currentUser.role === 'admin' || isCreatorOwnedDir)
                );
                const showCreatorTag = Boolean(
                  d.createdByUserName && (d.phoneOnlyRegistration || !d.ownerUserId)
                );
                const isClaimable = Boolean(
                  !isAuthLoading && !d.ownerUserId && (!currentUser || !myLinkedDonor)
                );

                return (
                  <article key={d.id} className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          {d.avatarUrl ? (
                            <img
                              src={d.avatarUrl}
                              alt={d.name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-2xl object-cover shrink-0 border"
                              style={{ borderColor: 'var(--border-control)' }}
                            />
                          ) : (
                            <div
                              className="w-11 h-11 rounded-2xl text-white font-extrabold text-base flex items-center justify-center shrink-0 tabular-nums"
                              style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-cta)' }}
                            >
                              {d.bloodType}
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="text-[10px] font-extrabold tabular-nums block" style={{ color: 'var(--text-muted)' }}>
                              {d.id} · Gol. {d.bloodType}
                            </span>
                            <h3 className="text-sm font-extrabold truncate">{d.name}</h3>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                            dElig.unavailable ? 'pill-crit' : dElig.eligible ? 'pill-ok' : 'pill-warn'
                          }`}
                        >
                          {dElig.label}
                        </span>
                      </div>

                      <div className="mt-3 surface-inset rounded-2xl p-3 text-xs space-y-1">
                        <div className="flex justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Domisili:</span>
                          <span className="font-bold">{d.city}</span>
                        </div>
                        <div className="flex justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Kontak WA:</span>
                          <span className="font-bold tabular-nums">{d.phone || '-'}</span>
                        </div>
                        {(d.weight > 0 || dAge !== null) && (
                          <div className="flex justify-between">
                            <span style={{ color: 'var(--text-muted)' }}>Biometrik:</span>
                            <span className="font-bold tabular-nums">
                              {d.weight > 0 ? `${d.weight} kg` : '- kg'} · {dAge ?? '-'} thn
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Donasi:</span>
                          <span className="font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                            {d.donationCount || 0} Kantong · {formatDateID(d.lastDonorDate)}
                          </span>
                        </div>
                        {showCreatorTag && (
                          <div
                            className="flex justify-between items-center gap-2 pt-1 border-t text-[11px]"
                            style={{ borderColor: 'var(--border-control)' }}
                          >
                            <span style={{ color: 'var(--text-muted)' }}>Diinput oleh (No. HP):</span>
                            <span
                              className="font-extrabold truncate max-w-[165px]"
                              style={{ color: 'var(--text-primary)' }}
                              title={`Didaftarkan oleh akun ${d.createdByUserName}`}
                            >
                              {d.createdByUserName}
                            </span>
                          </div>
                        )}
                        {dElig.unavailable && d.donorUnavailableReason && (
                          <div className="pt-1 border-t text-[11px]" style={{ borderColor: 'var(--border-control)', color: 'var(--text-secondary)' }}>
                            Catatan: {d.donorUnavailableReason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                      {(() => {
                        const hasRegisteredAccount = Boolean(d.ownerUserId);
                        const isSelfDonor = Boolean(currentUser && d.ownerUserId === currentUser.id);
                        const canDirectChat =
                          chatSettings.inAppChatEnabled !== false &&
                          hasRegisteredAccount &&
                          !isSelfDonor;
                        const waLink = buildDonorWaLink(d, chatSettings, siteSettings);

                        if (!canDirectChat && !waLink) return null;

                        return (
                          <div className="flex items-center gap-2">
                            {canDirectChat && (
                              <button
                                type="button"
                                onClick={() =>
                                  onStartDirectChat({
                                    donorId: d.id,
                                    targetUserId: d.ownerUserId,
                                    contextLabel: `Pendonor ${d.bloodType} · ${d.city}`,
                                  })
                                }
                                className="flex-1 py-2 px-3 rounded-xl text-xs font-extrabold btn-cta min-h-[38px] flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                                  />
                                </svg>
                                <span>Chat Langsung</span>
                              </button>
                            )}
                            {waLink && (
                              <a
                                href={waLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`${canDirectChat ? 'px-3' : 'flex-1 px-3'} py-2 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px] flex items-center justify-center gap-1.5 whitespace-nowrap`}
                                style={{ color: '#059669' }}
                                title={
                                  hasRegisteredAccount
                                    ? 'Hubungi pendonor lewat WhatsApp'
                                    : 'Nomor diinput tanpa akun — hubungi via WhatsApp'
                                }
                              >
                                <span>{canDirectChat ? 'Chat WA' : 'Hubungi via WhatsApp'}</span>
                              </a>
                            )}
                          </div>
                        );
                      })()}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectDonorCard(d.id)}
                          className="flex-1 py-2 px-3 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px]"
                        >
                          Buka Kartu ID
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onOpenEditDonor(d)}
                            className="py-2 px-3 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px]"
                          >
                            Edit
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteDonor(d.id)}
                            className="py-2 px-2.5 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px]"
                            aria-label={`Hapus pendonor ${d.name}`}
                            title="Hapus pendonor"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                      {isClaimable && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!currentUser) {
                              onStartClaimRegister(d);
                            } else {
                              setPendingClaimDonor(d);
                            }
                          }}
                          className="w-full py-2 px-3 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px]"
                        >
                          {currentUser
                            ? 'Ini Nomor Saya — Klaim Jadi Kartu Pribadi'
                            : 'Ini Nomor Saya — Klaim & Daftar Akun'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Duplicate Phone Conflict Resolution Modal (Single Donor Add) */}
      {pendingSingleConflict && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-phone-title"
        >
          <div className="surface-card rounded-3xl w-full max-w-xl p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="pill-warn px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
                  Nomor HP Sama Terdeteksi
                </span>
                <h2 id="dup-phone-title" className="fluid-h2 font-extrabold mt-1">
                  Pilih Data Pendonor yang Akan Disimpan
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Nomor HP <strong className="tabular-nums">{pendingSingleConflict.incoming.phone}</strong> sudah terdaftar.
                  Agar nomor HP tidak bentrok ganda, pilih salah satu data di bawah ini:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingSingleConflict(null)}
                className="btn-tactile min-h-0 px-2.5 py-1 rounded-xl text-xs font-extrabold shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Old Data Card */}
              <div className="surface-inset rounded-2xl p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Data Lama (Tersimpan)
                  </span>
                  <span className="pill-ok px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                    {pendingSingleConflict.existing.bloodType}
                  </span>
                </div>
                <p className="text-sm font-extrabold">{pendingSingleConflict.existing.name}</p>
                <p className="tabular-nums font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  HP: {pendingSingleConflict.existing.phone}
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Domisili: <strong>{pendingSingleConflict.existing.city}</strong>
                </p>
                <p className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  ID: {pendingSingleConflict.existing.id}
                </p>
              </div>

              {/* New Data Card */}
              <div
                className="surface-inset rounded-2xl p-3.5 space-y-1.5 text-xs border"
                style={{ borderColor: 'var(--accent)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    Data Baru (Akan Masuk)
                  </span>
                  <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                    {pendingSingleConflict.incoming.bloodType}
                  </span>
                </div>
                <p className="text-sm font-extrabold">{pendingSingleConflict.incoming.name}</p>
                <p className="tabular-nums font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  HP: {pendingSingleConflict.incoming.phone}
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Domisili: <strong>{pendingSingleConflict.incoming.city}</strong>
                </p>
                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Akan menggantikan detail data lama (riwayat donor tetap aman)
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
              <button
                type="button"
                disabled={resolvingSingleConflict}
                onClick={() => setPendingSingleConflict(null)}
                className="btn-tactile px-3.5 py-2.5 rounded-xl text-xs font-bold"
              >
                Ubah Nomor HP
              </button>
              <button
                type="button"
                disabled={resolvingSingleConflict}
                onClick={() => void handleResolveSingleConflict('keep_existing')}
                className="btn-tactile px-4 py-2.5 rounded-xl text-xs font-extrabold"
              >
                Pertahankan Data Lama
              </button>
              <button
                type="button"
                disabled={resolvingSingleConflict}
                onClick={() => void handleResolveSingleConflict('replace_existing')}
                className="btn-cta px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
              >
                {resolvingSingleConflict ? 'Menyimpan...' : 'Simpan Data Baru (Timpa Lama)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Claim Unowned Directory Donor Confirmation Modal (Logged-in User without Personal Card) */}
      {pendingClaimDonor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="claim-donor-title"
        >
          <div className="surface-card rounded-3xl w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="pill-ok px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
                  Klaim Data Pendonor
                </span>
                <h2 id="claim-donor-title" className="fluid-h2 font-extrabold mt-1">
                  Jadikan Kartu Ini Milik Anda?
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Data pendonor ini akan langsung tertaut sebagai Kartu Pendonor Pribadi akun Anda dan aman dari perubahan akun lain.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingClaimDonor(null)}
                className="btn-tactile min-h-0 px-2.5 py-1 rounded-xl text-xs font-extrabold shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="surface-inset rounded-2xl p-4 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-sm">{pendingClaimDonor.name}</span>
                <span className="pill-crit px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums">
                  {pendingClaimDonor.bloodType}
                </span>
              </div>
              <p className="font-bold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                No. HP / WA: {pendingClaimDonor.phone}
              </p>
              <p style={{ color: 'var(--text-secondary)' }}>
                Domisili: <strong>{pendingClaimDonor.city}</strong> · ID: <span className="tabular-nums">{pendingClaimDonor.id}</span>
              </p>
              {pendingClaimDonor.createdByUserName && (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Diinput sebelumnya oleh: {pendingClaimDonor.createdByUserName}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
              <button
                type="button"
                disabled={claimingDonor}
                onClick={() => setPendingClaimDonor(null)}
                className="btn-tactile px-4 py-2.5 rounded-xl text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={claimingDonor}
                onClick={async () => {
                  setClaimingDonor(true);
                  try {
                    const ok = await onClaimDonor(pendingClaimDonor);
                    if (ok) setPendingClaimDonor(null);
                  } finally {
                    setClaimingDonor(false);
                  }
                }}
                className="btn-cta px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
              >
                {claimingDonor ? 'Mengklaim...' : 'Ya, Ini Nomor Saya — Klaim Kartu'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
