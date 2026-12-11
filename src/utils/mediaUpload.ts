export function compressImageFileToDataUrl(
  file: File,
  maxDim = 320,
  quality = 0.85
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      reject(new Error('Format gambar harus PNG, JPEG, atau WEBP.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Berkas gambar tidak valid.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak didukung browser ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaToServer(params: {
  file: File;
  purpose: 'avatar' | 'request_doc' | 'general';
  maxDim?: number;
}): Promise<{ id: string; url: string; byteSize: number; storage: string }> {
  const dataUrl = await compressImageFileToDataUrl(params.file, params.maxDim ?? 320, 0.85);
  const resp = await fetch('/api/media/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      dataUrl,
      filename: params.file.name,
      purpose: params.purpose,
    }),
  });

  const data = (await resp.json()) as {
    id?: string;
    url?: string;
    byteSize?: number;
    storage?: string;
    error?: string;
  };
  if (!resp.ok || !data.url || !data.id) {
    throw new Error(data.error || 'Gagal mengunggah gambar ke server.');
  }

  return {
    id: data.id,
    url: data.url,
    byteSize: data.byteSize || 0,
    storage: data.storage || 'local-fallback',
  };
}
