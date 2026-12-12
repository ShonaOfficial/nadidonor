import type { SiteSettings } from '../types/nadidonor';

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
  if (pubId) {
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
