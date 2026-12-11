import React, { useEffect, useMemo, useState } from 'react';
import { generateQRMatrix } from '../utils/medical';

interface QrCodeImageProps {
  data: string;
  size?: number;
  alt?: string;
  className?: string;
}

export const QrCodeImage: React.FC<QrCodeImageProps> = ({
  data,
  size = 300,
  alt = 'Kode QR Pendonor NadiDonor',
  className = 'w-full h-full block',
}) => {
  const [useFallbackSvg, setUseFallbackSvg] = useState(false);

  const src = useMemo(() => {
    const params = new URLSearchParams({
      data,
      size: String(size),
      margin: '4',
    });
    return `/api/qr?${params.toString()}`;
  }, [data, size]);

  useEffect(() => {
    setUseFallbackSvg(false);
  }, [src]);

  const fallbackMatrix = useMemo(() => generateQRMatrix(data), [data]);

  if (useFallbackSvg) {
    return (
      <svg
        viewBox={`0 0 ${fallbackMatrix.length} ${fallbackMatrix.length}`}
        className={className}
        shapeRendering="crispEdges"
        role="img"
        aria-label={alt}
      >
        <rect width={fallbackMatrix.length} height={fallbackMatrix.length} fill="#ffffff" />
        {fallbackMatrix.map((row, r) =>
          row.map((cell, c) =>
            cell === 1 ? (
              <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" />
            ) : null
          )
        )}
      </svg>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={`${className} object-contain`}
      onError={() => setUseFallbackSvg(true)}
    />
  );
};
