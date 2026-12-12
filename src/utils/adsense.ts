import type {
  AdsensePlacementConfig,
  AdsensePlacementKey,
  AdsenseSlotsConfig,
  SiteSettings,
} from '../types/nadidonor';

export const ADSENSE_CERT_AUTHORITY_ID = 'f08c47fec0942fa0';

/**
 * Automatically detect and extract a Google AdSense Publisher ID (`ca-pub-XXXXXXXXXXXXXXXX`)
 * from any pasted snippet:
 * - Meta tag: `<meta name="google-adsense-account" content="ca-pub-1234567890123456">`
 * - AdSense script: `<script async src="https://pagead2.googlesyndication.com/...client=ca-pub-1234567890123456">`
 * - ads.txt line: `google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0`
 * - Plain ID: `ca-pub-1234567890123456` or `pub-1234567890123456`
 */
export function extractAdsensePublisherId(raw?: string | null): string {
  const input = String(raw || '').trim();
  if (!input) return '';

  const caPubMatch = input.match(/ca-pub-(\d{10,20})/i);
  if (caPubMatch?.[1]) {
    return `ca-pub-${caPubMatch[1]}`;
  }

  const pubMatch = input.match(/(?:^|[^a-z0-9-])pub-(\d{10,20})/i);
  if (pubMatch?.[1]) {
    return `ca-pub-${pubMatch[1]}`;
  }

  return '';
}

export function isValidAdsensePublisherId(id?: string | null): boolean {
  return /^ca-pub-\d{10,20}$/.test(String(id || '').trim().toLowerCase());
}

/**
 * Convert `ca-pub-1234567890123456` -> `pub-1234567890123456` for ads.txt format.
 */
export function toAdsTxtPubId(publisherId?: string | null): string {
  const normalized = extractAdsensePublisherId(publisherId);
  if (!normalized) return '';
  return normalized.replace(/^ca-/, '');
}

/**
 * Build the official Google AdSense ads.txt line for a given Publisher ID.
 */
export function buildDefaultAdsTxtLine(publisherId?: string | null): string {
  const pubId = toAdsTxtPubId(publisherId);
  if (!pubId) return '';
  return `google.com, ${pubId}, DIRECT, ${ADSENSE_CERT_AUTHORITY_ID}`;
}

/**
 * Build the HTML meta tag string for preview/copying and safe server-side injection.
 */
export function buildAdsenseMetaTagHtml(publisherId?: string | null): string {
  const normalized = extractAdsensePublisherId(publisherId);
  if (!normalized) return '';
  return `<meta name="google-adsense-account" content="${normalized}" />`;
}

/**
 * Sanitize plain-text ads.txt content (strip control characters except newline/tab, bound length).
 */
export function sanitizeAdsTxtContent(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, 10000);
}

/**
 * Sync the `google.com, pub-...` entry inside ads.txt when Publisher ID changes,
 * preserving any extra lines (comments or other ad networks) the admin added.
 */
export function syncAdsTxtWithPublisherId(existingAdsTxt: string, publisherId: string): string {
  const cleanExisting = sanitizeAdsTxtContent(existingAdsTxt);
  const defaultLine = buildDefaultAdsTxtLine(publisherId);

  if (!defaultLine) {
    return cleanExisting;
  }

  if (!cleanExisting) {
    return defaultLine;
  }

  const lines = cleanExisting.split('\n');
  const googleLineRegex = /^\s*google\.com\s*,\s*pub-\d{10,20}\s*,/i;
  let replaced = false;

  const updated = lines.map((line) => {
    if (!replaced && googleLineRegex.test(line)) {
      replaced = true;
      return defaultLine;
    }
    return line;
  });

  if (!replaced) {
    updated.unshift(defaultLine);
  }

  return updated.join('\n').trim().slice(0, 10000);
}

/**
 * Resolve final plain-text response served at `/ads.txt`.
 */
export function resolveAdsTxtContent(
  settings?: Partial<Pick<SiteSettings, 'adsensePublisherId' | 'adsTxtContent'>> | null
): string {
  const pubId = extractAdsensePublisherId(settings?.adsensePublisherId);
  const custom = sanitizeAdsTxtContent(settings?.adsTxtContent);

  if (pubId) {
    return `${syncAdsTxtWithPublisherId(custom, pubId)}\n`;
  }
  if (custom) {
    return `${custom}\n`;
  }
  return '# ads.txt belum dikonfigurasi. Isi Publisher ID atau meta tag Google AdSense di Admin Panel NadiDonor.\n';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Safely inject `<meta name="google-adsense-account" ...>`, official AdSense Auto Ads script
 * (when enabled), and search-engine verification meta tags into raw HTML `<head>`
 * for crawlers that don't run client-side JS.
 */
export function injectAdsenseIntoHtml(
  html: string,
  settings?: Partial<
    Pick<
      SiteSettings,
      | 'adsensePublisherId'
      | 'adsenseEnabled'
      | 'googleSiteVerification'
      | 'bingSiteVerification'
      | 'yandexVerification'
    >
  > | null
): string {
  if (!settings) return html;

  const tags: string[] = [];

  const googleVerify = String(settings.googleSiteVerification || '').trim();
  if (googleVerify && !/name=["']google-site-verification["']/i.test(html)) {
    tags.push(`    <meta name="google-site-verification" content="${escapeHtmlAttr(googleVerify)}" />`);
  }

  const bingVerify = String(settings.bingSiteVerification || '').trim();
  if (bingVerify && !/name=["']msvalidate\.01["']/i.test(html)) {
    tags.push(`    <meta name="msvalidate.01" content="${escapeHtmlAttr(bingVerify)}" />`);
  }

  const yandexVerify = String(settings.yandexVerification || '').trim();
  if (yandexVerify && !/name=["']yandex-verification["']/i.test(html)) {
    tags.push(`    <meta name="yandex-verification" content="${escapeHtmlAttr(yandexVerify)}" />`);
  }

  const pubId = extractAdsensePublisherId(settings.adsensePublisherId);
  if (pubId && !isDemoAdsensePublisherId(pubId)) {
    if (!/name=["']google-adsense-account["']/i.test(html)) {
      tags.push(`    <meta name="google-adsense-account" content="${pubId}" />`);
    }
    if (
      settings.adsenseEnabled &&
      !/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/i.test(html)
    ) {
      tags.push(
        `    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${pubId}" crossorigin="anonymous"></script>`
      );
    }
  }

  if (tags.length === 0) return html;
  return html.replace(/<\/head>/i, `${tags.join('\n')}\n  </head>`);
}

export const ADSENSE_DEMO_PUBLISHER_ID = 'ca-pub-0000000000000000';

export const ADSENSE_PLACEMENT_LIST: Array<{
  key: AdsensePlacementKey;
  label: string;
  description: string;
  defaultFormat: 'auto' | 'horizontal' | 'rectangle' | 'fluid';
  defaultDemoSlot: string;
}> = [
  {
    key: 'topBanner',
    label: 'Banner Atas (Di Bawah Header)',
    description: 'Tampil responsif di bagian atas halaman utama (disembunyikan di Admin & Obrolan).',
    defaultFormat: 'horizontal',
    defaultDemoSlot: '1100000001',
  },
  {
    key: 'bursaFeed',
    label: 'Halaman Bursa Darah',
    description: 'Tampil di halaman Bursa Kebutuhan Darah & Stok Darah.',
    defaultFormat: 'auto',
    defaultDemoSlot: '1100000002',
  },
  {
    key: 'daftarPage',
    label: 'Halaman Direktori & Daftar Pendonor',
    description: 'Tampil di halaman pendaftaran dan direktori pendonor aktif.',
    defaultFormat: 'auto',
    defaultDemoSlot: '1100000003',
  },
  {
    key: 'kartuPage',
    label: 'Halaman Kartu Pendonor Digital',
    description: 'Tampil di bawah kartu pendonor digital interaktif.',
    defaultFormat: 'horizontal',
    defaultDemoSlot: '1100000004',
  },
  {
    key: 'utdPage',
    label: 'Halaman UTD PMI & Cek Kecocokan',
    description: 'Tampil di halaman lokasi UTD PMI, jadwal donor, dan kalkulator kecocokan.',
    defaultFormat: 'auto',
    defaultDemoSlot: '1100000005',
  },
  {
    key: 'donasiPage',
    label: 'Halaman Donasi Operasional',
    description: 'Tampil di halaman dukungan operasional komunitas.',
    defaultFormat: 'horizontal',
    defaultDemoSlot: '1100000006',
  },
  {
    key: 'footerBanner',
    label: 'Banner Bawah (Footer)',
    description: 'Tampil di bagian bawah halaman utama sebelum footer.',
    defaultFormat: 'horizontal',
    defaultDemoSlot: '1100000007',
  },
];

export const DEFAULT_ADSENSE_PLACEMENTS: AdsensePlacementConfig = {
  topBanner: true,
  bursaFeed: true,
  daftarPage: false,
  kartuPage: false,
  utdPage: false,
  donasiPage: false,
  footerBanner: true,
};

export function buildDemoAdsenseSnippet(
  slotId: string,
  format: 'auto' | 'horizontal' | 'rectangle' | 'fluid' = 'auto',
  publisherId: string = ADSENSE_DEMO_PUBLISHER_ID
): string {
  const pub = extractAdsensePublisherId(publisherId) || ADSENSE_DEMO_PUBLISHER_ID;
  const cleanSlot = /^\d{6,16}$/.test(slotId) ? slotId : '1100000001';
  return `<ins class="adsbygoogle"\n  style="display:block"\n  data-ad-client="${pub}"\n  data-ad-slot="${cleanSlot}"\n  data-ad-format="${format}"\n  data-full-width-responsive="true"></ins>`;
}

export const DEFAULT_ADSENSE_SLOTS: AdsenseSlotsConfig = {
  topBanner: buildDemoAdsenseSnippet('1100000001', 'horizontal'),
  bursaFeed: buildDemoAdsenseSnippet('1100000002', 'auto'),
  daftarPage: buildDemoAdsenseSnippet('1100000003', 'auto'),
  kartuPage: buildDemoAdsenseSnippet('1100000004', 'horizontal'),
  utdPage: buildDemoAdsenseSnippet('1100000005', 'auto'),
  donasiPage: buildDemoAdsenseSnippet('1100000006', 'horizontal'),
  footerBanner: buildDemoAdsenseSnippet('1100000007', 'horizontal'),
};

export function isDemoAdsensePublisherId(pubId?: string): boolean {
  const clean = extractAdsensePublisherId(pubId);
  return !clean || clean === ADSENSE_DEMO_PUBLISHER_ID || /^ca-pub-0{10,20}$/.test(clean);
}

/**
 * Sanitize editable AdSense slot code string before storing (strips control chars and caps length).
 * Actual rendering ALWAYS parses validated attributes and renders via React JSX (never raw HTML injection).
 */
export function sanitizeAdsenseSlotCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, 2000);
}

export function resolveAdsensePlacements(
  raw?: Partial<AdsensePlacementConfig> | null
): AdsensePlacementConfig {
  const out: AdsensePlacementConfig = { ...DEFAULT_ADSENSE_PLACEMENTS };
  if (raw && typeof raw === 'object') {
    for (const item of ADSENSE_PLACEMENT_LIST) {
      if (typeof raw[item.key] === 'boolean') {
        out[item.key] = Boolean(raw[item.key]);
      }
    }
  }
  return out;
}

export function resolveAdsenseSlots(
  raw?: Partial<AdsenseSlotsConfig> | null
): AdsenseSlotsConfig {
  const out: AdsenseSlotsConfig = { ...DEFAULT_ADSENSE_SLOTS };
  if (raw && typeof raw === 'object') {
    for (const item of ADSENSE_PLACEMENT_LIST) {
      if (typeof raw[item.key] === 'string') {
        out[item.key] = sanitizeAdsenseSlotCode(raw[item.key]);
      }
    }
  }
  return out;
}

export interface ParsedAdsenseSlot {
  client: string;
  slot: string;
  format: 'auto' | 'horizontal' | 'rectangle' | 'vertical' | 'fluid';
  fullWidthResponsive: 'true' | 'false';
  isDemoPlaceholder: boolean;
  isLiveReady: boolean;
}

/**
 * Safely parse an official Google AdSense <ins class="adsbygoogle" ...> snippet or bare numeric slot ID.
 * Extracts strictly validated attributes only — never executes arbitrary HTML/JS.
 */
export function parseAdsenseSlotSnippet(
  rawSnippet: string | undefined,
  fallbackPublisherId?: string,
  defaultFormat: 'auto' | 'horizontal' | 'rectangle' | 'fluid' = 'auto'
): ParsedAdsenseSlot {
  const text = sanitizeAdsenseSlotCode(rawSnippet);
  const fallbackPub = extractAdsensePublisherId(fallbackPublisherId);

  const clientFromSnippet =
    extractAdsensePublisherId(
      text.match(/data-ad-client\s*=\s*["']([^"']+)["']/i)?.[1] || ''
    ) || extractAdsensePublisherId(text);

  const client =
    clientFromSnippet && !isDemoAdsensePublisherId(clientFromSnippet)
      ? clientFromSnippet
      : fallbackPub || clientFromSnippet || ADSENSE_DEMO_PUBLISHER_ID;

  let slot = '';
  const slotAttr = text.match(/data-ad-slot\s*=\s*["'](\d{6,16})["']/i)?.[1];
  if (slotAttr) {
    slot = slotAttr;
  } else if (/^\d{6,16}$/.test(text)) {
    slot = text;
  }

  const fmtRaw = (text.match(/data-ad-format\s*=\s*["']([a-zA-Z-]+)["']/i)?.[1] || '').toLowerCase();
  const format: ParsedAdsenseSlot['format'] =
    fmtRaw === 'horizontal' ||
    fmtRaw === 'rectangle' ||
    fmtRaw === 'vertical' ||
    fmtRaw === 'fluid' ||
    fmtRaw === 'auto'
      ? fmtRaw
      : defaultFormat;

  const fwrRaw = (
    text.match(/data-full-width-responsive\s*=\s*["'](true|false)["']/i)?.[1] || 'true'
  ).toLowerCase();
  const fullWidthResponsive: 'true' | 'false' = fwrRaw === 'false' ? 'false' : 'true';

  const isDemoSlotNumber = !slot || /^110000000[1-9]$/.test(slot) || /^0{6,16}$/.test(slot);
  const isDemoPlaceholder = isDemoAdsensePublisherId(client) || isDemoSlotNumber;
  const isLiveReady = Boolean(
    isValidAdsensePublisherId(client) &&
      !isDemoAdsensePublisherId(client) &&
      /^\d{6,16}$/.test(slot) &&
      !isDemoSlotNumber
  );

  return {
    client,
    slot: slot || '1100000001',
    format,
    fullWidthResponsive,
    isDemoPlaceholder,
    isLiveReady,
  };
}
