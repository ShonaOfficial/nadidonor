import React, { useEffect, useState } from 'react';
import type { Donor } from '../types/nadidonor';
import { generateCertificateDataUrl } from '../utils/certificateGenerator';
import { getDonorMilestone } from '../utils/medical';

interface CertificateModalProps {
  donor: Donor | null;
  onClose: () => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  donor,
  onClose,
  onShowToast,
}) => {
  const [certUrl, setCertUrl] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!donor) return;
    let cancelled = false;
    setLoading(true);
    void generateCertificateDataUrl(donor)
      .then((url) => {
        if (!cancelled) setCertUrl(url);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [donor]);

  if (!donor) return null;

  const count = donor.donationCount || 0;
  const milestone = getDonorMilestone(count);

  const handleDownloadPNG = () => {
    if (!certUrl) return;
    const link = document.createElement('a');
    link.download = `Sertifikat-NadiDonor-${donor.id}.png`;
    link.href = certUrl;
    link.click();
    onShowToast(
      'Sertifikat Diunduh',
      `Sertifikat Apresiasi untuk ${donor.name} berhasil diunduh dalam resolusi tinggi.`
    );
  };

  const handlePrintPDF = () => {
    if (!certUrl) return;
    document.body.classList.add('printing-certificate');
    const cleanup = () => {
      document.body.classList.remove('printing-certificate');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1200);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4 print:hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cert-modal-title"
      >
        <div className="surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-3xl max-h-[92vh] overflow-y-auto space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p
                className="text-[11px] font-bold uppercase tracking-[0.14em]"
                style={{ color: 'var(--accent)' }}
              >
                Apresiasi Pendonor · {milestone.tier}
              </p>
              <h2 id="cert-modal-title" className="fluid-h2 font-extrabold mt-0.5">
                Sertifikat Penghargaan — {donor.name}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Total {count} kali donor darah ({count * 3} nyawa terbantu). Unduh PNG resolusi tinggi atau cetak PDF A4.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn-tactile min-h-0 px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0"
            >
              Tutup
            </button>
          </div>

          <div className="surface-inset rounded-2xl p-3 sm:p-4 flex items-center justify-center min-h-[260px]">
            {loading || !certUrl ? (
              <p className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                Menyiapkan sertifikat penghargaan...
              </p>
            ) : (
              <img
                src={certUrl}
                alt={`Sertifikat Apresiasi ${donor.name}`}
                className="w-full h-auto rounded-xl shadow-lg border border-slate-200"
              />
            )}
          </div>

          <div
            className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t"
            style={{ borderColor: 'var(--border-control)' }}
          >
            <button
              type="button"
              onClick={handleDownloadPNG}
              disabled={!certUrl || loading}
              className="btn-tactile px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
            >
              Unduh Gambar PNG
            </button>
            <button
              type="button"
              onClick={handlePrintPDF}
              disabled={!certUrl || loading}
              className="btn-cta px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
            >
              Cetak / Simpan PDF
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated Single-Page Certificate Print Target */}
      {certUrl && (
        <div id="printable-certificate-sheet" className="hidden">
          <img
            src={certUrl}
            alt={`Sertifikat Apresiasi ${donor.name}`}
            className="w-full h-auto block"
          />
        </div>
      )}
    </>
  );
};
