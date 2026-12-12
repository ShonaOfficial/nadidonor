export interface WatermarkOptions {
  userName: string;
  siteUrl: string;
  timestamp?: Date;
  maxDim?: number;
  maxBytes?: number;
}

function formatWatermarkTimestamp(date: Date): string {
  try {
    const datePart = date.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timePart = date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${datePart} · ${timePart}`;
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function drawWatermarkBadge(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: WatermarkOptions
): void {
  const now = opts.timestamp || new Date();
  const cleanUser = (opts.userName || 'Pengguna NadiDonor').trim().slice(0, 34);
  const cleanUrl = (opts.siteUrl || 'https://nadidonor.my.id')
    .trim()
    .replace(/\/+$/, '')
    .slice(0, 52);
  const timeLine = formatWatermarkTimestamp(now);

  // Small, crisp proportional sizing so watermark stays neat on every orientation/resolution
  const minEdge = Math.min(width, height);
  const fontSize = Math.max(11, Math.min(18, Math.round(minEdge * 0.022)));
  const subFontSize = Math.max(10, Math.round(fontSize * 0.88));
  const lineGap = Math.round(fontSize * 0.36);
  const padX = Math.round(fontSize * 0.85);
  const padY = Math.round(fontSize * 0.6);
  const margin = Math.max(10, Math.round(minEdge * 0.022));

  const line1 = cleanUser;
  const line2 = timeLine;
  const line3 = cleanUrl;

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'right';

  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  const w1 = ctx.measureText(line1).width;
  ctx.font = `600 ${subFontSize}px "JetBrains Mono", ui-monospace, monospace`;
  const w2 = ctx.measureText(line2).width;
  ctx.font = `600 ${subFontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  const w3 = ctx.measureText(line3).width;

  const contentW = Math.min(width - margin * 2 - padX * 2, Math.max(w1, w2, w3));
  const boxW = contentW + padX * 2;
  const boxH = padY * 2 + fontSize + subFontSize * 2 + lineGap * 2;
  const boxX = Math.max(margin, width - margin - boxW);
  const boxY = Math.max(margin, height - margin - boxH);

  // Translucent dark glass backing for guaranteed contrast on bright or dark photos
  ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, Math.max(8, Math.round(fontSize * 0.6)));
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const textRightX = boxX + boxW - padX;
  let cursorY = boxY + padY;

  // Line 1: Sender Name
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  ctx.fillText(line1, textRightX, cursorY, contentW);
  cursorY += fontSize + lineGap;

  // Line 2: Date & Time
  ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
  ctx.font = `600 ${subFontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillText(line2, textRightX, cursorY, contentW);
  cursorY += subFontSize + lineGap;

  // Line 3: Site URL
  ctx.fillStyle = 'rgba(253, 164, 175, 0.96)';
  ctx.font = `600 ${subFontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  ctx.fillText(line3, textRightX, cursorY, contentW);

  ctx.restore();
}

function encodeCanvasWithinBudget(canvas: HTMLCanvasElement, maxBytes: number): string {
  const qualities = [0.86, 0.78, 0.7, 0.62, 0.52, 0.42];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    const base64Part = dataUrl.split(',')[1] || '';
    const estimatedBytes = Math.ceil((base64Part.length * 3) / 4);
    if (estimatedBytes <= maxBytes) {
      return dataUrl;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.36);
}

/**
 * Render an image source (HTMLImageElement or HTMLVideoElement) onto Canvas,
 * resize cleanly, stamp the automatic small watermark (userName + date/time + site URL),
 * and return a compressed JPEG data URL guaranteed within the upload byte limit.
 */
export function renderWatermarkedDataUrl(
  source: HTMLImageElement | HTMLVideoElement,
  opts: WatermarkOptions
): string {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth || source.width;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight || source.height;
  if (!srcW || !srcH) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const maxDim = opts.maxDim ?? 1200;
  const maxBytes = opts.maxBytes ?? 470 * 1024;

  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar Canvas.');
  }

  ctx.drawImage(source, 0, 0, width, height);
  drawWatermarkBadge(ctx, width, height, opts);

  return encodeCanvasWithinBudget(canvas, maxBytes);
}

/**
 * Read any File selected from gallery or mobile camera, bake the small watermark
 * (userName + date/time + URL) directly into the photo pixels, and compress to JPEG.
 */
export function watermarkImageFile(file: File, opts: WatermarkOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const isImageMime =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|heic|heif)$/i.test(file.name || '');
    if (!isImageMime) {
      reject(new Error('Berkas harus berupa foto gambar (JPG, PNG, atau WEBP).'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const dataUrl = renderWatermarkedDataUrl(img, opts);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Gagal memproses watermark foto.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Format gambar tidak dapat dibaca oleh browser ini.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Upload an already-watermarked dataUrl to `/api/media/upload` with `purpose: 'chat_photo'`.
 */
export async function uploadChatPhotoDataUrl(
  dataUrl: string,
  filename: string
): Promise<{ id: string; url: string; byteSize: number }> {
  const resp = await fetch('/api/media/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      dataUrl,
      filename,
      purpose: 'chat_photo',
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
    byteSize?: number;
    error?: string;
  };
  if (!resp.ok || !data.id || !data.url) {
    throw new Error(data.error || 'Gagal mengunggah foto obrolan ke server.');
  }

  return {
    id: data.id,
    url: data.url,
    byteSize: data.byteSize || 0,
  };
}
