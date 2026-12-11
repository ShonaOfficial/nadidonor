import React, { useMemo, useState } from 'react';
import { BLOOD_TYPES } from '../constants/nadidonor';
import type { AuthUser, BloodType, Donor, DonorEvent } from '../types/nadidonor';
import { downloadEventICS } from '../utils/calendarIcs';
import { LeaderboardPanel } from './LeaderboardPanel';

interface AcaraViewProps {
  events: DonorEvent[];
  donors: Donor[];
  currentUser: AuthUser | null;
  onRegisterEvent: (
    eventId: string,
    payload: { name: string; phone: string; bloodType: BloodType; donorId?: string }
  ) => Promise<boolean>;
  onCheckInEvent: (
    eventId: string,
    payload: { code: string; recordDonation: boolean }
  ) => Promise<boolean>;
  onOpenAdminEvents: () => void;
  onSelectDonorCard: (donorId: string) => void;
  onOpenCertificate: (donor: Donor) => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

function formatEventDate(isoDate: string): string {
  try {
    const dt = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return isoDate;
    return dt.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

export const AcaraView: React.FC<AcaraViewProps> = ({
  events,
  donors,
  currentUser,
  onRegisterEvent,
  onCheckInEvent,
  onOpenAdminEvents,
  onSelectDonorCard,
  onOpenCertificate,
  onShowToast,
}) => {
  const [cityFilter, setCityFilter] = useState('ALL');
  const [registerModalEvent, setRegisterModalEvent] = useState<DonorEvent | null>(null);
  const [checkInModalEvent, setCheckInModalEvent] = useState<DonorEvent | null>(null);

  const ownDonor = useMemo(
    () =>
      currentUser
        ? donors.find((d) => d.id === currentUser.linkedDonorId || d.ownerUserId === currentUser.id) || null
        : null,
    [currentUser, donors]
  );

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regBlood, setRegBlood] = useState<BloodType>('O+');
  const [submittingReg, setSubmittingReg] = useState(false);

  // Quick QR Check-in modal state (for Admin)
  const [scanCode, setScanCode] = useState('');
  const [recordDonation, setRecordDonation] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);

  const cities = useMemo(() => {
    const set = new Set<string>();
    events.forEach((ev) => {
      if (ev.city?.trim()) set.add(ev.city.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [events]);

  const filteredEvents = useMemo(() => {
    return [...events]
      .filter((ev) => cityFilter === 'ALL' || ev.city.trim() === cityFilter)
      .sort((a, b) => {
        if (a.status === 'open' && b.status !== 'open') return -1;
        if (a.status !== 'open' && b.status === 'open') return 1;
        return a.date.localeCompare(b.date);
      });
  }, [events, cityFilter]);

  const openRegisterModal = (ev: DonorEvent) => {
    setRegisterModalEvent(ev);
    setRegName(ownDonor?.name || currentUser?.name || '');
    setRegPhone(ownDonor?.phone || currentUser?.phone || '');
    setRegBlood(ownDonor?.bloodType || currentUser?.bloodType || 'O+');
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registerModalEvent) return;
    setSubmittingReg(true);
    try {
      const ok = await onRegisterEvent(registerModalEvent.id, {
        name: regName.trim(),
        phone: regPhone.trim(),
        bloodType: regBlood,
        donorId: ownDonor?.id,
      });
      if (ok) {
        setRegisterModalEvent(null);
      }
    } finally {
      setSubmittingReg(false);
    }
  };

  const handleSubmitCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInModalEvent || !scanCode.trim()) return;
    setCheckingIn(true);
    try {
      const ok = await onCheckInEvent(checkInModalEvent.id, {
        code: scanCode.trim(),
        recordDonation,
      });
      if (ok) {
        setScanCode('');
      }
    } finally {
      setCheckingIn(false);
    }
  };

  const isUserRegistered = (ev: DonorEvent): boolean => {
    if (!currentUser && !ownDonor) return false;
    return (ev.registrations || []).some(
      (r) =>
        (currentUser?.id && r.userId === currentUser.id) ||
        (ownDonor?.id && r.donorId === ownDonor.id)
    );
  };

  return (
    <section className="space-y-6">
      {/* Header Hero */}
      <div className="surface-card rounded-3xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            Agenda Komunitas &amp; Mobil Unit PMI
          </p>
          <h1 className="fluid-h2 font-extrabold mt-0.5">
            Jadwal Aksi Donor Darah &amp; Papan Apresiasi
          </h1>
          <p className="text-xs sm:text-sm mt-1 max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
            Daftar aksi donor massal di sekitar Anda, simpan pengingat ke kalender HP (.ics), dan tunjukkan QR Kartu Digital saat check-in di lokasi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            aria-label="Filter wilayah aksi donor"
            className="field-control rounded-xl px-3 py-2 text-xs font-bold"
          >
            <option value="ALL">Semua Wilayah</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {currentUser?.role === 'admin' && (
            <button
              type="button"
              onClick={onOpenAdminEvents}
              className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap"
            >
              Kelola Acara &amp; Check-in
            </button>
          )}
        </div>
      </div>

      {/* Events Grid */}
      {filteredEvents.length === 0 ? (
        <div className="surface-card rounded-3xl p-8 text-center space-y-2">
          <p className="text-sm font-extrabold">Belum ada jadwal aksi donor pada wilayah ini</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Ubah filter wilayah atau pantau terus agenda mobil unit PMI terbaru dari Admin NadiDonor.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredEvents.map((ev) => {
            const regs = Array.isArray(ev.registrations) ? ev.registrations : [];
            const registeredCount = regs.length;
            const checkedInCount = regs.filter((r) => r.status === 'checked_in').length;
            const pct = Math.min(100, Math.round((registeredCount / Math.max(1, ev.quota)) * 100));
            const full = registeredCount >= ev.quota;
            const alreadyJoined = isUserRegistered(ev);
            const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${ev.locationName}, ${ev.address}, ${ev.city}`
            )}`;

            return (
              <article
                key={ev.id}
                className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          ev.status === 'open'
                            ? full
                              ? 'pill-warn'
                              : 'pill-ok'
                            : 'pill-warn'
                        }`}
                      >
                        {ev.status === 'open'
                          ? full
                            ? 'Kuota Penuh'
                            : 'Pendaftaran Dibuka'
                          : ev.status === 'completed'
                            ? 'Selesai'
                            : 'Ditutup'}
                      </span>
                      <span
                        className="text-[11px] font-bold px-2 py-0.5 rounded-full surface-inset"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {ev.city}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      {ev.id}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold leading-snug">{ev.title}</h2>
                    <p className="text-xs font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>
                      {ev.organizer}
                    </p>
                  </div>

                  <div className="surface-inset rounded-2xl p-3 space-y-1.5 text-xs">
                    <p className="font-bold">
                      {formatEventDate(ev.date)} · {ev.startTime} - {ev.endTime} WIB
                    </p>
                    <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {ev.locationName}
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {ev.address}
                    </p>
                    {ev.contactPhone && (
                      <p className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        Narahubung: <strong>{ev.contactPhone}</strong>
                      </p>
                    )}
                  </div>

                  {ev.description && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {ev.description}
                    </p>
                  )}

                  {/* Quota Progress */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold">
                        Peserta Terdaftar: <span className="tabular-nums">{registeredCount} / {ev.quota}</span>
                      </span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        Check-in: {checkedInCount}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden surface-inset">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          background: full ? '#f59e0b' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div
                  className="flex flex-wrap items-center gap-2 pt-3 border-t"
                  style={{ borderColor: 'var(--border-control)' }}
                >
                  {ev.status === 'open' && !full ? (
                    <button
                      type="button"
                      onClick={() => openRegisterModal(ev)}
                      disabled={alreadyJoined}
                      className={`flex-1 px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap ${
                        alreadyJoined ? 'btn-tactile opacity-75' : 'btn-cta'
                      }`}
                    >
                      {alreadyJoined ? 'Anda Sudah Terdaftar ✓' : 'Daftar Ikut Donor'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="flex-1 btn-tactile px-4 py-2 rounded-xl text-xs font-extrabold opacity-60"
                    >
                      {ev.status === 'completed' ? 'Acara Selesai' : 'Pendaftaran Ditutup'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      downloadEventICS(ev);
                      onShowToast(
                        'Kalender Disimpan (.ics)',
                        `Pengingat acara "${ev.title}" siap ditambahkan ke kalender HP Anda.`
                      );
                    }}
                    className="btn-tactile px-3 py-2 rounded-xl text-xs font-extrabold"
                  >
                    Kalender (.ics)
                  </button>

                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-tactile px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center"
                  >
                    Maps ↗
                  </a>

                  {currentUser?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckInModalEvent(ev);
                        setScanCode('');
                      }}
                      className="btn-tactile px-3 py-2 rounded-xl text-xs font-extrabold"
                      style={{ color: 'var(--accent)' }}
                    >
                      Check-in QR
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Embedded Community Appreciation Leaderboard (Feature 5) */}
      <LeaderboardPanel
        donors={donors}
        currentUserId={currentUser?.id}
        onSelectDonorCard={onSelectDonorCard}
        onOpenCertificate={onOpenCertificate}
      />

      {/* Event Registration Modal */}
      {registerModalEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase" style={{ color: 'var(--accent)' }}>
                  Pendaftaran Peserta Aksi Donor
                </p>
                <h2 className="text-base font-extrabold mt-0.5">{registerModalEvent.title}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {formatEventDate(registerModalEvent.date)} · {registerModalEvent.startTime}-{registerModalEvent.endTime} WIB
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegisterModalEvent(null)}
                className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitRegistration(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Nama sesuai KTP / Kartu Donor"
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Nomor HP / WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Golongan Darah *</label>
                  <select
                    value={regBlood}
                    onChange={(e) => setRegBlood(e.target.value as BloodType)}
                    className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-bold"
                  >
                    {BLOOD_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {ownDonor && (
                <div className="surface-inset rounded-xl p-2.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Terhubung otomatis dengan Kartu Digital Anda: <strong>{ownDonor.id}</strong>. Tunjukkan QR Kartu Digital saat check-in di lokasi.
                </div>
              )}

              <button
                type="submit"
                disabled={submittingReg}
                className="btn-cta w-full py-2.5 rounded-xl text-sm font-extrabold disabled:opacity-60"
              >
                {submittingReg ? 'Memproses Pendaftaran...' : 'Konfirmasi Daftar Peserta'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Admin Quick QR Check-in Modal */}
      {checkInModalEvent && currentUser?.role === 'admin' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase" style={{ color: 'var(--accent)' }}>
                  Petugas Check-in QR
                </p>
                <h2 className="text-base font-extrabold mt-0.5">{checkInModalEvent.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckInModalEvent(null)}
                className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitCheckIn(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  Scan / Tempel QR Kartu Digital, ID Pendonor, atau Nomor HP
                </label>
                <input
                  type="text"
                  required
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder="NADIDONOR|ND-2026-8841|... atau ND-2026-8841 atau 0812..."
                  className="field-control w-full rounded-xl px-3.5 py-2.5 text-sm font-mono"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordDonation}
                  onChange={(e) => setRecordDonation(e.target.checked)}
                  className="w-4 h-4 accent-rose-600"
                />
                <span>Sekaligus catat +1 riwayat donor ke Kartu Digital pendonor</span>
              </label>

              <button
                type="submit"
                disabled={checkingIn}
                className="btn-cta w-full py-2.5 rounded-xl text-sm font-extrabold disabled:opacity-60"
              >
                {checkingIn ? 'Memverifikasi...' : 'Proses Check-in Peserta'}
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
