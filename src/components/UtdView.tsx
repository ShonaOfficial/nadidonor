import React, { useMemo, useRef, useState } from 'react';
import { BLOOD_TYPES, TRANSFUSION_RULES, UTD_LIST } from '../constants/nadidonor';
import type { BloodType, BookingTicket, TabId } from '../types/nadidonor';
import { downloadBookingICS } from '../utils/calendarIcs';
import { formatDateID } from '../utils/medical';
import { UtdInteractiveMap } from './UtdInteractiveMap';

interface UtdViewProps {
  bookings: BookingTicket[];
  onOpenBookingModal: (utdId: string) => void;
  onCancelBooking: (code: string) => void;
  onCopyText: (text: string, title: string) => void;
  onFilterBursaByBlood: (bt: BloodType) => void;
  onSwitchTab: (tab: TabId) => void;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => void;
  onResetDemoData: () => void;
  onShowToast?: (title: string, message: string, isError?: boolean) => void;
}

export const UtdView: React.FC<UtdViewProps> = ({
  bookings,
  onOpenBookingModal,
  onCancelBooking,
  onCopyText,
  onFilterBursaByBlood,
  onSwitchTab,
  onExportBackup,
  onImportBackup,
  onResetDemoData,
  onShowToast,
}) => {
  const [utdSearch, setUtdSearch] = useState('');
  const [selectedRegion, setSelectedRegion] = useState('ALL');
  const [selectedPatientBlood, setSelectedPatientBlood] = useState<BloodType>('O+');

  // Calculator state
  const [calcGender, setCalcGender] = useState<'Laki-laki' | 'Perempuan'>('Laki-laki');
  const [calcAge, setCalcAge] = useState(28);
  const [calcWeight, setCalcWeight] = useState(62);
  const [calcHb, setCalcHb] = useState(14.2);
  const [calcSys, setCalcSys] = useState(120);
  const [calcDia, setCalcDia] = useState(80);
  const [calcDays, setCalcDays] = useState(75);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredUtds = useMemo(() => {
    const q = utdSearch.trim().toLowerCase();
    if (!q) return UTD_LIST;
    return UTD_LIST.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.address.toLowerCase().includes(q) ||
        u.services.some((s) => s.toLowerCase().includes(q))
    );
  }, [utdSearch]);

  const compatInfo = TRANSFUSION_RULES[selectedPatientBlood];

  const minHb = calcGender === 'Laki-laki' ? 13.0 : 12.5;
  const calcChecks = [
    { label: 'Usia (17-65 tahun)', ok: calcAge >= 17 && calcAge <= 65, val: `${calcAge} thn` },
    { label: 'Berat Badan (>= 45 kg)', ok: calcWeight >= 45, val: `${calcWeight} kg` },
    {
      label: `Hemoglobin (${minHb.toFixed(1)}-17.0 g/dL)`,
      ok: calcHb >= minHb && calcHb <= 17.0,
      val: `${calcHb} g/dL`,
    },
    {
      label: 'Tekanan Darah (100-160 / 60-100)',
      ok: calcSys >= 100 && calcSys <= 160 && calcDia >= 60 && calcDia <= 100,
      val: `${calcSys}/${calcDia} mmHg`,
    },
    { label: 'Interval Donor (>= 60 hari)', ok: calcDays >= 60, val: `${calcDays} hari` },
  ];
  const calcPassed = calcChecks.every((c) => c.ok);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="fluid-h1 font-extrabold">Direktori UTD PMI &amp; Cek Kelayakan Medis</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Pantau antrean UTD terdekat, booking jadwal kunjungan, dan uji kompatibilitas transfusi.
          </p>
        </div>
        <input
          type="text"
          value={utdSearch}
          onChange={(e) => setUtdSearch(e.target.value)}
          placeholder="Cari UTD, kota, atau layanan..."
          className="rounded-xl px-3.5 py-2 text-xs sm:text-sm field-control sm:w-64"
        />
      </div>

      {/* Peta Interaktif Lokasi UTD PMI & Rumah Sakit (Google Maps Platform) */}
      <UtdInteractiveMap
        selectedRegion={selectedRegion}
        onSelectRegion={setSelectedRegion}
        onCopyText={onCopyText}
      />

      {/* UTD PMI Directory Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filteredUtds.map((utd) => {
          const mapsSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${utd.name} ${utd.address}`
          )}`;
          return (
            <article key={utd.id} className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                      utd.status === 'ok' ? 'pill-ok' : 'pill-warn'
                    }`}
                  >
                    {utd.queue}
                  </span>
                  <span className="text-xs font-extrabold tabular-nums" style={{ color: 'var(--accent-alt)' }}>
                    {utd.distance}
                  </span>
                </div>
                <h2 className="text-sm sm:text-base font-extrabold mt-2.5">{utd.name}</h2>
                <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {utd.address}
                </p>
                <div className="mt-3 surface-inset rounded-2xl p-3 text-xs space-y-1">
                  <div className="flex justify-between gap-2">
                    <span style={{ color: 'var(--text-muted)' }}>Jam Operasional:</span>
                    <span className="font-bold text-right">{utd.hours}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span style={{ color: 'var(--text-muted)' }}>Telepon:</span>
                    <span className="font-bold tabular-nums">{utd.phone}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span style={{ color: 'var(--text-muted)' }}>Layanan:</span>
                    <span className="font-semibold text-right">{utd.services.join(' · ')}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenBookingModal(utd.id)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-extrabold btn-cta"
                >
                  Booking Jadwal Donor
                </button>
                <a
                  href={mapsSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
                >
                  Rute Maps ↗
                </a>
              </div>
            </article>
          );
        })}
      </div>

      {/* Active Booking Tickets */}
      <div className="surface-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-center justify-between pb-3 mb-3.5 border-b" style={{ borderColor: 'var(--border-control)' }}>
          <h2 className="text-sm sm:text-base font-extrabold">Tiket Booking Jadwal Donor</h2>
          <span className="px-2.5 py-1 rounded-full text-xs font-extrabold pill-ok tabular-nums">
            {bookings.filter((b) => b.status !== 'Dibatalkan').length} Tiket Aktif
          </span>
        </div>

        {bookings.length === 0 ? (
          <div className="surface-inset rounded-2xl p-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            Belum ada tiket booking jadwal donor. Klik tombol Booking Jadwal Donor pada UTD di atas.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {bookings.map((b) => {
              const cancelled = b.status === 'Dibatalkan';
              return (
                <div
                  key={b.code}
                  className={`surface-inset rounded-2xl p-3.5 flex items-center justify-between gap-3 ${
                    cancelled ? 'opacity-60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-xs font-extrabold px-2 py-0.5 rounded-md text-white tabular-nums"
                        style={{ background: cancelled ? '#64748b' : 'var(--accent)' }}
                      >
                        {b.code}
                      </span>
                      <span className="text-xs font-extrabold tabular-nums">{b.donorBlood}</span>
                      {cancelled && (
                        <span className="text-[10px] font-extrabold pill-crit px-2 py-0.5 rounded">
                          Dibatalkan
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-extrabold mt-1 truncate">{b.utdName}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {b.donorName} · {formatDateID(b.date)} ({b.slot})
                    </p>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {b.type}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCopyText(b.code, 'Kode Booking Disalin')}
                      className="px-3 py-1.5 rounded-xl text-xs font-extrabold btn-tactile min-h-0"
                    >
                      Salin
                    </button>
                    {!cancelled && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBookingICS(b);
                            onShowToast?.(
                              'Jadwal Disimpan (.ics)',
                              `Tiket booking ${b.code} berhasil diunduh ke format Kalender HP.`
                            );
                          }}
                          className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile min-h-0 whitespace-nowrap"
                        >
                          Kalender (.ics)
                        </button>
                        <button
                          type="button"
                          onClick={() => onCancelBooking(b.code)}
                          className="px-3 py-1 rounded-xl text-[10px] font-bold opacity-75 hover:opacity-100"
                          style={{ color: 'var(--accent)' }}
                        >
                          Batalkan
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Transfusion Compatibility Checker & Quick Eligibility Calculator */}
      <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
        {/* Patient Transfusion Compatibility Checker (6 cols) */}
        <div className="desk:col-span-6 surface-card rounded-3xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="fluid-h2 font-extrabold">Pemeriksa Kecocokan Transfusi Pasien</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Pilih golongan darah pasien untuk melihat pendonor sel darah merah (PRC) dan plasma (FFP) yang kompatibel.
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {BLOOD_TYPES.map((bt) => {
              const active = bt === selectedPatientBlood;
              return (
                <button
                  key={bt}
                  type="button"
                  onClick={() => setSelectedPatientBlood(bt)}
                  className={`py-2 rounded-xl text-xs sm:text-sm font-extrabold tabular-nums transition min-h-[44px] ${
                    active ? 'btn-cta' : 'btn-tactile'
                  }`}
                >
                  {bt}
                </button>
              );
            })}
          </div>

          <div className="surface-inset rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                Golongan Darah Pasien
              </span>
              <span className="text-xl font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                {selectedPatientBlood}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="surface-card rounded-xl p-3">
                <span className="text-[10px] font-extrabold uppercase pill-ok px-2 py-0.5 rounded inline-block">
                  Pendonor Sel Darah (PRC/WB):
                </span>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {compatInfo.rbcFrom.map((x) => (
                    <span key={x} className="px-2 py-0.5 rounded text-xs font-extrabold surface-inset tabular-nums">
                      {x}
                    </span>
                  ))}
                </div>
              </div>
              <div className="surface-card rounded-xl p-3">
                <span className="text-[10px] font-extrabold uppercase pill-warn px-2 py-0.5 rounded inline-block">
                  Pendonor Plasma (FFP):
                </span>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {compatInfo.plasmaFrom.map((x) => (
                    <span key={x} className="px-2 py-0.5 rounded text-xs font-extrabold surface-inset tabular-nums">
                      {x}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {compatInfo.desc}
            </p>
            <button
              type="button"
              onClick={() => {
                onFilterBursaByBlood(selectedPatientBlood);
                onSwitchTab('bursa');
              }}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-extrabold btn-tactile"
            >
              Lihat Permintaan {selectedPatientBlood} di Bursa Darah →
            </button>
          </div>
        </div>

        {/* Quick Eligibility Calculator (6 cols) */}
        <div className="desk:col-span-6 surface-card rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="fluid-h2 font-extrabold">Kalkulator Kelayakan Donor Cepat</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Evaluasi parameter tanda vital dan interval waktu sebelum menuju UTD.
              </p>
            </div>
            <select
              value={calcGender}
              onChange={(e) => setCalcGender(e.target.value as 'Laki-laki' | 'Perempuan')}
              className="rounded-xl px-2.5 py-1.5 text-xs font-bold field-control min-h-0"
              aria-label="Jenis Kelamin untuk Standar Hb"
            >
              <option value="Laki-laki">Pria (Hb ≥13.0)</option>
              <option value="Perempuan">Wanita (Hb ≥12.5)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Usia (Thn)
              </label>
              <input
                type="number"
                value={calcAge}
                onChange={(e) => setCalcAge(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Berat Badan (kg)
              </label>
              <input
                type="number"
                value={calcWeight}
                onChange={(e) => setCalcWeight(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Kadar Hb (g/dL)
              </label>
              <input
                type="number"
                step={0.1}
                value={calcHb}
                onChange={(e) => setCalcHb(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Sistolik (mmHg)
              </label>
              <input
                type="number"
                value={calcSys}
                onChange={(e) => setCalcSys(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Diastolik (mmHg)
              </label>
              <input
                type="number"
                value={calcDia}
                onChange={(e) => setCalcDia(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Jeda Donor (Hari)
              </label>
              <input
                type="number"
                value={calcDays}
                onChange={(e) => setCalcDays(parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3 py-2 text-sm tabular-nums field-control"
              />
            </div>
          </div>

          <div className="surface-inset rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-control)' }}>
              <span className="text-xs font-extrabold uppercase">Status Kelayakan</span>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                  calcPassed ? 'pill-ok' : 'pill-crit'
                }`}
              >
                {calcPassed ? 'LAYAK DONOR' : 'BELUM MEMENUHI SYARAT'}
              </span>
            </div>
            <div className="space-y-1.5 text-xs pt-1">
              {calcChecks.map((c) => (
                <div key={c.label} className="flex justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>{c.label}</span>
                  <span
                    className={`font-extrabold tabular-nums ${c.ok ? 'text-emerald-500' : ''}`}
                    style={!c.ok ? { color: 'var(--accent)' } : undefined}
                  >
                    {c.val} {c.ok ? '✓' : '✕'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Data Backup & Portability Panel */}
      <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs sm:text-sm font-extrabold">Portabilitas &amp; Cadangan Data Lokal</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Ekspor seluruh data pendonor, permintaan darah, stok, dan tiket booking ke file JSON atau pulihkan cadangan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportBackup}
            className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile"
          >
            Ekspor JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile"
          >
            Impor JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={onResetDemoData}
            className="px-3.5 py-2 rounded-xl text-xs font-extrabold pill-crit"
          >
            Reset Data Awal
          </button>
        </div>
      </div>
    </section>
  );
};
