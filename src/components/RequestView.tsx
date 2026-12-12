import React, { useRef, useState } from 'react';
import type {
  AboGroup,
  AuthUser,
  BloodComponent,
  BloodRequest,
  BloodType,
  RhFactor,
  UrgencyLevel,
} from '../types/nadidonor';
import { uploadMediaToServer } from '../utils/mediaUpload';

interface RequestViewProps {
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
  onCreateRequest: (req: Omit<BloodRequest, 'id' | 'bagsFulfilled' | 'timeLabel' | 'pledges'>) => void;
}

const HOSPITAL_PRESETS = [
  { hospital: 'RSUD Landak, Ngabang', city: 'Kab. Landak', ward: 'IGD / Bed 01' },
  { hospital: 'RSUD dr. Soedarso', city: 'Kota Pontianak', ward: 'ICU Lt. 2 / Bed 04' },
  { hospital: 'RS Santo Antonius', city: 'Kota Pontianak', ward: 'Penyakit Dalam / Ruang 204' },
];

export const RequestView: React.FC<RequestViewProps> = ({
  currentUser,
  isAuthLoading = false,
  onOpenAuthModal,
  onShowToast,
  onCreateRequest,
}) => {
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [hospital, setHospital] = useState('');
  const [ward, setWard] = useState('');
  const [city, setCity] = useState('Kab. Landak');
  const [mrn, setMrn] = useState('');
  const [doctor, setDoctor] = useState('');
  const [abo, setAbo] = useState<AboGroup>('O');
  const [rh, setRh] = useState<RhFactor>('+');
  const [component, setComponent] = useState<BloodComponent>('PRC');
  const [bagsNeeded, setBagsNeeded] = useState(2);
  const [urgency, setUrgency] = useState<UrgencyLevel>('mendesak');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAttachment(true);
    try {
      const res = await uploadMediaToServer({ file, purpose: 'request_doc', maxDim: 1024 });
      setAttachmentUrl(res.url);
      onShowToast('Lampiran Tersimpan', 'Foto lampiran berhasil disimpan.');
    } catch (err) {
      onShowToast('Gagal Mengunggah', err instanceof Error ? err.message : 'Coba file gambar lain.', true);
    } finally {
      setUploadingAttachment(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const bloodType = `${abo}${rh}` as BloodType;
    onCreateRequest({
      patientName: patientName.trim(),
      patientAge: parseInt(patientAge, 10) || 0,
      diagnosis: diagnosis.trim(),
      hospital: hospital.trim(),
      ward: ward.trim(),
      city: city.trim(),
      mrn: mrn.trim(),
      doctor: doctor.trim(),
      bloodType,
      component,
      bagsNeeded: Math.max(1, Math.min(10, bagsNeeded || 1)),
      urgency,
      contactName: contactName.trim(),
      contactPhone: contactPhone.trim(),
      notes: notes.trim(),
      attachmentUrl: attachmentUrl || undefined,
    });

    // Reset form
    setPatientName('');
    setPatientAge('');
    setDiagnosis('');
    setHospital('');
    setWard('');
    setCity('Kab. Landak');
    setMrn('');
    setDoctor('');
    setAbo('O');
    setRh('+');
    setComponent('PRC');
    setBagsNeeded(2);
    setUrgency('mendesak');
    setContactName('');
    setContactPhone('');
    setNotes('');
    setAttachmentUrl('');
  };

  return (
    <section>
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="fluid-h1 font-extrabold">Formulir Request Kebutuhan Darah</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Publikasikan kebutuhan darah pasien secara lengkap ke Bursa Darah.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
            Preset RS:
          </span>
          {HOSPITAL_PRESETS.map((p) => (
            <button
              key={p.hospital}
              type="button"
              onClick={() => {
                setHospital(p.hospital);
                setCity(p.city);
                if (!ward) setWard(p.ward);
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold btn-tactile min-h-0"
            >
              {p.hospital.split(',')[0]}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="surface-card rounded-3xl p-4 sm:p-6 space-y-5">
        <div>
          <h2
            className="text-xs font-extrabold uppercase tracking-wider pb-2 mb-3.5 border-b"
            style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
          >
            1. Data Klinis Pasien &amp; Rumah Sakit
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 desk:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nama Lengkap Pasien *
              </label>
              <input
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Contoh: Ny. Siti Aminah"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Usia Pasien (Tahun) *
              </label>
              <input
                type="number"
                required
                min={0}
                max={120}
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                placeholder="42"
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Diagnosis / Indikasi Medis *
              </label>
              <input
                type="text"
                required
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Contoh: Anemia berat pasca operasi"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nama Rumah Sakit / UTD *
              </label>
              <input
                type="text"
                required
                value={hospital}
                onChange={(e) => setHospital(e.target.value)}
                placeholder="Contoh: RSUD Landak, Ngabang"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Bangsal / Ruangan &amp; No. Bed *
              </label>
              <input
                type="text"
                required
                value={ward}
                onChange={(e) => setWard(e.target.value)}
                placeholder="Contoh: ICU Lt. 2 / Bed 04"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Kota / Kabupaten RS *
              </label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nomor Rekam Medis (RM) *
              </label>
              <input
                type="text"
                required
                value={mrn}
                onChange={(e) => setMrn(e.target.value)}
                placeholder="Contoh: RM-2026-09412"
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Dokter Penanggung Jawab (DPJP) *
              </label>
              <input
                type="text"
                required
                value={doctor}
                onChange={(e) => setDoctor(e.target.value)}
                placeholder="Contoh: dr. Budi Santoso, Sp.PD"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
          </div>
        </div>

        <div>
          <h2
            className="text-xs font-extrabold uppercase tracking-wider pb-2 mb-3.5 border-b"
            style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
          >
            2. Spesifikasi Komponen Darah &amp; Urgensi
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 desk:grid-cols-4 gap-3.5">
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
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="AB">AB</option>
                  <option value="O">O</option>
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
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Komponen Darah *
              </label>
              <select
                value={component}
                onChange={(e) => setComponent(e.target.value as BloodComponent)}
                required
                className="w-full rounded-xl px-3.5 py-2 text-sm font-semibold field-control"
              >
                <option value="PRC">Packed Red Cells (PRC)</option>
                <option value="WB">Whole Blood (WB)</option>
                <option value="TC">Thrombocyte Concentrate (TC)</option>
                <option value="FFP">Fresh Frozen Plasma (FFP)</option>
                <option value="Cryo">Cryoprecipitate (Cryo)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Jumlah Kantong (1-10) *
              </label>
              <input
                type="number"
                required
                min={1}
                max={10}
                value={bagsNeeded}
                onChange={(e) => setBagsNeeded(parseInt(e.target.value, 10) || 1)}
                className="w-full rounded-xl px-3.5 py-2 text-sm font-extrabold tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Tingkat Urgensi *
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                required
                className="w-full rounded-xl px-3.5 py-2 text-sm font-bold field-control"
              >
                <option value="cito">Cito / Darurat (&lt; 2 Jam)</option>
                <option value="mendesak">Mendesak (&lt; 12 Jam)</option>
                <option value="terjadwal">Terjadwal</option>
              </select>
            </div>
          </div>
        </div>

        <div>
          <h2
            className="text-xs font-extrabold uppercase tracking-wider pb-2 mb-3.5 border-b"
            style={{ color: 'var(--accent)', borderColor: 'var(--border-control)' }}
          >
            3. Narahubung Keluarga &amp; Catatan Klinis
          </h2>
          <div className="grid grid-cols-1 desk:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Nama Narahubung *
              </label>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contoh: Bpk. Ahmad Fauzi (Suami)"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                No. WhatsApp / Telepon *
              </label>
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="0813xxxxxxxx"
                className="w-full rounded-xl px-3.5 py-2 text-sm tabular-nums field-control"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Catatan Bank Darah / Sampel
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Sampel darah sudah di UTD PMI"
                className="w-full rounded-xl px-3.5 py-2 text-sm field-control"
              />
            </div>
          </div>

          <div className="mt-3.5 surface-inset rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {attachmentUrl && (
                <img
                  src={attachmentUrl}
                  alt="Lampiran permintaan darah"
                  className="w-11 h-11 rounded-xl object-cover shrink-0 border"
                  style={{ borderColor: 'var(--border-control)' }}
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-extrabold">
                  Lampiran Foto Surat Permintaan / Resep RS (Opsional)
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Membantu pendonor memverifikasi surat kebutuhan darah dengan cepat.
                </p>
              </div>
            </div>

            {isAuthLoading ? (
              <div
                role="status"
                aria-busy="true"
                aria-label="Memeriksa sesi unggah lampiran"
                className="h-9 w-40 rounded-xl auth-skeleton shrink-0"
              />
            ) : currentUser ? (
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAttachmentChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAttachment}
                  onClick={() => fileRef.current?.click()}
                  className="btn-tactile min-h-0 px-3.5 py-2 rounded-xl text-xs font-extrabold disabled:opacity-60"
                >
                  {uploadingAttachment
                    ? 'Mengunggah...'
                    : attachmentUrl
                      ? 'Ganti Foto'
                      : 'Unggah Foto Lampiran'}
                </button>
                {attachmentUrl && (
                  <button
                    type="button"
                    onClick={() => setAttachmentUrl('')}
                    className="btn-tactile min-h-0 px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    Hapus
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuthModal('login')}
                className="btn-tactile min-h-0 px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0"
              >
                Masuk untuk Unggah Foto
              </button>
            )}
          </div>
        </div>

        <div
          className="pt-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Permintaan langsung tampil di urutan teratas Bursa Darah dengan penanda sorotan.
          </p>
          <button
            type="submit"
            className="w-full sm:w-auto px-6 py-3 rounded-xl text-xs sm:text-sm font-extrabold btn-cta whitespace-nowrap"
          >
            Publikasikan Permintaan Darah
          </button>
        </div>
      </form>
    </section>
  );
};
