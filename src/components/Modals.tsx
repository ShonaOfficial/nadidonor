import React, { useEffect, useState } from 'react';
import { BLOOD_TYPES, TRANSFUSION_RULES, UTD_LIST } from '../constants/nadidonor';
import type {
  AuthUser,
  BloodRequest,
  BloodType,
  ChatSettings,
  Donor,
  SiteSettings,
} from '../types/nadidonor';
import type { StartChatPayload } from '../hooks/useDirectChat';
import { buildDonorQrPayload, calculateEligibility, findCompatibleDonors, formatDateID } from '../utils/medical';
import { buildRequestInviteWaLink, buildRequestInviteWaMessage } from '../utils/whatsappChat';
import { QrCodeImage } from './QrCodeImage';

/* =========================================================================
   1. MODAL KONFIRMASI BANTU DONOR
   ========================================================================= */
interface HelpDonorModalProps {
  request: BloodRequest | null;
  donors: Donor[];
  onClose: () => void;
  onConfirm: (reqId: string, donorName: string, donorBlood: BloodType, donorPhone: string) => void;
}

export const HelpDonorModal: React.FC<HelpDonorModalProps> = ({
  request,
  donors,
  onClose,
  onConfirm,
}) => {
  const [selectedDonorId, setSelectedDonorId] = useState('');
  const [donorName, setDonorName] = useState('');
  const [donorBlood, setDonorBlood] = useState<BloodType>('O+');
  const [donorPhone, setDonorPhone] = useState('');

  useEffect(() => {
    if (!request) return;
    if (donors.length > 0) {
      setSelectedDonorId(donors[0].id);
      setDonorName(donors[0].name);
      setDonorBlood(donors[0].bloodType);
      setDonorPhone(donors[0].phone);
    } else {
      setSelectedDonorId('');
      setDonorName('');
      setDonorBlood(request.bloodType);
      setDonorPhone('');
    }
  }, [request, donors]);

  if (!request) return null;

  const validDonors = TRANSFUSION_RULES[request.bloodType]?.rbcFrom || [];
  const isCompatible = validDonors.includes(donorBlood);

  const handleSelectProfile = (id: string) => {
    setSelectedDonorId(id);
    const d = donors.find((x) => x.id === id);
    if (d) {
      setDonorName(d.name);
      setDonorBlood(d.bloodType);
      setDonorPhone(d.phone);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(request.id, donorName.trim(), donorBlood, donorPhone.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end desk:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 desk:p-4">
      <div className="surface-card rounded-t-3xl desk:rounded-3xl w-full desk:max-w-md p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mb-3 desk:hidden" />
        <div
          className="flex items-start justify-between gap-3 pb-3 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">Konfirmasi Kesediaan Donor</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Pasien: {request.patientName} ({request.mrn})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl btn-tactile min-h-0"
            aria-label="Tutup"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="surface-inset rounded-2xl p-3.5 text-xs space-y-1.5">
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--text-muted)' }}>Rumah Sakit / Unit</span>
              <span className="font-bold text-right">
                {request.hospital} · {request.ward}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--text-muted)' }}>Kebutuhan Darah</span>
              <span className="font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                {request.bloodType} ({request.component}) · Kurang {Math.max(0, request.bagsNeeded - request.bagsFulfilled)}{' '}
                Kantong
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--text-muted)' }}>Narahubung Keluarga</span>
              <span className="font-semibold text-right">
                {request.contactName} ({request.contactPhone})
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Gunakan Profil Pendonor Terdaftar
            </label>
            <select
              value={selectedDonorId}
              onChange={(e) => handleSelectProfile(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
            >
              <option value="">-- Isi Nama Secara Manual --</option>
              {donors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.bloodType} · {d.id})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nama Pendonor *
              </label>
              <input
                type="text"
                required
                value={donorName}
                onChange={(e) => setDonorName(e.target.value)}
                placeholder="Nama lengkap"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Gol. Darah Anda *
              </label>
              <select
                value={donorBlood}
                onChange={(e) => setDonorBlood(e.target.value as BloodType)}
                required
                className="w-full rounded-xl px-3.5 py-2 text-sm font-bold field-control"
              >
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isCompatible && (
            <div className="rounded-xl p-3 text-xs pill-warn font-medium">
              <strong>Catatan Kompatibilitas:</strong> Golongan <strong>{donorBlood}</strong> tidak cocok langsung
              untuk pasien <strong>{request.bloodType}</strong>, namun tetap dapat tercatat sebagai donor pengganti stok
              di UTD PMI.
            </div>
          )}

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              No. WhatsApp / Telepon *
            </label>
            <input
              type="tel"
              required
              value={donorPhone}
              onChange={(e) => setDonorPhone(e.target.value)}
              placeholder="0812xxxxxxxx"
              className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold btn-tactile">
              Batal
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl text-xs font-extrabold btn-cta">
              Konfirmasi (+1 Kantong)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* =========================================================================
   2. MODAL BOOKING JADWAL DONOR UTD
   ========================================================================= */
interface BookingModalProps {
  utdId: string | null;
  donors: Donor[];
  onClose: () => void;
  onCreateBooking: (utdId: string, donorId: string, date: string, slot: string, type: string) => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  utdId,
  donors,
  onClose,
  onCreateBooking,
}) => {
  const utd = UTD_LIST.find((u) => u.id === utdId);
  const [donorId, setDonorId] = useState(donors[0]?.id || '');
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [slot, setSlot] = useState('08:00 - 10:00 WIB');
  const [type, setType] = useState('Donor Darah Sukarela (Whole Blood)');

  useEffect(() => {
    if (donors.length > 0 && !donors.some((d) => d.id === donorId)) {
      setDonorId(donors[0].id);
    }
  }, [donors, donorId]);

  if (!utd) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!donorId) return;
    onCreateBooking(utd.id, donorId, date, slot, type);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end desk:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 desk:p-4">
      <div className="surface-card rounded-t-3xl desk:rounded-3xl w-full desk:max-w-md p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mb-3 desk:hidden" />
        <div
          className="flex items-start justify-between gap-3 pb-3 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">Booking Jadwal Donor Darah</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {utd.name} · {utd.address}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl btn-tactile min-h-0"
            aria-label="Tutup"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Pilih Pendonor *
            </label>
            <select
              value={donorId}
              onChange={(e) => setDonorId(e.target.value)}
              required
              className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
            >
              {donors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.bloodType} · {d.id})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Tanggal Kunjungan *
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Sesi Waktu *
              </label>
              <select
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
                required
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              >
                <option value="08:00 - 10:00 WIB">08:00 - 10:00 WIB</option>
                <option value="10:00 - 12:00 WIB">10:00 - 12:00 WIB</option>
                <option value="13:00 - 15:00 WIB">13:00 - 15:00 WIB</option>
                <option value="15:00 - 17:00 WIB">15:00 - 17:00 WIB</option>
                <option value="19:00 - 21:00 WIB">19:00 - 21:00 WIB</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Jenis Donasi
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
            >
              <option value="Donor Darah Sukarela (Whole Blood)">Donor Darah Sukarela (Whole Blood)</option>
              <option value="Donor Pengganti Keluarga">Donor Pengganti Keluarga</option>
              <option value="Donor Apheresis (Trombosit/Plasma)">Donor Apheresis (Trombosit/Plasma)</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold btn-tactile">
              Batal
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl text-xs font-extrabold btn-cta">
              Terbitkan Kode Booking
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* =========================================================================
   3. MODAL CARI PENDONOR COCOK (SMART MATCHING)
   ========================================================================= */
interface CompatibleDonorsModalProps {
  request: BloodRequest | null;
  donors: Donor[];
  currentUser: AuthUser | null;
  chatSettings: ChatSettings;
  siteSettings: SiteSettings;
  onStartDirectChat: (payload: StartChatPayload) => void;
  onClose: () => void;
  onQuickPledge: (reqId: string, donor: Donor) => void;
  onCopyText: (text: string, title: string) => void;
}

export const CompatibleDonorsModal: React.FC<CompatibleDonorsModalProps> = ({
  request,
  donors,
  currentUser,
  chatSettings,
  siteSettings,
  onStartDirectChat,
  onClose,
  onQuickPledge,
  onCopyText,
}) => {
  if (!request) return null;

  const matches = findCompatibleDonors(request.bloodType, donors);

  const copyInvite = (donor: Donor) => {
    const msg = buildRequestInviteWaMessage(request, donor, chatSettings, siteSettings);
    onCopyText(msg, `Pesan Undangan untuk ${donor.name} Disalin`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end desk:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 desk:p-4">
      <div className="surface-card rounded-t-3xl desk:rounded-3xl w-full desk:max-w-lg p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mb-3 desk:hidden" />
        <div
          className="flex items-start justify-between gap-3 pb-3 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">
              Pendonor Kompatibel ({request.bloodType})
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Cocok untuk {request.patientName} · Menerima dari{' '}
              {TRANSFUSION_RULES[request.bloodType]?.rbcFrom.join(', ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl btn-tactile min-h-0"
            aria-label="Tutup"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {matches.length === 0 ? (
            <div className="surface-inset rounded-2xl p-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              Belum ada pendonor terdaftar yang kompatibel dengan golongan darah {request.bloodType}.
            </div>
          ) : (
            matches.map(({ donor, eligibility, isExactMatch }) => (
              <div
                key={donor.id}
                className="surface-inset rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="px-2 py-0.5 rounded-md text-xs font-extrabold text-white tabular-nums"
                      style={{ background: 'var(--accent)' }}
                    >
                      {donor.bloodType}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        eligibility.unavailable
                          ? 'pill-crit'
                          : eligibility.eligible
                            ? 'pill-ok'
                            : 'pill-warn'
                      }`}
                    >
                      {eligibility.label}
                    </span>
                    {isExactMatch && (
                      <span className="text-[10px] font-extrabold" style={{ color: 'var(--accent-alt)' }}>
                        Kecocokan Identik
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-extrabold mt-1 truncate">{donor.name}</p>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {donor.city} · {donor.phone} · {donor.donationCount}x donor
                    {donor.createdByUserName && (donor.phoneOnlyRegistration || !donor.ownerUserId)
                      ? ` · Diinput oleh ${donor.createdByUserName}`
                      : ''}
                  </p>
                  {eligibility.unavailable && donor.donorUnavailableReason && (
                    <p className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>
                      Catatan: {donor.donorUnavailableReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {chatSettings.inAppChatEnabled !== false &&
                    donor.ownerUserId &&
                    donor.ownerUserId !== currentUser?.id && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onStartDirectChat({
                            donorId: donor.id,
                            targetUserId: donor.ownerUserId,
                            requestId: request.id,
                            contextLabel: `Permintaan ${request.bloodType} · ${request.patientName}`,
                          });
                        }}
                        className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-cta min-h-[38px]"
                      >
                        Chat Langsung
                      </button>
                    )}
                  {(() => {
                    const waUrl = buildRequestInviteWaLink(request, donor, chatSettings, siteSettings);
                    return waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[38px] inline-flex items-center"
                        style={{ color: '#059669' }}
                      >
                        Chat WA
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => copyInvite(donor)}
                        className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile min-h-[38px]"
                      >
                        Salin WA
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    disabled={Boolean(eligibility.unavailable)}
                    onClick={() => onQuickPledge(request.id, donor)}
                    className={`px-3 py-2 rounded-xl text-[11px] font-extrabold min-h-[38px] ${
                      eligibility.unavailable ? 'btn-tactile opacity-50 cursor-not-allowed' : 'btn-tactile'
                    }`}
                  >
                    {eligibility.unavailable ? 'Nonaktif' : 'Tugaskan (+1)'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   4. MODAL SIMULASI VERIFIKASI QR PETUGAS UTD
   ========================================================================= */
interface QrVerifyModalProps {
  donor: Donor | null;
  onClose: () => void;
}

export const QrVerifyModal: React.FC<QrVerifyModalProps> = ({ donor, onClose }) => {
  if (!donor) return null;
  const elig = calculateEligibility(donor.lastDonorDate, donor.donorAvailable);

  return (
    <div className="fixed inset-0 z-50 flex items-end desk:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 desk:p-4">
      <div className="surface-card rounded-t-3xl desk:rounded-3xl w-full desk:max-w-md p-5 sm:p-6">
        <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mb-3 desk:hidden" />
        <div
          className="flex items-start justify-between gap-3 pb-3 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">Verifikasi Pemindai QR UTD</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Payload tervalidasi untuk registrasi cepat di loket PMI
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl btn-tactile min-h-0"
            aria-label="Tutup"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex flex-col items-center justify-center py-2">
            <div className="w-36 h-36 p-2 rounded-2xl bg-white shadow-md flex items-center justify-center overflow-hidden">
              <QrCodeImage
                data={buildDonorQrPayload(donor)}
                size={300}
                alt={`QR Verifikasi ${donor.id}`}
              />
            </div>
            <span className="text-[11px] font-bold mt-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {buildDonorQrPayload(donor)}
            </span>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-2xl pill-ok">
            <span className="text-xs font-extrabold">STATUS IDENTITAS: VALID &amp; AKTIF</span>
            <span className="text-sm font-extrabold tabular-nums">{donor.bloodType}</span>
          </div>

          <div className="surface-inset rounded-2xl p-3.5 text-xs space-y-2">
            <div className="flex justify-between">
              <span style={{ color: 'var(--text-muted)' }}>ID Pendonor</span>
              <span className="font-extrabold tabular-nums">{donor.id}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--text-muted)' }}>Nama Pemilik</span>
              <span className="font-bold">{donor.name}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--text-muted)' }}>NIK Terverifikasi</span>
              <span className="font-bold tabular-nums">
                {donor.nik.slice(0, 6)}••••••{donor.nik.slice(-4)}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--text-muted)' }}>Kelayakan Medis</span>
              <span className="font-extrabold">{elig.label}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--text-muted)' }}>Donor Terakhir</span>
              <span className="font-bold tabular-nums">{formatDateID(donor.lastDonorDate)}</span>
            </div>
          </div>

          <button type="button" onClick={onClose} className="w-full py-2.5 rounded-xl text-xs font-extrabold btn-cta">
            Selesai Verifikasi
          </button>
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   5. MODAL EDIT PROFIL PENDONOR
   ========================================================================= */
interface EditDonorModalProps {
  donor: Donor | null;
  onClose: () => void;
  onSave: (updated: Donor) => void;
}

export const EditDonorModal: React.FC<EditDonorModalProps> = ({ donor, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [weight, setWeight] = useState(60);
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [lastDonorDate, setLastDonorDate] = useState('');
  const [bloodType, setBloodType] = useState<BloodType>('O+');
  const [donorAvailable, setDonorAvailable] = useState(true);
  const [donorUnavailableReason, setDonorUnavailableReason] = useState('');

  useEffect(() => {
    if (!donor) return;
    setName(donor.name);
    setWeight(donor.weight);
    setPhone(donor.phone);
    setCity(donor.city);
    setLastDonorDate(donor.lastDonorDate || '');
    setBloodType(donor.bloodType);
    setDonorAvailable(donor.donorAvailable !== false);
    setDonorUnavailableReason(donor.donorUnavailableReason || '');
  }, [donor]);

  if (!donor) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...donor,
      name: name.trim(),
      weight,
      phone: phone.trim(),
      city: city.trim(),
      lastDonorDate,
      bloodType,
      donorAvailable,
      donorUnavailableReason: donorAvailable ? '' : donorUnavailableReason.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end desk:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 desk:p-4">
      <div className="surface-card rounded-t-3xl desk:rounded-3xl w-full desk:max-w-md p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mb-3 desk:hidden" />
        <div
          className="flex items-start justify-between gap-3 pb-3 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">Perbarui Data Pendonor</h3>
            <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              ID: {donor.id}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl btn-tactile min-h-0" aria-label="Tutup">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Nama Lengkap *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Gol. Darah *
              </label>
              <select
                value={bloodType}
                onChange={(e) => setBloodType(e.target.value as BloodType)}
                className="w-full rounded-xl px-3 py-2 text-sm font-bold field-control"
              >
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Berat Badan (kg, opsional)
              </label>
              <input
                type="number"
                min={0}
                max={200}
                step={0.5}
                value={weight || ''}
                placeholder="Opsional"
                onChange={(e) => setWeight(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                No. WhatsApp *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Kota Domisili *
              </label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Tanggal Donor Terakhir
            </label>
            <input
              type="date"
              value={lastDonorDate}
              onChange={(e) => setLastDonorDate(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
            />
          </div>

          <div className="surface-inset rounded-2xl p-3.5 space-y-2">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={!donorAvailable}
                onChange={(e) => setDonorAvailable(!e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-rose-600 rounded shrink-0"
              />
              <span className="min-w-0">
                <span className="text-xs font-extrabold block">
                  Nonaktifkan status pendonor (Tidak Bisa Donor)
                </span>
                <span className="text-[11px] block mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Tandai jika pendonor saat ini tidak dapat melakukan donor darah.
                </span>
              </span>
            </label>
            {!donorAvailable && (
              <input
                type="text"
                maxLength={140}
                value={donorUnavailableReason}
                onChange={(e) => setDonorUnavailableReason(e.target.value)}
                placeholder="Catatan / alasan (opsional)"
                className="w-full rounded-xl px-3 py-2 text-xs field-control"
              />
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold btn-tactile">
              Batal
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl text-xs font-extrabold btn-cta">
              Simpan Perubahan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
