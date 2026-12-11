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

export async function generateCertificateDataUrl(donor: Donor): Promise<string> {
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

  // Ivory parchment paper base
  const paper = ctx.createLinearGradient(0, 0, W, H);
  paper.addColorStop(0, '#fffdf9');
  paper.addColorStop(0.5, '#ffffff');
  paper.addColorStop(1, '#fff5f7');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  // Outer crimson frame
  ctx.strokeStyle = '#be123c';
  ctx.lineWidth = 14;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Inner gold hairline border
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 3;
  ctx.strokeRect(66, 66, W - 132, H - 132);

  // Corner decorative accents
  const cornerLen = 48;
  ctx.strokeStyle = '#be123c';
  ctx.lineWidth = 6;
  const corners = [
    [82, 82, 1, 1],
    [W - 82, 82, -1, 1],
    [82, H - 82, 1, -1],
    [W - 82, H - 82, -1, -1],
  ];
  corners.forEach(([cx, cy, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * cornerLen);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * cornerLen, cy);
    ctx.stroke();
  });

  // Top Header Ribbon
  ctx.fillStyle = '#e11d48';
  ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NADIDONOR INDONESIA · JARINGAN DONOR DARAH SUKARELA', W / 2, 160);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 72px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SERTIFIKAT APRESIASI', W / 2, 250);

  ctx.fillStyle = '#b45309';
  ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`PENGHARGAAN PENDONOR DARAH · ${milestone.tier.toUpperCase()}`, W / 2, 304);

  // Decorative divider
  ctx.strokeStyle = 'rgba(190, 18, 60, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 280, 344);
  ctx.lineTo(W / 2 + 280, 344);
  ctx.stroke();

  // Recipient block
  ctx.fillStyle = '#475569';
  ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Diberikan dengan penuh rasa hormat dan terima kasih kepada:', W / 2, 412);

  ctx.fillStyle = '#be123c';
  ctx.font = '800 68px "Plus Jakarta Sans", system-ui, sans-serif';
  const nameText = donor.name.length > 32 ? `${donor.name.slice(0, 31)}…` : donor.name;
  ctx.fillText(nameText, W / 2, 512);

  ctx.fillStyle = '#334155';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `ID Pendonor: ${donor.id}  ·  Golongan Darah: ${donor.bloodType}  ·  Domisili: ${donor.city}`,
    W / 2,
    566
  );

  // Citation copy
  ctx.fillStyle = '#334155';
  ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `Atas dedikasi kemanusiaan dan kontribusi nyata sebagai ${milestone.title}`,
    W / 2,
    648
  );
  ctx.fillText(
    `dengan total ${count} kali donor darah sukarela yang diperkirakan telah membantu menyelamatkan hingga ${livesSaved} nyawa.`,
    W / 2,
    690
  );

  // 3 Stat Highlight Boxes
  const boxW = 340;
  const boxH = 128;
  const boxGap = 36;
  const startX = (W - (boxW * 3 + boxGap * 2)) / 2;
  const boxY = 754;
  const boxes = [
    { label: 'TOTAL KONTRIBUSI', value: `${count} Kantong Darah`, color: '#be123c' },
    { label: 'ESTIMASI DAMPAK', value: `${livesSaved} Nyawa Terbantu`, color: '#047857' },
    { label: 'PREDIKAT RELAWAN', value: milestone.title, color: '#b45309' },
  ];

  boxes.forEach((b, i) => {
    const bx = startX + i * (boxW + boxGap);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, boxY, boxW, boxH, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(b.label, bx + boxW / 2, boxY + 42);

    ctx.fillStyle = b.color;
    ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(b.value, bx + boxW / 2, boxY + 92);
  });

  // Footer: Issue Date, Signature, and QR Verification
  const footY = 980;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('TANGGAL PENERBITAN', 140, footY);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(issuedDate, 140, footY + 38);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Verifikasi resmi: https://nadidonor.my.id', 140, footY + 76);

  // Center Seal
  ctx.textAlign = 'center';
  ctx.strokeStyle = '#be123c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 180, footY + 56);
  ctx.lineTo(W / 2 + 180, footY + 56);
  ctx.stroke();
  ctx.fillStyle = '#be123c';
  ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('NadiDonor Indonesia', W / 2, footY + 38);
  ctx.fillStyle = '#475569';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Koordinator Jaringan Pendonor Digital', W / 2, footY + 90);

  // Right QR Verification Box
  const qrSize = 148;
  const qrX = W - 140 - qrSize;
  const qrY = footY - 36;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrSize, qrSize, 16);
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

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('QR VERIFIKASI', qrX + qrSize / 2, qrY + qrSize + 22);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}
