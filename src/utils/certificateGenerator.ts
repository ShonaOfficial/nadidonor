import type { Donor } from '../types/nadidonor';
import { buildDonorQrPayload, formatDateID, generateQRMatrix, getDonorMilestone } from './medical';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

async function ensureCertificateFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.allSettled([
      document.fonts.load('600 84px "Fraunces"'),
      document.fonts.load('700 84px "Fraunces"'),
      document.fonts.load('italic 600 34px "Fraunces"'),
      document.fonts.load('400 26px "Plus Jakarta Sans"'),
      document.fonts.load('500 26px "Plus Jakarta Sans"'),
      document.fonts.load('600 26px "Plus Jakarta Sans"'),
      document.fonts.load('700 26px "Plus Jakarta Sans"'),
      document.fonts.load('600 22px "JetBrains Mono"'),
    ]);
    await document.fonts.ready;
  } catch {
    // fallback gracefully if FontFaceSet rejects
  }
}

/**
 * Draw tracked (letter-spaced) text centered or left-aligned on Canvas 2D.
 */
function fillTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: 'center' | 'left' | 'right' = 'center'
): void {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + Math.max(0, chars.length - 1) * letterSpacing;

  let cursorX = x;
  if (align === 'center') cursorX = x - totalWidth / 2;
  else if (align === 'right') cursorX = x - totalWidth;

  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursorX, y);
    cursorX += widths[i] + letterSpacing;
  }
  ctx.textAlign = prevAlign;
}

export async function generateCertificateDataUrl(donor: Donor): Promise<string> {
  await ensureCertificateFontsLoaded();

  const W = 1754;
  const H = 1240;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const count = Math.max(1, donor.donationCount || 0);
  const milestone = getDonorMilestone(count);
  const livesSaved = count * 3;
  const issuedDate = formatDateID(new Date().toISOString().split('T')[0]);

  const DISPLAY_SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
  const MODERN_SANS = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  // 1. Archival warm alabaster gallery surface
  const paper = ctx.createLinearGradient(0, 0, W, H);
  paper.addColorStop(0, '#FDFCFA');
  paper.addColorStop(0.55, '#FFFFFF');
  paper.addColorStop(1, '#FBF7F6');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural corner glow (very restrained, editorial)
  const topGlow = ctx.createRadialGradient(W * 0.5, 0, 20, W * 0.5, 0, 720);
  topGlow.addColorStop(0, 'rgba(190, 18, 60, 0.045)');
  topGlow.addColorStop(1, 'rgba(190, 18, 60, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, W, 520);

  // 2. Refined double-hairline architectural frame (modern institutional aesthetic)
  ctx.strokeStyle = '#E5DFD7';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.strokeStyle = 'rgba(190, 18, 60, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(64, 64, W - 128, H - 128);

  // Top & bottom subtle crimson signature bars (minimalist focal accent)
  ctx.fillStyle = '#BE123C';
  ctx.fillRect(W / 2 - 120, 48, 240, 5);
  ctx.fillRect(W / 2 - 72, H - 53, 144, 5);

  // Minimalist geometric corner ticks
  const tick = 26;
  ctx.strokeStyle = '#BE123C';
  ctx.lineWidth = 2.5;
  const corners = [
    [64, 64, 1, 1],
    [W - 64, 64, -1, 1],
    [64, H - 64, 1, -1],
    [W - 64, H - 64, -1, -1],
  ];
  corners.forEach(([cx, cy, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * tick);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * tick, cy);
    ctx.stroke();
  });

  // 3. Top Institutional Header Strip
  ctx.fillStyle = '#78716C';
  ctx.font = `600 17px ${MONO_FONT}`;
  fillTrackedText(ctx, `NO. SERI · ${donor.id}`, 120, 122, 1.8, 'left');

  ctx.fillStyle = '#78716C';
  ctx.font = `600 17px ${MONO_FONT}`;
  fillTrackedText(ctx, `GOL. DARAH · ${donor.bloodType}`, W - 120, 122, 1.8, 'right');

  // Minimalist crimson droplet emblem centered above title
  ctx.save();
  ctx.translate(W / 2, 146);
  ctx.fillStyle = '#BE123C';
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.bezierCurveTo(15, -4, 19, 8, 19, 14);
  ctx.arc(0, 14, 19, 0, Math.PI, false);
  ctx.bezierCurveTo(-19, 8, -15, -4, 0, -24);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Organization kicker
  ctx.fillStyle = '#BE123C';
  ctx.font = `700 20px ${MODERN_SANS}`;
  fillTrackedText(ctx, 'NADIDONOR INDONESIA  ·  JARINGAN DONOR DARAH SUKARELA', W / 2, 208, 4.2, 'center');

  // 4. Main Display Title in Modern Editorial Serif (Fraunces)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1C1917';
  ctx.font = `600 84px ${DISPLAY_SERIF}`;
  ctx.fillText('Sertifikat Apresiasi', W / 2, 304);

  // Clean gold/bronze tier subtitle
  ctx.fillStyle = '#92400E';
  ctx.font = `600 20px ${MODERN_SANS}`;
  fillTrackedText(
    ctx,
    `PENGHARGAAN PENDONOR DARAH  ·  TINGKAT ${milestone.tier.toUpperCase()}`,
    W / 2,
    350,
    3.6,
    'center'
  );

  // Fine hairline editorial rule with center diamond
  ctx.strokeStyle = '#D6CEBE';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 260, 388);
  ctx.lineTo(W / 2 - 16, 388);
  ctx.moveTo(W / 2 + 16, 388);
  ctx.lineTo(W / 2 + 260, 388);
  ctx.stroke();

  ctx.fillStyle = '#BE123C';
  ctx.beginPath();
  ctx.moveTo(W / 2, 381);
  ctx.lineTo(W / 2 + 7, 388);
  ctx.lineTo(W / 2, 395);
  ctx.lineTo(W / 2 - 7, 388);
  ctx.closePath();
  ctx.fill();

  // 5. Recipient Presentation Block
  ctx.fillStyle = '#57534E';
  ctx.font = `500 24px ${MODERN_SANS}`;
  ctx.fillText('Diberikan dengan penuh hormat dan apresiasi kepada', W / 2, 448);

  // Recipient Name in bold contemporary serif (scales gracefully for long names)
  const rawName = (donor.name || 'Pendonor Sukarela').trim();
  const dispName = rawName.length > 34 ? `${rawName.slice(0, 33)}…` : rawName;
  const nameSize = dispName.length > 24 ? 64 : dispName.length > 18 ? 74 : 84;
  ctx.fillStyle = '#BE123C';
  ctx.font = `600 ${nameSize}px ${DISPLAY_SERIF}`;
  ctx.fillText(dispName, W / 2, 542);

  // Subtle signature underline beneath name
  const nameWidth = Math.min(680, Math.max(260, ctx.measureText(dispName).width + 48));
  ctx.strokeStyle = 'rgba(190, 18, 60, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - nameWidth / 2, 566);
  ctx.lineTo(W / 2 + nameWidth / 2, 566);
  ctx.stroke();

  // Unboxed clean metadata line
  ctx.fillStyle = '#57534E';
  ctx.font = `500 20px ${MONO_FONT}`;
  ctx.fillText(`${donor.id}   ·   Golongan Darah ${donor.bloodType}   ·   ${donor.city}`, W / 2, 608);

  // 6. Citation Prose (clean, airy reading measure)
  ctx.fillStyle = '#292524';
  ctx.font = `400 25px ${MODERN_SANS}`;
  ctx.fillText(
    `Atas dedikasi kemanusiaan dan kontribusi nyata sebagai ${milestone.title},`,
    W / 2,
    676
  );
  ctx.fillText(
    `dengan total ${count} kali donor darah sukarela yang diperkirakan telah membantu menyelamatkan hingga ${livesSaved} nyawa.`,
    W / 2,
    716
  );

  // 7. Modern Editorial 3-Column Metrics Strip (clean hairline rules, zero clunky grey boxes)
  const stripY = 774;
  const stripH = 128;
  const stripW = 1180;
  const stripX = (W - stripW) / 2;

  ctx.strokeStyle = '#E7E2DA';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(stripX, stripY);
  ctx.lineTo(stripX + stripW, stripY);
  ctx.moveTo(stripX, stripY + stripH);
  ctx.lineTo(stripX + stripW, stripY + stripH);
  ctx.stroke();

  const metrics = [
    { label: 'TOTAL KONTRIBUSI', value: `${count} Kantong Darah`, color: '#BE123C' },
    { label: 'ESTIMASI DAMPAK', value: `${livesSaved} Nyawa Terbantu`, color: '#0F766E' },
    { label: 'PREDIKAT RELAWAN', value: milestone.title, color: '#92400E' },
  ];

  const colW = stripW / 3;
  metrics.forEach((m, i) => {
    const cx = stripX + colW * i + colW / 2;
    if (i > 0) {
      ctx.strokeStyle = '#E7E2DA';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(stripX + colW * i, stripY + 24);
      ctx.lineTo(stripX + colW * i, stripY + stripH - 24);
      ctx.stroke();
    }

    ctx.fillStyle = '#78716C';
    ctx.font = `700 15px ${MODERN_SANS}`;
    fillTrackedText(ctx, m.label, cx, stripY + 42, 2.4, 'center');

    ctx.textAlign = 'center';
    ctx.fillStyle = m.color;
    ctx.font = `600 32px ${DISPLAY_SERIF}`;
    ctx.fillText(m.value, cx, stripY + 94);
  });

  // 8. Institutional Footer: Issue Date | Signature Lockup | QR Verification
  const footY = 992;

  // Left: Date & Verification URL
  ctx.fillStyle = '#78716C';
  ctx.font = `700 15px ${MODERN_SANS}`;
  fillTrackedText(ctx, 'TANGGAL PENERBITAN', 136, footY, 2.2, 'left');

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1C1917';
  ctx.font = `600 28px ${DISPLAY_SERIF}`;
  ctx.fillText(issuedDate, 136, footY + 42);

  ctx.fillStyle = '#78716C';
  ctx.font = `500 16px ${MONO_FONT}`;
  ctx.fillText('https://nadidonor.my.id', 136, footY + 78);

  // Center: Refined Italic Editorial Signature
  ctx.textAlign = 'center';
  ctx.fillStyle = '#BE123C';
  ctx.font = `italic 600 38px ${DISPLAY_SERIF}`;
  ctx.fillText('NadiDonor Indonesia', W / 2, footY + 34);

  ctx.strokeStyle = '#D6CEBE';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 190, footY + 56);
  ctx.lineTo(W / 2 + 190, footY + 56);
  ctx.stroke();

  ctx.fillStyle = '#57534E';
  ctx.font = `600 16px ${MODERN_SANS}`;
  fillTrackedText(ctx, 'KOORDINATOR JARINGAN PENDONOR DIGITAL', W / 2, footY + 86, 1.8, 'center');

  // Right: Crisp Hairline QR Verification Box
  const qrSize = 142;
  const qrX = W - 136 - qrSize;
  const qrY = footY - 38;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#D6CEBE';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrSize, qrSize, 12);
  ctx.fill();
  ctx.stroke();

  const qrPayload = buildDonorQrPayload(donor);
  let drewQr = false;
  try {
    const params = new URLSearchParams({ data: qrPayload, size: '240', margin: '4' });
    const img = await loadImage(`/api/qr?${params.toString()}`);
    ctx.drawImage(img, qrX + 8, qrY + 8, qrSize - 16, qrSize - 16);
    drewQr = true;
  } catch {
    drewQr = false;
  }

  if (!drewQr) {
    const matrix = generateQRMatrix(qrPayload);
    const cell = (qrSize - 16) / matrix.length;
    ctx.fillStyle = '#1C1917';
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

  ctx.fillStyle = '#78716C';
  ctx.font = `600 13px ${MONO_FONT}`;
  fillTrackedText(ctx, 'QR VERIFIKASI', qrX + qrSize / 2, qrY + qrSize + 24, 1.6, 'center');
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}
