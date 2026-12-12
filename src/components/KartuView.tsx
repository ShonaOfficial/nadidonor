import React, { useEffect, useMemo, useState } from 'react';
import { TRANSFUSION_RULES } from '../constants/nadidonor';
import type { AuthUser, CardSkin, ChatSettings, Donor, SiteSettings, ThemeMode } from '../types/nadidonor';
import type { StartChatPayload } from '../hooks/useDirectChat';
import {
  buildDonorQrPayload,
  calculateAge,
  calculateEligibility,
  CARD_SKIN_OPTIONS,
  exportDigitalCardPNG,
  formatDateID,
  getDonorMilestone,
  getNextEligibleDate,
  resolveCardSkinPalette,
} from '../utils/medical';
import { downloadDonorReminderICS } from '../utils/calendarIcs';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { QrCodeImage } from './QrCodeImage';
import { buildDonorWaLink } from '../utils/whatsappChat';

interface KartuViewProps {
  currentUser: AuthUser | null;
  donors: Donor[];
  selectedDonorId: string;
  onSelectDonor: (id: string) => void;
  cardSkin: CardSkin;
  onSetCardSkin: (skin: CardSkin) => void;
  onSaveDonorCardSkin?: (donorId: string, skin: CardSkin) => Promise<boolean>;
  appTheme: ThemeMode;
  onRecordDonationToday: (
    donorId: string,
    location?: string,
    note?: string,
    donationDate?: string
  ) => void;
  onCopyText: (text: string, title: string) => void;
  onOpenQrVerify: (donor: Donor) => void;
  onOpenCertificate?: (donor: Donor) => void;
  onToggleDonorAvailability?: (donor: Donor, nextAvailable: boolean) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
  chatSettings: ChatSettings;
  siteSettings: SiteSettings;
  onStartDirectChat: (payload: StartChatPayload) => void;
}

export const KartuView: React.FC<KartuViewProps> = ({
  currentUser,
  donors,
  selectedDonorId,
  onSelectDonor,
  cardSkin,
  onSetCardSkin,
  onSaveDonorCardSkin,
  appTheme,
  onRecordDonationToday,
  onCopyText,
  onOpenQrVerify,
  onOpenCertificate,
  onToggleDonorAvailability,
  onShowToast,
  chatSettings,
  siteSettings,
  onStartDirectChat,
}) => {
  const isOnline = useOnlineStatus();
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [isFlipped, setIsFlipped] = useState(false);
  const [savingSkin, setSavingSkin] = useState(false);
  const [customDate, setCustomDate] = useState(todayStr);
  const [customLocation, setCustomLocation] = useState('UTD PMI Kabupaten Landak');
  const [customNote, setCustomNote] = useState('');
  const [showLogForm, setShowLogForm] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const donor = useMemo(
    () => donors.find((d) => d.id === selectedDonorId) || donors[0],
    [donors, selectedDonorId]
  );

  // Sync displayed card skin with the selected donor's permanently saved preference
  const savedDonorSkin: CardSkin = donor?.cardSkin || 'sync';
  const [previewSkin, setPreviewSkin] = useState<CardSkin>(donor?.cardSkin || cardSkin || 'sync');

  useEffect(() => {
    if (!donor) return;
    setPreviewSkin(donor.cardSkin || cardSkin || 'sync');
  }, [donor?.id, donor?.cardSkin]);

  const qrPayload = useMemo(() => {
    if (!donor) return '';
    return buildDonorQrPayload(donor);
  }, [donor]);

  if (!donor) return null;

  const isOwner =
    Boolean(currentUser) &&
    (currentUser!.linkedDonorId === donor.id ||
      (Boolean(donor.ownerUserId) && donor.ownerUserId === currentUser!.id));
  const isCreator = Boolean(currentUser && donor.createdByUserId && donor.createdByUserId === currentUser.id);
  const canRecordDonation = Boolean(currentUser && (currentUser.role === 'admin' || isOwner));
  const canCustomizeCard = Boolean(currentUser && (currentUser.role === 'admin' || isOwner || isCreator));
  const hasUnsavedSkinChange = previewSkin !== savedDonorSkin;

  const avatarSrc =
    donor.avatarUrl || (isOwner && currentUser?.avatarUrl ? currentUser.avatarUrl : '') || '';
  const donorInitials = (donor.name || 'ND')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const elig = calculateEligibility(donor.lastDonorDate, donor.donorAvailable);
  const nextEligibleDate = getNextEligibleDate(donor.lastDonorDate) || new Date();
  const age = calculateAge(donor.dob);
  const rules = TRANSFUSION_RULES[donor.bloodType] || TRANSFUSION_RULES['O+'];
  const pal = resolveCardSkinPalette(previewSkin, appTheme);
  const activeSkinOption =
    CARD_SKIN_OPTIONS.find((opt) => opt.id === previewSkin) || CARD_SKIN_OPTIONS[0];
  const savedSkinOption =
    CARD_SKIN_OPTIONS.find((opt) => opt.id === savedDonorSkin) || CARD_SKIN_OPTIONS[0];
  const count = donor.donationCount || 0;
  const milestone = getDonorMilestone(count);
  const history = donor.donations || [];

  const handleSelectSkinPreview = (next: CardSkin) => {
    setPreviewSkin(next);
    if (!canCustomizeCard) {
      onSetCardSkin(next);
    }
  };

  const handleSaveCardSkin = async () => {
    if (!onSaveDonorCardSkin || !canCustomizeCard || savingSkin) return;
    setSavingSkin(true);
    try {
      await onSaveDonorCardSkin(donor.id, previewSkin);
    } finally {
      setSavingSkin(false);
    }
  };

  const handleDownloadPNG = async () => {
    await exportDigitalCardPNG({ ...donor, avatarUrl: avatarSrc }, previewSkin, appTheme);
    onShowToast('Kartu PNG Diunduh', `File Kartu-NadiDonor-${donor.id}.png siap digunakan.`);
  };

  const handleExportReminderICS = () => {
    downloadDonorReminderICS(donor, nextEligibleDate);
    onShowToast(
      'Pengingat Kalender Diunduh',
      `File .ics untuk jadwal donor berikutnya (${formatDateID(nextEligibleDate.toISOString().split('T')[0])}) siap ditambahkan ke Kalender HP.`
    );
  };

  const handleEnableNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      if (result === 'granted') {
        onShowToast('Pengingat Browser Aktif', 'Anda akan mendapat pengingat ketika sudah memasuki masa layak donor.');
      } else {
        onShowToast('Izin Notifikasi Ditolak', 'Anda tetap bisa menyimpan jadwal ke Kalender (.ics).', true);
      }
    } catch {
      // ignore
    }
  };

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecordDonation) return;
    onRecordDonationToday(
      donor.id,
      customLocation.trim() || 'UTD PMI',
      customNote.trim() || 'Donor sukarela terverifikasi',
      customDate || todayStr
    );
    setCustomNote('');
    setCustomDate(todayStr);
    setShowLogForm(false);
  };

  return (
    <section className="space-y-5">
      <div className="print:hidden space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="fluid-h1 font-extrabold">Kartu Donor Digital Interaktif</h1>
            {!isOnline && (
              <span className="pill-warn px-2.5 py-0.5 rounded-full text-[10px] font-extrabold">
                Mode Offline — Kartu Tetap Siap Tampil
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Klik kartu untuk membalik 3D, pilih gaya kartu, verifikasi QR, atau unduh file PNG resolusi tinggi.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
            Pendonor:
          </label>
          <select
            value={donor.id}
            onChange={(e) => onSelectDonor(e.target.value)}
            className="rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold field-control max-w-xs"
          >
            {donors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.bloodType})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
        {/* 3D Card Stage (7 cols on desktop) */}
        <div className="desk:col-span-7 surface-card rounded-3xl p-4 sm:p-7 flex flex-col items-center">
          {/* Card Finish Selector, Save Action & Flip Button */}
          <div className="w-full space-y-3 mb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-extrabold block">Pilih Desain Kartu Digital</span>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {donor.cardSkin
                    ? `Desain tersimpan: ${savedSkinOption.label}`
                    : 'Default mengikuti tema aplikasi'}
                  {hasUnsavedSkinChange ? ` · Pratinjau: ${activeSkinOption.label}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canCustomizeCard && onSaveDonorCardSkin && (
                  <button
                    type="button"
                    onClick={() => void handleSaveCardSkin()}
                    disabled={!hasUnsavedSkinChange || savingSkin}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold min-h-[36px] whitespace-nowrap transition-opacity ${
                      hasUnsavedSkinChange ? 'btn-cta' : 'btn-tactile opacity-75'
                    }`}
                  >
                    {savingSkin
                      ? 'Menyimpan...'
                      : hasUnsavedSkinChange
                        ? 'Simpan Desain Kartu'
                        : 'Desain Tersimpan'}
                  </button>
                )}
                {!canCustomizeCard && hasUnsavedSkinChange && (
                  <button
                    type="button"
                    onClick={() => setPreviewSkin(savedDonorSkin)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold btn-tactile min-h-[36px] whitespace-nowrap"
                  >
                    Desain Pemilik
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsFlipped((f) => !f)}
                  className="px-3 py-1.5 rounded-lg text-xs font-extrabold btn-tactile min-h-[36px] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    style={{ color: 'var(--accent)' }}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  <span>Balik ({isFlipped ? 'Belakang' : 'Depan'})</span>
                </button>
              </div>
            </div>

            {/* Visual Swatch Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              {CARD_SKIN_OPTIONS.map((opt) => {
                const active = previewSkin === opt.id;
                const isSavedChoice = savedDonorSkin === opt.id && Boolean(donor.cardSkin);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectSkinPreview(opt.id)}
                    title={`${opt.label} — ${opt.tagline}`}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-extrabold btn-tactile min-h-[38px] whitespace-nowrap flex items-center gap-2 transition-transform active:scale-[0.98]"
                    style={
                      active
                        ? { background: 'var(--accent)', color: '#ffffff', borderColor: 'var(--accent)' }
                        : undefined
                    }
                  >
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/60 shadow-xs"
                      style={{ background: opt.swatch }}
                    />
                    <span>{opt.label}</span>
                    {isSavedChoice && !active && (
                      <span
                        aria-label="Tersimpan"
                        className="text-[10px] font-extrabold opacity-75"
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3D Flippable ID Card */}
          <div
            id="printable-card-area"
            className="w-full max-w-[460px] perspective-1200 cursor-pointer select-none"
            onClick={() => setIsFlipped((f) => !f)}
            title="Klik kartu untuk membalik"
          >
            <div
              className={`relative w-full aspect-[1.586/1] transform-style-3d ${
                isFlipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* FRONT FACE */}
              <div className="absolute inset-0 backface-hidden rounded-2xl p-4 sm:p-6 flex flex-col justify-between overflow-hidden shadow-2xl border border-white/25 text-white">
                {/* Stacked crossfading card skin gradient layers for silky-smooth skin/theme transitions */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #e11d48 0%, #be123c 55%, #881337 100%)',
                    opacity: pal.key === 'crimson' ? 1 : 0,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #070913 0%, #131b36 55%, #3b0a24 100%)',
                    opacity: pal.key === 'obsidian' ? 1 : 0,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #1e293b 0%, #334155 55%, #0f172a 100%)',
                    opacity: pal.key === 'platinum' ? 1 : 0,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #047857 0%, #065f46 55%, #022c22 100%)',
                    opacity: pal.key === 'emerald' ? 1 : 0,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 55%, #0f172a 100%)',
                    opacity: pal.key === 'sapphire' ? 1 : 0,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500 ease-out pointer-events-none"
                  style={{
                    background: 'linear-gradient(135deg, #b45309 0%, #92400e 55%, #451a03 100%)',
                    opacity: pal.key === 'gold' ? 1 : 0,
                  }}
                />

                <svg
                  className="absolute -right-8 -bottom-8 w-44 h-44 opacity-10 pointer-events-none z-0"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7V2z" />
                </svg>

                {/* Top Header */}
                <div className="flex items-start justify-between gap-3 relative z-10">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center">
                      <svg className="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 2.25c-.45 0-.87.22-1.13.59C9.18 5.24 5.25 11.12 5.25 15a6.75 6.75 0 0013.5 0c0-3.88-3.93-9.76-5.62-12.16a1.38 1.38 0 00-1.13-.59z" />
                      </svg>
                    </div>
                    <div>
                      <span className="text-sm sm:text-base font-extrabold tracking-tight block leading-none">
                        NadiDonor
                      </span>
                      <span className="text-[9px] sm:text-[10px] uppercase tracking-widest opacity-80 font-bold block mt-1">
                        Kartu Pendonor Digital
                      </span>
                    </div>
                  </div>

                  {/* Holographic Seal & Blood Badge */}
                  <div className="flex items-center gap-2">
                    <div className="hidden sm:flex flex-col items-center justify-center w-9 h-9 rounded-full bg-gradient-to-tr from-amber-200/40 via-cyan-200/40 to-rose-200/40 border border-white/40 text-[8px] font-extrabold tracking-tighter text-center leading-none">
                      <span>VERIFIED</span>
                      <span className="opacity-80 mt-0.5">PMI/ID</span>
                    </div>
                    <div className="bg-white text-slate-900 rounded-xl px-2.5 sm:px-3 py-1 sm:py-1.5 text-center shadow-md min-w-[60px]">
                      <span className="text-[8px] sm:text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block leading-none">
                        Gol. Darah
                      </span>
                      <span
                        className="text-xl sm:text-2xl font-extrabold tabular-nums leading-tight block mt-0.5"
                        style={{ color: pal.bloodAccent }}
                      >
                        {donor.bloodType}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Center Details: Profile Photo + Name/ID + QR Code */}
                <div className="flex items-center justify-between gap-3 my-auto relative z-10 pt-1">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden shrink-0 bg-white/15 border-2 border-white/40 flex items-center justify-center shadow-md">
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt={donor.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-base sm:text-lg font-extrabold tracking-tight">
                          {donorInitials || 'ND'}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[9px] sm:text-[10px] uppercase tracking-wider opacity-75 block">
                        ID Registrasi Pendonor
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold tracking-wider tabular-nums block">
                        {donor.id}
                      </span>

                      <span className="text-[9px] sm:text-[10px] uppercase tracking-wider opacity-75 block mt-1">
                        Nama Lengkap
                      </span>
                      <h2 className="text-sm sm:text-lg font-extrabold tracking-tight truncate">
                        {donor.name}
                      </h2>
                    </div>
                  </div>

                  <div className="bg-white p-1.5 rounded-xl shadow-md shrink-0 w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center overflow-hidden">
                    <QrCodeImage data={qrPayload} size={300} alt={`Kode QR Pendonor ${donor.name}`} />
                  </div>
                </div>

                {/* Bottom Row + Official Credit */}
                <div className="pt-1.5 border-t border-white/20 space-y-1 relative z-10">
                  <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <div>
                      <span className="text-[8px] sm:text-[9px] uppercase opacity-70 block">Terbit</span>
                      <span className="font-bold tabular-nums">{formatDateID(donor.registeredAt)}</span>
                    </div>
                    <div>
                      <span className="text-[8px] sm:text-[9px] uppercase opacity-70 block">Domisili</span>
                      <span className="font-bold truncate max-w-[110px] block">{donor.city}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[8px] sm:text-[9px] uppercase opacity-70 block">Kelayakan</span>
                      <span className="inline-block px-2 py-0.5 rounded-md bg-white/20 font-extrabold text-[10px] sm:text-[11px] tabular-nums">
                        {elig.label}
                      </span>
                    </div>
                  </div>
                  <p className="text-[8px] sm:text-[9px] text-center tracking-wide text-white/75 font-semibold pt-0.5">
                    Kartu Digital Resmi · Dicetak di https://nadidonor.my.id
                  </p>
                </div>
              </div>

              {/* BACK FACE */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl p-4 sm:p-6 bg-slate-900 text-slate-100 border border-slate-700 shadow-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                  <div>
                    <span className="text-[11px] sm:text-xs font-extrabold text-rose-400 tracking-wider">
                      MATRIKS KOMPATIBILITAS TRANSFUSI
                    </span>
                    <p className="text-[9px] sm:text-[10px] text-slate-400">
                      Standar Sel Darah Merah (PRC / Whole Blood)
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 font-extrabold text-xs sm:text-sm tabular-nums">
                    {donor.bloodType}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 my-auto py-1.5">
                  <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-2.5">
                    <span className="text-[9px] sm:text-[10px] font-bold uppercase text-emerald-400 block">
                      Dapat Mendonor Ke:
                    </span>
                    <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5 tabular-nums">
                      {rules.rbcTo.join(', ')}
                    </p>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-2.5">
                    <span className="text-[9px] sm:text-[10px] font-bold uppercase text-sky-400 block">
                      Dapat Menerima Dari:
                    </span>
                    <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5 tabular-nums">
                      {rules.rbcFrom.join(', ')}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-[10px] sm:text-[11px] text-slate-300 border-t border-slate-700 pt-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Kontribusi &amp; Dampak:</span>
                    <strong className="text-emerald-400 tabular-nums">
                      {count} Kantong ({count * 3} Nyawa Terselamatkan)
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Kontak Darurat / WA:</span>
                    <strong className="text-white tabular-nums">{donor.phone}</strong>
                  </div>
                  <p className="text-[9px] text-slate-400 pt-0.5">
                    Catatan Medis: Tunjukkan kode QR ini kepada petugas UTD PMI saat registrasi donor.
                  </p>
                  <p className="text-[8px] sm:text-[9px] text-slate-500 text-center tracking-wide pt-0.5">
                    Kartu Digital Resmi · Dicetak di https://nadidonor.my.id
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons: Download HD PNG, Copy ID, Verify QR */}
          <div className="w-full max-w-[460px] mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPNG}
              className="col-span-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold btn-cta flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              <span>Unduh PNG (HD)</span>
            </button>
            <button
              type="button"
              onClick={() => onCopyText(donor.id, `ID Pendonor ${donor.id} Disalin`)}
              className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-tactile flex items-center justify-center whitespace-nowrap"
            >
              Salin ID
            </button>
            <button
              type="button"
              onClick={() => onOpenQrVerify(donor)}
              className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold btn-tactile flex items-center justify-center whitespace-nowrap"
            >
              Verifikasi QR
            </button>
          </div>

          {!isOwner && (() => {
            const canDirect =
              chatSettings.inAppChatEnabled !== false &&
              Boolean(donor.ownerUserId) &&
              donor.ownerUserId !== currentUser?.id;
            const waLink = buildDonorWaLink(donor, chatSettings, siteSettings);
            if (!canDirect && !waLink) return null;
            return (
              <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
                {canDirect && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartDirectChat({
                        donorId: donor.id,
                        targetUserId: donor.ownerUserId,
                        contextLabel: `Pendonor ${donor.bloodType} · ${donor.city}`,
                      })
                    }
                    className="flex-1 px-4 py-2.5 rounded-xl text-xs font-extrabold btn-cta flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Chat Langsung Pendonor</span>
                  </button>
                )}
                {waLink && (
                  <a
                    href={waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 px-4 py-2.5 rounded-xl text-xs font-extrabold btn-tactile flex items-center justify-center gap-1.5 whitespace-nowrap"
                    style={{ color: '#059669' }}
                  >
                    <span>{canDirect ? 'Chat via WhatsApp' : 'Hubungi via WhatsApp'}</span>
                  </a>
                )}
              </div>
            );
          })()}
        </div>

        {/* Donor Clinical Profile, Milestone & Donation History (5 cols on desktop) */}
        <div className="desk:col-span-5 space-y-4">
          {/* Detail Klinis */}
          <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3.5">
            <h2
              className="text-xs font-extrabold uppercase tracking-wider pb-2 border-b"
              style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
            >
              Detail Klinis Pemilik Kartu
            </h2>
            <dl className="space-y-2.5 text-xs sm:text-sm">
              <div className="flex justify-between">
                <dt style={{ color: 'var(--text-muted)' }}>ID Pendonor</dt>
                <dd className="font-extrabold tabular-nums">{donor.id}</dd>
              </div>
              <div className="flex justify-between">
                <dt style={{ color: 'var(--text-muted)' }}>NIK Terdaftar</dt>
                <dd className="font-bold tabular-nums">
                  {donor.nik ? donor.nik.replace(/(\d{6})(\d{6})(\d{4})/, '$1-$2-$3') : 'Opsional (Belum diisi)'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt style={{ color: 'var(--text-muted)' }}>Biometrik</dt>
                <dd className="font-bold tabular-nums">
                  {donor.weight > 0 ? `${donor.weight} kg` : '- kg'} / {age !== null ? `${age} thn` : '- thn'} ({donor.gender || 'Laki-laki'})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt style={{ color: 'var(--text-muted)' }}>Total Kontribusi</dt>
                <dd className="font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                  {count} Kantong ({count * 350} mL)
                </dd>
              </div>
              <div className="flex justify-between items-center gap-2">
                <dt style={{ color: 'var(--text-muted)' }}>Status Ketersediaan</dt>
                <dd>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                      elig.unavailable ? 'pill-crit' : elig.eligible ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {elig.label}
                  </span>
                </dd>
              </div>
              {elig.unavailable && donor.donorUnavailableReason && (
                <div className="flex justify-between gap-2">
                  <dt style={{ color: 'var(--text-muted)' }}>Catatan</dt>
                  <dd className="font-semibold text-right" style={{ color: 'var(--text-secondary)' }}>
                    {donor.donorUnavailableReason}
                  </dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt style={{ color: 'var(--text-muted)' }}>Jadwal Donor Berikutnya</dt>
                <dd className="font-extrabold tabular-nums text-right">{elig.nextStr}</dd>
              </div>
              {donor.createdByUserName && (donor.phoneOnlyRegistration || !donor.ownerUserId) && (
                <div className="flex justify-between items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                  <dt style={{ color: 'var(--text-muted)' }}>Diinput Oleh (No. HP)</dt>
                  <dd className="font-extrabold text-right">{donor.createdByUserName}</dd>
                </div>
              )}
            </dl>

            {canRecordDonation && onToggleDonorAvailability && (
              <button
                type="button"
                onClick={() => onToggleDonorAvailability(donor, donor.donorAvailable === false)}
                className="w-full py-2 px-3.5 rounded-xl text-xs font-extrabold btn-tactile"
              >
                {donor.donorAvailable === false
                  ? 'Aktifkan Kembali Status Pendonor'
                  : 'Nonaktifkan Status Pendonor (Tidak Bisa Donor)'}
              </button>
            )}

            {/* Pengingat Jadwal Donor Berikutnya (.ics & Notifikasi) */}
            {!elig.unavailable && (
              <div className="surface-inset rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Pengingat Jadwal Donor
                  </span>
                  <span className="text-[11px] font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                    {elig.eligible ? 'Siap Hari Ini' : elig.nextStr}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {elig.eligible
                    ? 'Anda sudah memenuhi interval 60 hari dan siap mendonor kembali. Simpan pengingat ke Kalender HP agar tidak terlewat.'
                    : `Jeda pemulihan 60 hari berakhir pada ${formatDateID(nextEligibleDate.toISOString().split('T')[0])}.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleExportReminderICS}
                    className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold"
                  >
                    Simpan ke Kalender (.ics)
                  </button>
                  {notifPerm === 'default' && (
                    <button
                      type="button"
                      onClick={() => void handleEnableNotifications()}
                      className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-[11px] font-bold"
                    >
                      Aktifkan Pengingat Browser
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="pt-3 border-t flex flex-wrap gap-2" style={{ borderColor: 'var(--border-control)' }}>
              {canRecordDonation ? (
                <button
                  type="button"
                  onClick={() => setShowLogForm((v) => !v)}
                  className="flex-1 py-2.5 px-3.5 rounded-xl text-xs font-extrabold btn-tactile"
                >
                  {showLogForm ? 'Tutup Form Catat' : '+ Catat Donor (Manual / Hari Ini)'}
                </button>
              ) : (
                <div className="flex-1 surface-inset rounded-xl px-3 py-2 text-[11px] font-semibold flex items-center" style={{ color: 'var(--text-muted)' }}>
                  Hanya pemilik kartu atau Admin yang dapat mencatat riwayat donor.
                </div>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2.5 px-3.5 rounded-xl text-xs font-extrabold btn-tactile shrink-0"
              >
                Cetak / PDF
              </button>
              {onOpenCertificate && (
                <button
                  type="button"
                  onClick={() => {
                    if (count < 1) {
                      onShowToast(
                        'Minimal 1x Donasi Tercatat',
                        'Catat minimal 1 riwayat donor terlebih dahulu untuk menerbitkan Sertifikat Apresiasi.',
                        true
                      );
                      return;
                    }
                    onOpenCertificate(donor);
                  }}
                  className="py-2.5 px-3.5 rounded-xl text-xs font-extrabold btn-cta shrink-0"
                >
                  Sertifikat Apresiasi
                </button>
              )}
            </div>

            {isOwner && (
              <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Nama, domisili, golongan darah, dan foto kartu ini otomatis tersinkron dengan Profil Akun Anda.
              </p>
            )}

            {canRecordDonation && showLogForm && (
              <form onSubmit={handleLogSubmit} className="surface-inset rounded-2xl p-3.5 space-y-2.5">
                <div>
                  <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Tanggal Donor (Manual / Hari Ini)
                  </label>
                  <input
                    type="date"
                    value={customDate}
                    max={todayStr}
                    onChange={(e) => setCustomDate(e.target.value)}
                    required
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold tabular-nums field-control"
                  />
                </div>
                <input
                  type="text"
                  value={customLocation}
                  onChange={(e) => setCustomLocation(e.target.value)}
                  placeholder="Lokasi UTD / RS"
                  required
                  className="w-full rounded-xl px-3 py-2 text-xs field-control"
                />
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Catatan (opsional, mis. Donor rutin)"
                  className="w-full rounded-xl px-3 py-2 text-xs field-control"
                />
                <button type="submit" className="w-full py-2 rounded-xl text-xs font-extrabold btn-cta">
                  Simpan Log Donasi (+1 Kantong)
                </button>
              </form>
            )}
          </div>

          {/* Milestone & Impact Progress */}
          <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Pencapaian Pendonor
                </span>
                <h3 className="text-sm font-extrabold">{milestone.title}</h3>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold pill-ok">
                {milestone.tier}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-400/20 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${milestone.progressPct}%`, background: 'var(--accent)' }}
              />
            </div>
            <p className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {count} / {milestone.nextTarget} donasi menuju tingkat berikutnya · Estimasi{' '}
              <strong>{count * 3} nyawa</strong> terbantu.
            </p>
          </div>

          {/* Profil Kompatibilitas */}
          <div className="surface-card rounded-3xl p-4 sm:p-5">
            <h3 className="text-xs sm:text-sm font-extrabold mb-1.5">
              Profil Kompatibilitas <span style={{ color: 'var(--accent)' }}>{donor.bloodType}</span>
            </h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {rules.desc}
            </p>
          </div>

          {/* Riwayat Donasi */}
          <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-extrabold">Riwayat Donasi Terverifikasi</h3>
              <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {history.length} Catatan
              </span>
            </div>
            {history.length === 0 ? (
              <p className="text-xs surface-inset rounded-2xl p-3.5 text-center" style={{ color: 'var(--text-muted)' }}>
                Belum ada riwayat donasi tercatat. Gunakan tombol &ldquo;+ Catat Donor Hari Ini&rdquo; di atas.
              </p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {history.map((item) => (
                  <li key={item.id} className="surface-inset rounded-2xl p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold">{item.location}</span>
                      <span className="font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                        {formatDateID(item.date)}
                      </span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {item.component} · {item.bags} Kantong{item.note ? ` — ${item.note}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      </div>

      {/* Dedicated Flat 2D Print/PDF Sheet (Single Page A4, CR80 Card Size, No 3D Mirror Overlap) */}
      <div id="printable-card-sheet" className="hidden print:block w-full text-slate-900 space-y-4">
        {/* Print Header */}
        <div className="flex items-center justify-between border-b-2 border-rose-600 pb-2.5">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-rose-600">
              NadiDonor Official Donor Card
            </p>
            <h1 className="text-lg font-extrabold text-slate-900 leading-tight">
              Kartu Pendonor Darah Digital
            </h1>
          </div>
          <div className="text-right text-[10px] text-slate-600 space-y-0.5">
            <p className="font-extrabold text-slate-900 tabular-nums">ID: {donor.id}</p>
            <p>Dicetak: {formatDateID(todayStr)}</p>
            <p className="text-rose-600 font-bold">https://nadidonor.my.id</p>
          </div>
        </div>

        {/* Side-by-Side CR80 Front & Back Cards (85.6mm x 54mm) */}
        <div className="grid grid-cols-2 gap-4 items-start justify-items-center py-1">
          {/* FRONT CARD (CR80) */}
          <div className="space-y-1.5">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 text-center">
              Sisi Depan (Ukuran Standar 85,6 × 54 mm)
            </p>
            <div className="p-1.5 border border-dashed border-slate-400 rounded-xl inline-block">
              <div
                className="w-[85.6mm] h-[54mm] rounded-xl p-3.5 flex flex-col justify-between text-white overflow-hidden relative border border-slate-300"
                style={{ background: pal.bg }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold tracking-tight block leading-none">
                      NadiDonor
                    </span>
                    <span className="text-[7px] uppercase tracking-widest text-white/85 font-bold block mt-0.5">
                      Kartu Pendonor Digital
                    </span>
                  </div>
                  <div className="bg-white text-slate-900 rounded-lg px-2 py-0.5 text-center min-w-[44px]">
                    <span className="text-[6px] font-extrabold uppercase text-slate-500 block leading-none">
                      Gol. Darah
                    </span>
                    <span
                      className="text-sm font-extrabold tabular-nums leading-tight block"
                      style={{ color: pal.bloodAccent }}
                    >
                      {donor.bloodType}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 my-auto py-1">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-white/20 border border-white/40 flex items-center justify-center">
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt={donor.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-extrabold">{donorInitials || 'ND'}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[7px] uppercase tracking-wider text-white/80 block leading-none">
                        ID Pendonor
                      </span>
                      <span className="text-[10px] font-extrabold tabular-nums block mt-0.5">
                        {donor.id}
                      </span>
                      <span className="text-[7px] uppercase tracking-wider text-white/80 block mt-1 leading-none">
                        Nama Lengkap
                      </span>
                      <p className="text-xs font-extrabold truncate leading-tight mt-0.5">
                        {donor.name}
                      </p>
                    </div>
                  </div>
                  <div className="bg-white p-1 rounded-lg shrink-0 w-11 h-11 flex items-center justify-center">
                    <QrCodeImage data={qrPayload} size={240} alt={`QR ${donor.id}`} />
                  </div>
                </div>

                <div className="pt-1 border-t border-white/25 space-y-0.5">
                  <div className="flex items-center justify-between text-[8px]">
                    <div>
                      <span className="text-white/75 block text-[6px] uppercase">Terbit</span>
                      <span className="font-bold tabular-nums">{formatDateID(donor.registeredAt)}</span>
                    </div>
                    <div>
                      <span className="text-white/75 block text-[6px] uppercase">Domisili</span>
                      <span className="font-bold truncate max-w-[90px] block">{donor.city}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-white/75 block text-[6px] uppercase">Kelayakan</span>
                      <span className="font-extrabold">{elig.label}</span>
                    </div>
                  </div>
                  <p className="text-[6.5px] text-center text-white/85 font-semibold">
                    Kartu Digital Resmi · Dicetak di https://nadidonor.my.id
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* BACK CARD (CR80) */}
          <div className="space-y-1.5">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 text-center">
              Sisi Belakang (Matriks Transfusi)
            </p>
            <div className="p-1.5 border border-dashed border-slate-400 rounded-xl inline-block">
              <div className="w-[85.6mm] h-[54mm] rounded-xl p-3.5 bg-slate-900 text-slate-100 border border-slate-700 flex flex-col justify-between overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-700 pb-1.5">
                  <div>
                    <span className="text-[8.5px] font-extrabold text-rose-400 tracking-wider block">
                      MATRIKS KOMPATIBILITAS TRANSFUSI
                    </span>
                    <p className="text-[7px] text-slate-400">Standar Sel Darah Merah (PRC / WB)</p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-rose-500/25 text-rose-200 font-extrabold text-[10px] tabular-nums">
                    {donor.bloodType}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 my-auto py-1">
                  <div className="bg-slate-800 border border-slate-700 rounded-lg p-2">
                    <span className="text-[7px] font-bold uppercase text-emerald-400 block">
                      Dapat Mendonor Ke:
                    </span>
                    <p className="text-[10px] font-extrabold text-white mt-0.5 tabular-nums leading-tight">
                      {rules.rbcTo.join(', ')}
                    </p>
                  </div>
                  <div className="bg-slate-800 border border-slate-700 rounded-lg p-2">
                    <span className="text-[7px] font-bold uppercase text-sky-400 block">
                      Dapat Menerima Dari:
                    </span>
                    <p className="text-[10px] font-extrabold text-white mt-0.5 tabular-nums leading-tight">
                      {rules.rbcFrom.join(', ')}
                    </p>
                  </div>
                </div>

                <div className="space-y-0.5 text-[7.5px] text-slate-300 border-t border-slate-700 pt-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Kontribusi:</span>
                    <strong className="text-emerald-400 tabular-nums">
                      {count} Kantong ({count * 3} Nyawa)
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Kontak Darurat / WA:</span>
                    <strong className="text-white tabular-nums">{donor.phone || '-'}</strong>
                  </div>
                  <p className="text-[6.5px] text-slate-400 text-center pt-0.5">
                    Kartu Digital Resmi · Dicetak di https://nadidonor.my.id
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Structured Clinical & History Summary */}
        <div className="border border-slate-300 rounded-2xl p-4 bg-slate-50 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-rose-600">
              Ringkasan Data &amp; Verifikasi Pendonor
            </h2>
            <span className="text-[10px] font-bold text-slate-500">
              {milestone.title} ({milestone.tier})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11px]">
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Nama Lengkap</span>
              <strong className="text-slate-900">{donor.name}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">ID Pendonor</span>
              <strong className="text-slate-900 tabular-nums">{donor.id}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Golongan Darah</span>
              <strong className="text-rose-600 tabular-nums">{donor.bloodType}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Domisili</span>
              <strong className="text-slate-900">{donor.city}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">No. WhatsApp / HP</span>
              <strong className="text-slate-900 tabular-nums">{donor.phone || '-'}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Status Kelayakan</span>
              <strong className="text-slate-900">{elig.label}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Biometrik</span>
              <strong className="text-slate-900 tabular-nums">
                {donor.weight > 0 ? `${donor.weight} kg` : '- kg'} / {age !== null ? `${age} thn` : '- thn'}
              </strong>
            </div>
            <div className="flex justify-between border-b border-slate-200/70 pb-1">
              <span className="text-slate-500">Jadwal Donor Berikutnya</span>
              <strong className="text-slate-900 tabular-nums">{elig.nextStr}</strong>
            </div>
          </div>

          <p className="text-[10px] text-slate-600 leading-relaxed">
            <strong>Profil Kompatibilitas:</strong> {rules.desc}
          </p>

          {history.length > 0 && (
            <div className="pt-1">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Riwayat Donasi Terakhir ({history.length} Catatan)
              </p>
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-500 text-left">
                    <th className="py-1 pr-2">Tanggal</th>
                    <th className="py-1 pr-2">Lokasi UTD / RS</th>
                    <th className="py-1 pr-2">Komponen</th>
                    <th className="py-1 text-right">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {history.slice(0, 5).map((item) => (
                    <tr key={item.id} className="border-b border-slate-200/80 last:border-b-0">
                      <td className="py-1 pr-2 font-bold tabular-nums">{formatDateID(item.date)}</td>
                      <td className="py-1 pr-2 font-semibold">{item.location}</td>
                      <td className="py-1 pr-2">
                        {item.component} ({item.bags} ktg)
                      </td>
                      <td className="py-1 text-right text-slate-600">{item.note || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[9px] text-slate-500 text-center pt-1 border-t border-slate-200">
            Petunjuk: Gunting kartu sisi depan &amp; belakang di atas mengikuti garis putus-putus, lipat menjadi dua, lalu laminating. Verifikasi resmi tersedia melalui kode QR di https://nadidonor.my.id
          </p>
        </div>
      </div>
    </section>
  );
};
