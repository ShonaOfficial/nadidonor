import { TRANSFUSION_RULES } from '../constants/nadidonor';
import type { BloodType, CardSkin, Donor, ThemeMode } from '../types/nadidonor';

export function calculateAge(dobStr: string): number | null {
  if (!dobStr) return null;
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age;
}

export function formatDateID(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export interface EligibilityStatus {
  eligible: boolean;
  label: string;
  nextStr: string;
  daysLeft: number;
}

export function calculateEligibility(lastDonorDate?: string): EligibilityStatus {
  if (!lastDonorDate) {
    return { eligible: true, label: 'Siap Donor', nextStr: 'Sekarang (Siap Donor)', daysLeft: 0 };
  }
  const last = new Date(lastDonorDate);
  if (Number.isNaN(last.getTime())) {
    return { eligible: true, label: 'Siap Donor', nextStr: 'Sekarang', daysLeft: 0 };
  }
  const next = new Date(last);
  next.setDate(next.getDate() + 60);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  next.setHours(0, 0, 0, 0);
  const daysLeft = Math.ceil((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (daysLeft <= 0) {
    return { eligible: true, label: 'Siap Donor', nextStr: 'Sekarang (Siap Donor)', daysLeft: 0 };
  }
  return {
    eligible: false,
    label: `Jeda ${daysLeft} Hari`,
    nextStr: `${formatDateID(next.toISOString().split('T')[0])} (${daysLeft} hari lagi)`,
    daysLeft,
  };
}

export function generateQRMatrix(seed: string): number[][] {
  const modules = 21;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const grid: number[][] = Array.from({ length: modules }, () => Array(modules).fill(0));
  const placeFinder = (sr: number, sc: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[sr + r][sc + c] = isBorder || isCore ? 1 : 0;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, modules - 7);
  placeFinder(modules - 7, 0);

  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= modules - 8) || (r >= modules - 8 && c < 8)) continue;
      const bit = ((hash >>> ((r * 7 + c * 13) % 24)) ^ (r * 31 + c * 17)) & 1;
      grid[r][c] = bit;
    }
  }
  return grid;
}

export function resolveCardSkinPalette(cardSkin: CardSkin, appTheme: ThemeMode) {
  const active =
    cardSkin === 'sync'
      ? appTheme === 'neon'
        ? 'obsidian'
        : appTheme === 'neumorph'
          ? 'platinum'
          : 'crimson'
      : cardSkin;

  if (active === 'obsidian') {
    return {
      bg: 'linear-gradient(135deg, #070913 0%, #131b36 55%, #2d0b1e 100%)',
      c1: '#070913',
      c2: '#2d0b1e',
      label: 'Obsidian Neon',
    };
  }
  if (active === 'platinum') {
    return {
      bg: 'linear-gradient(135deg, #1e293b 0%, #334155 55%, #0f172a 100%)',
      c1: '#1e293b',
      c2: '#0f172a',
      label: 'Platinum Soft',
    };
  }
  return {
    bg: 'linear-gradient(135deg, #e11d48 0%, #be123c 55%, #881337 100%)',
    c1: '#e11d48',
    c2: '#881337',
    label: 'Crimson Royal',
  };
}

export function buildDonorQrPayload(donor: Donor): string {
  return `NADIDONOR|${donor.id}|${donor.bloodType}|${donor.city}`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

export async function exportDigitalCardPNG(
  donor: Donor,
  cardSkin: CardSkin,
  appTheme: ThemeMode
): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = 1012;
  canvas.height = 638;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const pal = resolveCardSkinPalette(cardSkin, appTheme);

  ctx.clearRect(0, 0, W, H);
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 36);
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, pal.c1);
  grad.addColorStop(1, pal.c2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Medical cross watermark
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(W - 220, H - 320, 80, 260);
  ctx.fillRect(W - 310, H - 230, 260, 80);

  // Header
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('NadiDonor', 56, 86);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('KARTU IDENTITAS PENDONOR DARAH DIGITAL', 56, 118);

  // Blood Box
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(W - 200, 48, 144, 118, 22);
  ctx.fill();

  ctx.fillStyle = '#64748b';
  ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GOL. DARAH', W - 128, 80);

  ctx.fillStyle = '#e11d48';
  ctx.font = '800 56px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(donor.bloodType, W - 128, 144);
  ctx.textAlign = 'left';

  // ID & Name
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('ID REGISTRASI PENDONOR', 56, 224);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(donor.id, 56, 262);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('NAMA LENGKAP PENDONOR', 56, 328);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px "Plus Jakarta Sans", sans-serif';
  const dispName = donor.name.length > 26 ? `${donor.name.slice(0, 25)}...` : donor.name;
  ctx.fillText(dispName, 56, 380);

  // QR Box: try GarisKode PNG via /api/qr proxy, fall back cleanly to deterministic matrix
  const qrPayload = buildDonorQrPayload(donor);
  const qrBoxSize = 188;
  const qrX = W - 244;
  const qrY = 234;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrBoxSize, qrBoxSize, 20);
  ctx.fill();

  const pad = 12;
  let drawnRemoteQr = false;
  try {
    const params = new URLSearchParams({ data: qrPayload, size: '300', margin: '4' });
    const qrImg = await loadImageElement(`/api/qr?${params.toString()}`);
    ctx.drawImage(qrImg, qrX + pad, qrY + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
    drawnRemoteQr = true;
  } catch {
    drawnRemoteQr = false;
  }

  if (!drawnRemoteQr) {
    const matrix = generateQRMatrix(qrPayload);
    const cell = (qrBoxSize - pad * 2) / matrix.length;
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix.length; c++) {
        if (matrix[r][c] === 1) {
          ctx.fillRect(
            Math.floor(qrX + pad + c * cell),
            Math.floor(qrY + pad + r * cell),
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }
  }

  // Divider & Footer
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 474);
  ctx.lineTo(W - 56, 474);
  ctx.stroke();

  const elig = calculateEligibility(donor.lastDonorDate);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('TANGGAL TERBIT', 56, 516);
  ctx.fillText('KOTA DOMISILI', 340, 516);
  ctx.fillText('STATUS KELAYAKAN', 660, 516);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(formatDateID(donor.registeredAt), 56, 554);
  ctx.fillText(donor.city, 340, 554);
  ctx.fillText(elig.label, 660, 554);

  const link = document.createElement('a');
  link.download = `Kartu-NadiDonor-${donor.id}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export interface DonorMilestone {
  title: string;
  tier: string;
  nextTarget: number;
  progressPct: number;
}

export function getDonorMilestone(donationCount: number): DonorMilestone {
  if (donationCount >= 25) {
    return { title: 'Satria Darah Nusantara', tier: 'Platinum (25+)', nextTarget: 50, progressPct: 100 };
  }
  if (donationCount >= 10) {
    return {
      title: 'Pendonor Emas',
      tier: 'Emas (10+)',
      nextTarget: 25,
      progressPct: Math.min(100, Math.round((donationCount / 25) * 100)),
    };
  }
  if (donationCount >= 5) {
    return {
      title: 'Penjaga Kehidupan',
      tier: 'Perak (5+)',
      nextTarget: 10,
      progressPct: Math.min(100, Math.round((donationCount / 10) * 100)),
    };
  }
  if (donationCount >= 3) {
    return {
      title: 'Pahlawan Nadi',
      tier: 'Perunggu (3+)',
      nextTarget: 5,
      progressPct: Math.min(100, Math.round((donationCount / 5) * 100)),
    };
  }
  return {
    title: donationCount >= 1 ? 'Pendonor Aktif' : 'Calon Pendonor Baru',
    tier: 'Pemula',
    nextTarget: 3,
    progressPct: Math.min(100, Math.round((donationCount / 3) * 100)),
  };
}

export function findCompatibleDonors(targetBlood: BloodType, donors: Donor[]) {
  const compatibleTypes = TRANSFUSION_RULES[targetBlood]?.rbcFrom || [targetBlood];
  return donors
    .filter((d) => compatibleTypes.includes(d.bloodType))
    .map((d) => ({
      donor: d,
      eligibility: calculateEligibility(d.lastDonorDate),
      isExactMatch: d.bloodType === targetBlood,
    }))
    .sort((a, b) => {
      if (a.eligibility.eligible !== b.eligibility.eligible) return a.eligibility.eligible ? -1 : 1;
      if (a.isExactMatch !== b.isExactMatch) return a.isExactMatch ? -1 : 1;
      return b.donor.donationCount - a.donor.donationCount;
    });
}
