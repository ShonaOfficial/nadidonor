import React, { useEffect, useState } from 'react';
import { COMPONENT_NAMES } from '../constants/nadidonor';
import type { BloodRequest } from '../types/nadidonor';
import {
  dataUrlToFile,
  generateEmergencyPosterDataUrl,
  type PosterFormat,
} from '../utils/posterGenerator';

interface EmergencyPosterModalProps {
  request: BloodRequest | null;
  onClose: () => void;
  onShowToast: (title: string, message: string, isError?: boolean) => void;
}

export const EmergencyPosterModal: React.FC<EmergencyPosterModalProps> = ({
  request,
  onClose,
  onShowToast,
}) => {
  const [format, setFormat] = useState<PosterFormat>('square');
  const [previewUrl, setPreviewUrl] = useState('');
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    setGenerating(true);
    void generateEmergencyPosterDataUrl(request, format)
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .finally(() => {
        if (!cancelled) setGenerating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request, format]);

  if (!request) return null;

  const remaining = Math.max(0, request.bagsNeeded - request.bagsFulfilled);
  const filename = `Poster-Donor-${request.bloodType.replace('+', 'pos').replace('-', 'neg')}-${format}.png`;

  const buildShareMessage = () =>
    `*[BUTUH DONOR DARAH DARURAT - NADIDONOR]*\nPasien: ${request.patientName} (${request.patientAge} thn)\nGolongan Darah: *${request.bloodType}* (${COMPONENT_NAMES[request.component] || request.component})\nKebutuhan: *${remaining} Kantong*\nRS: ${request.hospital} - ${request.ward} (${request.city})\nKontak Keluarga: ${request.contactName} (${request.contactPhone})\n\nBantu sebarkan info ini. Lihat detail di ${window.location.origin}/bursa`;

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.download = filename;
    link.href = previewUrl;
    link.click();
    onShowToast('Poster Diunduh', `File ${filename} siap dibagikan ke WhatsApp atau Instagram.`);
  };

  const handleNativeShare = async () => {
    const text = buildShareMessage();
    const file = previewUrl ? dataUrlToFile(previewUrl, filename) : null;

    if (
      typeof navigator !== 'undefined' &&
      navigator.share &&
      file &&
      navigator.canShare?.({ files: [file] })
    ) {
      try {
        await navigator.share({
          title: `Butuh Donor Darah ${request.bloodType} — ${request.patientName}`,
          text,
          files: [file],
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back cleanly
      }
    }

    // Fallback: download poster + open WhatsApp share link in same window/anchor safely
    if (previewUrl) {
      const link = document.createElement('a');
      link.download = filename;
      link.href = previewUrl;
      link.click();
    }
    const waAnchor = document.createElement('a');
    waAnchor.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    waAnchor.target = '_blank';
    waAnchor.rel = 'noopener noreferrer';
    waAnchor.click();
    onShowToast(
      'Siap Dibagikan ke WhatsApp',
      'Poster PNG telah diunduh dan pesan WhatsApp siap dikirimkan.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="poster-modal-title"
    >
      <div className="surface-card rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="pill-crit px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase">
              Poster Siap Sebar
            </span>
            <h2 id="poster-modal-title" className="fluid-h2 font-extrabold mt-1">
              Poster Permintaan Darah — {request.patientName}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Pilih format persegi (Grup WA / Feed) atau vertikal 9:16 (Status WA / IG Story).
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

        {/* Format Selector */}
        <div className="surface-inset p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setFormat('square')}
            className="py-2 rounded-xl text-xs font-extrabold transition"
            style={
              format === 'square'
                ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            Persegi 1:1 (Grup WA / Feed)
          </button>
          <button
            type="button"
            onClick={() => setFormat('story')}
            className="py-2 rounded-xl text-xs font-extrabold transition"
            style={
              format === 'story'
                ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-outset)' }
                : { background: 'transparent', color: 'var(--text-secondary)' }
            }
          >
            Vertikal 9:16 (Status WA / Story)
          </button>
        </div>

        {/* Preview Stage */}
        <div className="surface-inset rounded-2xl p-3 sm:p-4 flex items-center justify-center min-h-[280px]">
          {generating || !previewUrl ? (
            <p className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
              Menyusun poster resolusi tinggi...
            </p>
          ) : (
            <img
              src={previewUrl}
              alt={`Poster Permintaan Darah ${request.patientName}`}
              className={`rounded-2xl shadow-xl border border-white/15 object-contain ${
                format === 'story' ? 'max-h-[420px] w-auto' : 'max-h-[380px] w-auto'
              }`}
            />
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!previewUrl || generating}
            className="btn-tactile px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
          >
            Unduh Poster PNG
          </button>
          <button
            type="button"
            onClick={() => void handleNativeShare()}
            disabled={!previewUrl || generating}
            className="btn-cta px-4 py-2.5 rounded-xl text-xs font-extrabold disabled:opacity-60"
          >
            Bagikan ke WhatsApp / Story
          </button>
        </div>
      </div>
    </div>
  );
};
