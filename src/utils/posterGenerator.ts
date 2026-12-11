import { COMPONENT_NAMES } from '../constants/nadidonor';
import type { BloodRequest } from '../types/nadidonor';
import { generateQRMatrix } from './medical';

export type PosterFormat = 'square' | 'story';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) break;
    }
  }
  lines.push(current);

  if (lines.length === maxLines && words.join(' ') !== lines.join(' ')) {
    const last = lines[maxLines - 1];
    if (last.length > 3) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 1))}…`;
    }
  }
  return lines;
}

export async function generateEmergencyPosterDataUrl(
  req: BloodRequest,
  format: PosterFormat
): Promise<string> {
  const isStory = format === 'story';
  const W = 1080;
  const H = isStory ? 1920 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const remaining = Math.max(0, req.bagsNeeded - req.bagsFulfilled);
  const urgencyMap = {
    cito: { label: 'DARURAT CITO · < 3 JAM', bg: '#e11d48', accent: '#fb7185' },
    mendesak: { label: 'MENDESAK · < 12 JAM', bg: '#d97706', accent: '#fbbf24' },
    terjadwal: { label: 'BUTUH DONOR TERJADWAL', bg: '#059669', accent: '#34d399' },
  };
  const urg = urgencyMap[req.urgency] || urgencyMap.cito;

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(0.5, '#1e1b2e');
  bgGrad.addColorStop(1, '#3b0a1e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient accents
  const rad1 = ctx.createRadialGradient(W * 0.85, H * 0.14, 20, W * 0.85, H * 0.14, 420);
  rad1.addColorStop(0, 'rgba(225, 29, 72, 0.34)');
  rad1.addColorStop(1, 'rgba(225, 29, 72, 0)');
  ctx.fillStyle = rad1;
  ctx.fillRect(0, 0, W, H);

  const rad2 = ctx.createRadialGradient(W * 0.12, H * 0.88, 20, W * 0.12, H * 0.88, 380);
  rad2.addColorStop(0, 'rgba(14, 165, 233, 0.18)');
  rad2.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = rad2;
  ctx.fillRect(0, 0, W, H);

  const pad = 68;
  const topY = isStory ? 110 : 62;

  // Brand header
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('NadiDonor', pad, topY + 28);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('JARINGAN DONOR DARAH DARURAT', pad, topY + 56);

  // Urgency badge on top right
  ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const badgeText = urg.label;
  const badgeW = Math.min(430, ctx.measureText(badgeText).width + 48);
  const badgeX = W - pad - badgeW;
  ctx.fillStyle = urg.bg;
  ctx.beginPath();
  ctx.roundRect(badgeX, topY, badgeW, 54, 16);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, badgeX + badgeW / 2, topY + 34);
  ctx.textAlign = 'left';

  // Main Headline
  const heroY = isStory ? 260 : 162;
  ctx.fillStyle = '#fda4af';
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('MOHON BANTUAN DONOR DARAH', pad, heroY);

  ctx.fillStyle = '#ffffff';
  ctx.font = isStory
    ? '800 66px "Plus Jakarta Sans", system-ui, sans-serif'
    : '800 50px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapText(ctx, `Untuk ${req.patientName}`, W - pad * 2, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, pad, heroY + (isStory ? 76 : 58) + idx * (isStory ? 74 : 58));
  });

  // Blood type + Bags Hero Card
  const cardY = isStory ? 470 : 316;
  const cardH = isStory ? 310 : 210;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pad, cardY, W - pad * 2, cardH, 32);
  ctx.fill();
  ctx.stroke();

  // Blood type pill box inside hero card
  const bloodBoxW = isStory ? 260 : 210;
  const bloodBoxH = cardH - 44;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(pad + 22, cardY + 22, bloodBoxW, bloodBoxH, 24);
  ctx.fill();

  ctx.fillStyle = '#64748b';
  ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GOL. DARAH', pad + 22 + bloodBoxW / 2, cardY + (isStory ? 84 : 66));

  ctx.fillStyle = '#e11d48';
  ctx.font = isStory
    ? '800 112px "Plus Jakarta Sans", system-ui, sans-serif'
    : '800 84px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(req.bloodType, pad + 22 + bloodBoxW / 2, cardY + (isStory ? 210 : 152));
  ctx.textAlign = 'left';

  // Right side of hero card: component & remaining bags
  const rightX = pad + 22 + bloodBoxW + 36;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('KEBUTUHAN SAAT INI', rightX, cardY + (isStory ? 78 : 58));

  ctx.fillStyle = '#ffffff';
  ctx.font = isStory
    ? '800 58px "Plus Jakarta Sans", system-ui, sans-serif'
    : '800 44px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    remaining > 0 ? `${remaining} Kantong Lagi` : 'Kebutuhan Terpenuhi',
    rightX,
    cardY + (isStory ? 148 : 112)
  );

  ctx.fillStyle = '#fda4af';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const compName = COMPONENT_NAMES[req.component] || req.component;
  const compLines = wrapText(ctx, `Komponen: ${compName}`, W - rightX - pad - 20, 2);
  compLines.forEach((line, i) => {
    ctx.fillText(line, rightX, cardY + (isStory ? 204 : 154) + i * 32);
  });

  if (isStory) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `Progres: ${req.bagsFulfilled} dari ${req.bagsNeeded} kantong terpenuhi`,
      rightX,
      cardY + 278
    );
  }

  // Details Card
  const detailsY = cardY + cardH + (isStory ? 44 : 28);
  const detailsH = isStory ? 590 : 320;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pad, detailsY, W - pad * 2, detailsH, 28);
  ctx.fill();
  ctx.stroke();

  const detailRows: { label: string; value: string }[] = [
    { label: 'RUMAH SAKIT & KOTA', value: `${req.hospital} (${req.city})` },
    { label: 'RUANG / NO. RM', value: `${req.ward || '-'} · RM: ${req.mrn || '-'}` },
    { label: 'DIAGNOSIS', value: req.diagnosis || 'Kebutuhan transfusi medis' },
    { label: 'NARAHUBUNG KELUARGA', value: `${req.contactName} — ${req.contactPhone}` },
  ];

  let rowY = detailsY + (isStory ? 66 : 48);
  const rowGap = isStory ? 132 : 74;
  detailRows.forEach((row) => {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(row.label, pad + 34, rowY);

    ctx.fillStyle = '#ffffff';
    ctx.font = isStory
      ? '800 32px "Plus Jakarta Sans", system-ui, sans-serif'
      : '800 25px "Plus Jakarta Sans", system-ui, sans-serif';
    const lines = wrapText(ctx, row.value, W - pad * 2 - 68, 2);
    lines.forEach((l, i) => {
      ctx.fillText(l, pad + 34, rowY + (isStory ? 40 : 30) + i * (isStory ? 38 : 28));
    });
    rowY += rowGap;
  });

  // Footer Bar with QR & CTA
  const footerY = detailsY + detailsH + (isStory ? 56 : 26);
  const footerH = isStory ? 270 : 152;
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.roundRect(pad, footerY, W - pad * 2, footerH, 28);
  ctx.fill();

  const qrSize = isStory ? 210 : 118;
  const qrX = W - pad - qrSize - 24;
  const qrY = footerY + (footerH - qrSize) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrSize, qrSize, 18);
  ctx.fill();

  const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://nadidonor.my.id'}/bursa`;
  let drewQr = false;
  try {
    const params = new URLSearchParams({ data: shareUrl, size: '280', margin: '4' });
    const img = await loadImage(`/api/qr?${params.toString()}`);
    ctx.drawImage(img, qrX + 8, qrY + 8, qrSize - 16, qrSize - 16);
    drewQr = true;
  } catch {
    drewQr = false;
  }

  if (!drewQr) {
    const matrix = generateQRMatrix(shareUrl);
    const cell = (qrSize - 16) / matrix.length;
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix.length; c++) {
        if (matrix[r][c] === 1) {
          ctx.fillRect(
            Math.floor(qrX + 8 + c * cell),
            Math.floor(qrY + 8 + r * cell),
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }
  }

  const ctaMaxW = qrX - pad - 44;
  ctx.fillStyle = '#ffffff';
  ctx.font = isStory
    ? '800 38px "Plus Jakarta Sans", system-ui, sans-serif'
    : '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
  const ctaLines = wrapText(ctx, 'Setetes Darah Anda Menyelamatkan Nyawa', ctaMaxW, 2);
  ctaLines.forEach((l, i) => {
    ctx.fillText(l, pad + 32, footerY + (isStory ? 84 : 56) + i * (isStory ? 46 : 34));
  });

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = isStory
    ? '700 22px "Plus Jakarta Sans", system-ui, sans-serif'
    : '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `Scan QR atau buka nadidonor.my.id · WA: ${req.contactPhone}`,
    pad + 32,
    footerY + (isStory ? 210 : 124)
  );

  return canvas.toDataURL('image/png');
}

export function dataUrlToFile(dataUrl: string, filename: string): File | null {
  try {
    const [meta, base64] = dataUrl.split(',');
    const mimeMatch = /data:([^;]+);base64/.exec(meta || '');
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64 || '');
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      arr[i] = binary.charCodeAt(i);
    }
    return new File([arr], filename, { type: mime });
  } catch {
    return null;
  }
}
