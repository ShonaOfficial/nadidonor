import React, { useEffect, useMemo, useState } from 'react';
import { BLOOD_TYPES } from '../constants/nadidonor';
import type { AboGroup, AuthUser, BloodType, Donor, RhFactor, TabId } from '../types/nadidonor';
import { calculateAge, calculateEligibility, formatDateID } from '../utils/medical';

interface DaftarViewProps {
  currentUser: AuthUser | null;
  donors: Donor[];
  onRegisterDonor: (donor: Omit<Donor, 'id' | 'registeredAt' | 'donations'>, manualByAdmin?: boolean) => void;
  onSelectDonorCard: (donorId: string) => void;
  onOpenEditDonor: (donor: Donor) => void;
  onDeleteDonor: (donorId: string) => void;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
  onSwitchTab: (tab: TabId) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

export const DaftarView: React.FC<DaftarViewProps> = ({
  currentUser,
  donors,
  onRegisterDonor,
  onSelectDonorCard,
  onOpenEditDonor,
  onDeleteDonor,
  onOpenAuthModal,
  onSwitchTab,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'form' | 'directory'>('form');
  const [manualByAdmin, setManualByAdmin] = useState(false);

  // Registration Form State
  const [name, setName] = useState('');
  const [nik, setNik] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'Laki-laki' | 'Perempuan'>('Laki-laki');
  const [abo, setAbo] = useState<AboGroup>('O');
  const [rh, setRh] = useState<RhFactor>('+');
  const [weight, setWeight] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Kab. Landak');
  const [lastDonorDate, setLastDonorDate] = useState('');
  const [checks, setChecks] = useState([false, false, false, false]);
  const [submittedErrors, setSubmittedErrors] = useState<{ nik?: boolean; dob?: boolean; weight?: boolean }>({});

  // Directory Filter State
  const [dirSearch, setDirSearch] = useState('');
  const [dirBloodFilter, setDirBloodFilter] = useState<BloodType | 'ALL'>('ALL');
  const [dirOnlyReady, setDirOnlyReady] = useState(false);

  const isAdmin = currentUser?.role === 'admin';
  const myLinkedDonor = useMemo(() => {
    if (!currentUser) return null;
    return (
      donors.find((d) => d.id === currentUser.linkedDonorId || d.ownerUserId === currentUser.id) || null
    );
  }, [currentUser, donors]);

  // If Admin already has a personal linked donor card, default to Admin manual mode for convenience
  useEffect(() => {
    if (isAdmin && myLinkedDonor) {
      setManualByAdmin(true);
    } else if (!isAdmin) {
      setManualByAdmin(false);
    }
  }, [isAdmin, myLinkedDonor]);

  const effectiveManualByAdmin = isAdmin && manualByAdmin;

  // Prefill from user profile when creating own personal card
  useEffect(() => {
    if (!currentUser || effectiveManualByAdmin) return;
    setName((prev) => prev || currentUser.name || '');
    setCity((prev) => (prev && prev !== 'Kab. Landak' ? prev : currentUser.city || 'Kab. Landak'));
    setPhone((prev) => prev || currentUser.phone || '');
    if (currentUser.bloodType) {
      const bt = currentUser.bloodType;
      const nextRh: RhFactor = bt.endsWith('-') ? '-' : '+';
      const nextAbo = bt.slice(0, -1) as AboGroup;
      if (['A', 'B', 'AB', 'O'].includes(nextAbo)) {
        setAbo(nextAbo);
        setRh(nextRh);
      }
    }
  }, [currentUser, effectiveManualByAdmin]);

  const age = useMemo(() => calculateAge(dob), [dob]);
  const parsedWeight = useMemo(() => parseFloat(weight), [weight]);
  const bloodType = `${abo}${rh}` as BloodType;
  const elig = useMemo(() => calculateEligibility(lastDonorDate), [lastDonorDate]);

  const filteredDonors = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return donors.filter((d) => {
      if (dirBloodFilter !== 'ALL' && d.bloodType !== dirBloodFilter) return false;
      if (dirOnlyReady && !calculateEligibility(d.lastDonorDate).eligible) return false;
      if (q) {
        const hay = `${d.name} ${d.id} ${d.city} ${d.phone} ${d.bloodType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [donors, dirSearch, dirBloodFilter, dirOnlyReady]);

  const handleNikChange = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 16);
    setNik(digits);
    if (digits.length === 16) {
      setSubmittedErrors((prev) => ({ ...prev, nik: false }));
    }
  };

  const resetForm = () => {
    setName(!effectiveManualByAdmin && currentUser ? currentUser.name : '');
    setNik('');
    setDob('');
    setGender('Laki-laki');
    setAbo('O');
    setRh('+');
    setWeight('');
    setPhone(!effectiveManualByAdmin && currentUser?.phone ? currentUser.phone : '');
    setCity(!effectiveManualByAdmin && currentUser?.city ? currentUser.city : 'Kab. Landak');
    setLastDonorDate('');
    setChecks([false, false, false, false]);
    setSubmittedErrors({});
  };

  const handleToggleManualMode = (checked: boolean) => {
    setManualByAdmin(checked);
    if (checked) {
      setName('');
      setPhone('');
      setCity('Kab. Landak');
    } else if (currentUser) {
      setName(currentUser.name || '');
      setPhone(currentUser.phone || '');
      setCity(currentUser.city || 'Kab. Landak');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onShowToast('Masuk Diperlukan', 'Silakan masuk akun terlebih dahulu untuk mendaftarkan kartu pendonor.', true);
      onOpenAuthModal('login');
      return;
    }

    const errs = {
      nik: nik.length !== 16,
      dob: age === null || age < 17 || age > 65,
      weight: Number.isNaN(parsedWeight) || parsedWeight < 45,
    };
    setSubmittedErrors(errs);

    if (errs.nik || errs.dob || errs.weight) {
      onShowToast(
        'Periksa Input Anda',
        'Pastikan NIK 16 digit, usia 17-65 tahun, dan berat badan >= 45 kg.',
        true
      );
      return;
    }

    onRegisterDonor(
      {
        name: name.trim(),
        nik,
        dob,
        gender,
        weight: parsedWeight,
        bloodType,
        phone: phone.trim(),
        city: city.trim(),
        lastDonorDate,
        donationCount: lastDonorDate ? 1 : 0,
      },
      effectiveManualByAdmin
    );

    resetForm();
  };

  const screeningItems = [
    'Tidak sedang demam, flu, batuk, atau infeksi akut dalam 14 hari terakhir.',
    'Tidak mengonsumsi antibiotik, aspirin, atau pengencer darah dalam 7 hari terakhir.',
    'Tidak bertato, tindik, atau tindakan bedah minor dalam 6 bulan terakhir.',
    'Tidak sedang hamil, menyusui, atau menstruasi berat (khusus perempuan).',
  ];

  const previewAvatar = !effectiveManualByAdmin ? currentUser?.avatarUrl : undefined;
  const previewInitials = (name.trim() || 'ND')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="fluid-h1 font-extrabold">Pendaftaran Pendonor Darah &amp; Skrining Medis</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Kartu Digital dan profil akun saling terhubung otomatis.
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
              Formulir Daftar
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
        !currentUser ? (
          <div className="surface-card rounded-3xl p-6 sm:p-10 text-center max-w-2xl mx-auto space-y-4">
            <span className="pill-warn px-3 py-1 rounded-full text-[11px] font-extrabold uppercase inline-block">
              Akun Diperlukan
            </span>
            <h2 className="fluid-h1 font-extrabold">Masuk untuk Membuat Kartu Pendonor Digital</h2>
            <p className="text-xs sm:text-sm max-w-lg mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Kartu Digital dan Profil Akun merupakan satu kesatuan. Silakan masuk atau daftar akun dengan Google terlebih dahulu agar foto, nama, dan domisili Anda tersinkron otomatis. Penambahan pendonor manual tanpa akun hanya tersedia untuk Administrator.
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
        ) : !isAdmin && myLinkedDonor ? (
          <div className="surface-card rounded-3xl p-6 sm:p-10 text-center max-w-2xl mx-auto space-y-4">
            <span className="pill-ok px-3 py-1 rounded-full text-[11px] font-extrabold uppercase inline-block">
              Kartu Sudah Terbit · {myLinkedDonor.id}
            </span>
            <h2 className="fluid-h1 font-extrabold">Kartu Pendonor Digital Anda Sudah Aktif</h2>
            <p className="text-xs sm:text-sm max-w-lg mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Akun <strong>{currentUser.name}</strong> sudah terhubung dengan Kartu Pendonor <strong>{myLinkedDonor.name}</strong> (Gol. {myLinkedDonor.bloodType} · {myLinkedDonor.city}). Untuk mengubah nama, foto profil, atau domisili kartu, perbarui melalui Panel Akun atau tombol Edit Kartu.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onSelectDonorCard(myLinkedDonor.id)}
                className="btn-cta px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold"
              >
                Buka Kartu Digital Saya
              </button>
              <button
                type="button"
                onClick={() => onSwitchTab('akun')}
                className="btn-tactile px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold"
              >
                Edit Profil &amp; Foto di Panel Akun
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
            {/* Form Column (7 cols on desktop) */}
            <form onSubmit={handleSubmit} className="desk:col-span-7 surface-card rounded-3xl p-4 sm:p-6 space-y-4">
              {isAdmin && (
                <div className="surface-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-xs font-extrabold">Mode Admin: Tambah Pendonor Manual (Tanpa Akun)</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {effectiveManualByAdmin
                        ? 'Aktif — kartu baru ditambahkan ke direktori tanpa menautkan ke akun Admin.'
                        : 'Nonaktif — formulir ini akan menerbitkan kartu pribadi yang tertaut ke akun Anda.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {myLinkedDonor && !effectiveManualByAdmin && (
                      <button
                        type="button"
                        onClick={() => onSelectDonorCard(myLinkedDonor.id)}
                        className="btn-tactile min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold"
                      >
                        Lihat Kartu Saya
                      </button>
                    )}
                    <label className="flex items-center gap-2 text-xs font-extrabold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={manualByAdmin}
                        onChange={(e) => handleToggleManualMode(e.target.checked)}
                        className="w-4 h-4 accent-rose-600 rounded"
                      />
                      <span>Manual Admin</span>
                    </label>
                  </div>
                </div>
              )}

              <h2
                className="text-xs font-extrabold uppercase tracking-wider pb-2 border-b"
                style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
              >
                1. Identitas &amp; Biometrik
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label htmlFor="reg-name" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Nama Lengkap Sesuai KTP *
                  </label>
                  <input
                    type="text"
                    id="reg-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: dr. Hendra Wijaya"
                    className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
                  />
                </div>

                <div>
                  <label htmlFor="reg-nik" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    NIK (16 Digit Angka) *
                  </label>
                  <input
                    type="text"
                    id="reg-nik"
                    required
                    maxLength={16}
                    inputMode="numeric"
                    value={nik}
                    onChange={(e) => handleNikChange(e.target.value)}
                    placeholder="6108xxxxxxxxxxxx"
                    className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
                  />
                  {submittedErrors.nik && (
                    <p className="text-[11px] font-bold mt-1" style={{ color: 'var(--accent)' }}>
                      Wajib tepat 16 digit angka.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-dob" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Tanggal Lahir (17-65 Thn) *
                  </label>
                  <input
                    type="date"
                    id="reg-dob"
                    required
                    value={dob}
                    onChange={(e) => {
                      setDob(e.target.value);
                      const nextAge = calculateAge(e.target.value);
                      if (nextAge !== null && nextAge >= 17 && nextAge <= 65) {
                        setSubmittedErrors((prev) => ({ ...prev, dob: false }));
                      }
                    }}
                    className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
                  />
                  {submittedErrors.dob && (
                    <p className="text-[11px] font-bold mt-1" style={{ color: 'var(--accent)' }}>
                      Usia wajib antara 17 hingga 65 tahun.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-gender" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Jenis Kelamin *
                  </label>
                  <select
                    id="reg-gender"
                    required
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'Laki-laki' | 'Perempuan')}
                    className="w-full rounded-xl px-3.5 py-2 text-sm font-semibold field-control"
                  >
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Golongan Darah &amp; Rhesus *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={abo}
                      onChange={(e) => setAbo(e.target.value as AboGroup)}
                      required
                      className="rounded-xl px-3 py-2 text-sm font-extrabold field-control"
                    >
                      <option value="A">Gol. A</option>
                      <option value="B">Gol. B</option>
                      <option value="AB">Gol. AB</option>
                      <option value="O">Gol. O</option>
                    </select>
                    <select
                      value={rh}
                      onChange={(e) => setRh(e.target.value as RhFactor)}
                      required
                      className="rounded-xl px-3 py-2 text-sm font-extrabold field-control"
                    >
                      <option value="+">Rh (+)</option>
                      <option value="-">Rh (-)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-weight" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Berat Badan (kg, min. 45) *
                  </label>
                  <input
                    type="number"
                    id="reg-weight"
                    required
                    min={30}
                    max={200}
                    step={0.5}
                    value={weight}
                    onChange={(e) => {
                      setWeight(e.target.value);
                      if (parseFloat(e.target.value) >= 45) {
                        setSubmittedErrors((prev) => ({ ...prev, weight: false }));
                      }
                    }}
                    placeholder="65"
                    className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
                  />
                  {submittedErrors.weight && (
                    <p className="text-[11px] font-bold mt-1" style={{ color: 'var(--accent)' }}>
                      Berat badan minimal adalah 45 kg.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    No. WhatsApp Aktif *
                  </label>
                  <input
                    type="tel"
                    id="reg-phone"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="081256789012"
                    className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
                  />
                </div>

                <div>
                  <label htmlFor="reg-city" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Kota / Kabupaten Domisili *
                  </label>
                  <input
                    type="text"
                    id="reg-city"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Kab. Landak / Pontianak"
                    className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
                  />
                </div>

                <div>
                  <label htmlFor="reg-last-donor" className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Tanggal Donor Terakhir
                  </label>
                  <input
                    type="date"
                    id="reg-last-donor"
                    value={lastDonorDate}
                    onChange={(e) => setLastDonorDate(e.target.value)}
                    className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
                  />
                </div>
              </div>

              <h2
                className="text-xs font-extrabold uppercase tracking-wider pt-2 pb-2 border-b"
                style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
              >
                2. Checklist Skrining Kesehatan 4 Poin
              </h2>

              <div className="space-y-2">
                {screeningItems.map((label, idx) => (
                  <label key={label} className="flex items-start gap-3 p-3 rounded-2xl surface-inset cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={checks[idx]}
                      onChange={(e) => {
                        const next = [...checks];
                        next[idx] = e.target.checked;
                        setChecks(next);
                      }}
                      className="mt-0.5 w-4 h-4 accent-rose-600 rounded"
                    />
                    <span className="text-xs leading-snug">{label}</span>
                  </label>
                ))}
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2.5">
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
                  {effectiveManualByAdmin ? 'Tambah Pendonor Manual' : 'Simpan & Terbitkan Kartu Digital'}
                </button>
              </div>
            </form>

            {/* Sticky Live Digital Card Preview Column (5 cols on desktop) */}
            <div className="desk:col-span-5 space-y-4 desk:sticky desk:top-20">
              <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs sm:text-sm font-extrabold">Pratinjau Langsung Kartu Digital</h3>
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${elig.eligible ? 'pill-ok' : 'pill-warn'}`}>
                    {elig.label}
                  </span>
                </div>

                {/* Live Mini Card */}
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
                        {name.trim() || 'Calon Pendonor NadiDonor'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/20 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-[10px] text-white/70 block">Domisili</span>
                      <span className="font-bold truncate block">{city.trim() || '-'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-white/70 block">Biometrik</span>
                      <span className="font-bold tabular-nums">
                        {!Number.isNaN(parsedWeight) && parsedWeight > 0 ? `${parsedWeight} kg` : '- kg'} /{' '}
                        {age !== null ? `${age} thn` : '- thn'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-white/70 block">Interval</span>
                      <span className="font-bold tabular-nums">{elig.label}</span>
                    </div>
                  </div>
                </div>

                {/* Real-time Validation Checklist */}
                <div className="surface-inset rounded-2xl p-3.5 space-y-2 text-xs">
                  <h4 className="font-extrabold uppercase tracking-wider text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Validasi Kelayakan Otomatis
                  </h4>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>NIK (16 digit)</span>
                    <span className="font-bold tabular-nums">
                      {nik.length === 16 ? 'Valid (16 digit)' : `${nik.length} / 16 digit`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Usia (17-65 tahun)</span>
                    <span className="font-bold tabular-nums">
                      {age !== null
                        ? age >= 17 && age <= 65
                          ? `${age} thn (Memenuhi)`
                          : `${age} thn (Luar batas)`
                        : 'Menunggu tanggal lahir'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Berat Badan (&gt;= 45 kg)</span>
                    <span className="font-bold tabular-nums">
                      {!Number.isNaN(parsedWeight) && parsedWeight > 0
                        ? parsedWeight >= 45
                          ? `${parsedWeight} kg (Memenuhi)`
                          : `${parsedWeight} kg (< 45 kg)`
                        : 'Menunggu input'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Jeda Donor (&gt;= 60 hari)</span>
                    <span className="font-bold tabular-nums">{elig.label}</span>
                  </div>
                </div>
              </div>
            </div>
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
                + Daftarkan Pendonor Baru
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 desk:grid-cols-3 gap-4">
              {filteredDonors.map((d) => {
                const dElig = calculateEligibility(d.lastDonorDate);
                const dAge = calculateAge(d.dob);
                const canEdit =
                  Boolean(currentUser) &&
                  (currentUser!.role === 'admin' ||
                    currentUser!.linkedDonorId === d.id ||
                    (Boolean(d.ownerUserId) && d.ownerUserId === currentUser!.id));
                const canDelete = Boolean(currentUser?.role === 'admin' && donors.length > 1);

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
                            dElig.eligible ? 'pill-ok' : 'pill-warn'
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
                          <span style={{ color: 'var(--text-muted)' }}>Biometrik:</span>
                          <span className="font-bold tabular-nums">
                            {d.weight} kg · {dAge ?? '-'} thn
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Donasi:</span>
                          <span className="font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                            {d.donationCount || 0} Kantong
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Terakhir Donor:</span>
                          <span className="font-semibold tabular-nums">{formatDateID(d.lastDonorDate)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                      <button
                        type="button"
                        onClick={() => onSelectDonorCard(d.id)}
                        className="flex-1 py-2 px-3 rounded-xl text-xs font-extrabold btn-cta min-h-[40px]"
                      >
                        Buka Kartu ID
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => onOpenEditDonor(d)}
                          className="py-2 px-3 rounded-xl text-xs font-extrabold btn-tactile min-h-[40px]"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteDonor(d.id)}
                          className="py-2 px-2.5 rounded-xl text-xs font-extrabold btn-tactile min-h-[40px]"
                          aria-label={`Hapus pendonor ${d.name}`}
                          title="Hapus pendonor"
                        >
                          ✕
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
    </section>
  );
};
