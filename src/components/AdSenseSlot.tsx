import React, { useEffect, useMemo, useRef } from 'react';
import type { AdsensePlacementKey, SiteSettings } from '../types/nadidonor';
import {
  ADSENSE_PLACEMENT_LIST,
  parseAdsenseSlotSnippet,
  resolveAdsensePlacements,
  resolveAdsenseSlots,
} from '../utils/adsense';

interface AdSenseSlotProps {
  placement: AdsensePlacementKey;
  settings: SiteSettings;
  className?: string;
  isAdmin?: boolean;
  onManageAds?: () => void;
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

export const AdSenseSlot: React.FC<AdSenseSlotProps> = ({
  placement,
  settings,
  className = '',
  isAdmin = false,
  onManageAds,
}) => {
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedKeyRef = useRef<string>('');

  const meta = useMemo(
    () => ADSENSE_PLACEMENT_LIST.find((item) => item.key === placement) || ADSENSE_PLACEMENT_LIST[0],
    [placement]
  );

  const placements = useMemo(
    () => resolveAdsensePlacements(settings.adsensePlacements),
    [settings.adsensePlacements]
  );

  const slots = useMemo(
    () => resolveAdsenseSlots(settings.adsenseSlots),
    [settings.adsenseSlots]
  );

  const isEnabledForPlacement = Boolean(placements[placement]);
  const rawSnippet = slots[placement] || '';

  const parsed = useMemo(
    () => parseAdsenseSlotSnippet(rawSnippet, settings.adsensePublisherId, meta.defaultFormat),
    [rawSnippet, settings.adsensePublisherId, meta.defaultFormat]
  );

  const demoModeEnabled = settings.adsenseDemoMode !== false;
  const shouldRenderLive = Boolean(
    isEnabledForPlacement &&
      settings.adsenseEnabled &&
      parsed.isLiveReady
  );
  const useGoogleAdTestMode = Boolean(shouldRenderLive && demoModeEnabled);
  const shouldRenderDemo = Boolean(
    isEnabledForPlacement &&
      !shouldRenderLive &&
      demoModeEnabled
  );

  const liveUnitKey = `${parsed.client}:${parsed.slot}:${parsed.format}:${parsed.fullWidthResponsive}:${useGoogleAdTestMode ? 'test' : 'live'}`;

  useEffect(() => {
    if (!shouldRenderLive || !insRef.current) return;
    if (pushedKeyRef.current === liveUnitKey) return;
    pushedKeyRef.current = liveUnitKey;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
    } catch {
      // Ignore AdSense init errors when script is still loading or blocked by browser
    }
  }, [shouldRenderLive, liveUnitKey]);

  if (!isEnabledForPlacement || (!shouldRenderLive && !shouldRenderDemo)) {
    return null;
  }

  if (shouldRenderLive) {
    return (
      <div
        className={`w-full overflow-hidden print:hidden ${className}`}
        aria-label={`Ruang Iklan ${meta.label}`}
      >
        <div className="surface-card rounded-2xl p-2 sm:p-2.5">
          <div className="flex items-center justify-between px-1 mb-1">
            <span
              className="text-[10px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {useGoogleAdTestMode ? 'Iklan (Mode Uji AdSense)' : 'Iklan'}
            </span>
            {isAdmin && onManageAds && (
              <button
                type="button"
                onClick={onManageAds}
                className="text-[10px] font-bold underline hover:opacity-80"
                style={{ color: 'var(--accent)' }}
              >
                Atur Slot
              </button>
            )}
          </div>
          <ins
            key={liveUnitKey}
            ref={insRef}
            className="adsbygoogle"
            style={{ display: 'block', minHeight: '90px' }}
            data-ad-client={parsed.client}
            data-ad-slot={parsed.slot}
            data-ad-format={parsed.format}
            data-full-width-responsive={parsed.fullWidthResponsive}
            {...(useGoogleAdTestMode ? { 'data-adtest': 'on' } : {})}
          />
        </div>
      </div>
    );
  }

  return (
    <aside
      className={`w-full print:hidden ${className}`}
      aria-label={`Demo Iklan AdSense - ${meta.label}`}
    >
      <div
        className="surface-card rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 border border-dashed flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        style={{ borderColor: 'var(--border-control)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-black text-[11px] tracking-tight"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            aria-hidden="true"
          >
            AD
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold truncate">
                Slot AdSense Demo · {meta.label}
              </span>
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-md surface-inset font-mono"
                style={{ color: 'var(--text-secondary)' }}
              >
                {parsed.format} · slot {parsed.slot}
              </span>
            </div>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Masih memakai nomor slot demo (<code className="font-mono">{parsed.slot}</code>). Ganti <code className="font-mono">data-ad-slot</code> dengan ID unit iklan asli dari akun Google AdSense Anda agar iklan asli tampil.
            </p>
          </div>
        </div>
        {isAdmin && onManageAds && (
          <button
            type="button"
            onClick={onManageAds}
            className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile shrink-0 self-start sm:self-auto"
          >
            Edit Kode AdSense
          </button>
        )}
      </div>
    </aside>
  );
};
