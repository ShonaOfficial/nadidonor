import { useEffect } from 'react';
import type { SiteSettings } from '../types/nadidonor';
import { extractAdsensePublisherId, isDemoAdsensePublisherId } from '../utils/adsense';

interface SeoHeadManagerProps {
  settings: SiteSettings;
}

function upsertMetaByName(name: string, content: string): void {
  const clean = content.trim();
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!clean) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('name', name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', clean);
}

function upsertMetaByProperty(property: string, content: string): void {
  const clean = content.trim();
  let el = document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  if (!clean) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('property', property);
    document.head.appendChild(el);
  }
  el.setAttribute('content', clean);
}

function upsertLinkRel(rel: string, href: string, extraAttrs?: Record<string, string>): void {
  const clean = href.trim();
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!clean) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', clean);
  if (extraAttrs) {
    for (const [k, v] of Object.entries(extraAttrs)) {
      el.setAttribute(k, v);
    }
  }
}

export const SeoHeadManager: React.FC<SeoHeadManagerProps> = ({ settings }) => {
  useEffect(() => {
    const title = settings.siteTitle.trim() || 'NadiDonor';
    document.title = title;

    upsertMetaByName('description', settings.siteDescription);
    upsertMetaByName('keywords', settings.siteKeywords);
    upsertMetaByName('robots', settings.robots || 'index, follow');

    upsertMetaByProperty('og:title', title);
    upsertMetaByProperty('og:description', settings.siteDescription);
    upsertMetaByProperty('og:site_name', settings.organizationName || 'NadiDonor');
    upsertMetaByProperty('og:url', settings.canonicalUrl || window.location.origin);
    upsertMetaByProperty('og:image', settings.ogImageUrl);

    upsertMetaByName('twitter:title', title);
    upsertMetaByName('twitter:description', settings.siteDescription);
    upsertMetaByName('twitter:image', settings.ogImageUrl);

    upsertMetaByName('google-site-verification', settings.googleSiteVerification);
    upsertMetaByName('msvalidate.01', settings.bingSiteVerification);
    upsertMetaByName('yandex-verification', settings.yandexVerification);

    if (settings.canonicalUrl) {
      upsertLinkRel('canonical', settings.canonicalUrl);
    }

    const faviconHref = settings.faviconUrl.trim() || '/favicon.svg';
    const isSvg = faviconHref.toLowerCase().endsWith('.svg');
    upsertLinkRel('icon', faviconHref, isSvg ? { type: 'image/svg+xml' } : { type: 'image/png' });
    upsertLinkRel('apple-touch-icon', faviconHref);

    // JSON-LD Structured Data (safe textContent assignment)
    const ldId = 'nadidonor-jsonld';
    let ldScript = document.getElementById(ldId) as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.id = ldId;
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }
    ldScript.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: settings.organizationName || 'NadiDonor',
      url: settings.canonicalUrl || window.location.origin,
      description: settings.siteDescription,
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Web',
    });

    // Google Analytics 4 (only strictly validated G-XXXXXXXX ID)
    const gaId = settings.googleAnalyticsId.trim().toUpperCase();
    const existingGa = document.getElementById('nadidonor-ga4-src');
    if (/^G-[A-Z0-9]{6,14}$/.test(gaId)) {
      const targetSrc = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
      if (!existingGa || existingGa.getAttribute('src') !== targetSrc) {
        if (existingGa) existingGa.remove();
        const s = document.createElement('script');
        s.id = 'nadidonor-ga4-src';
        s.async = true;
        s.src = targetSrc;
        document.head.appendChild(s);

        const win = window as Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
        win.dataLayer = win.dataLayer || [];
        win.gtag = function gtag(...args: unknown[]) {
          win.dataLayer?.push(args);
        };
        win.gtag('js', new Date());
        win.gtag('config', gaId);
      }
    } else if (existingGa) {
      existingGa.remove();
    }

    // Google AdSense: always set google-adsense-account meta tag whenever a valid non-demo Publisher ID is configured
    const pubId = extractAdsensePublisherId(settings.adsensePublisherId);
    const hasRealPubId = Boolean(pubId && !isDemoAdsensePublisherId(pubId));
    const existingAdsense =
      document.getElementById('nadidonor-adsense-src') ||
      document.head.querySelector<HTMLScriptElement>(
        'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
      );
    if (hasRealPubId) {
      upsertMetaByName('google-adsense-account', pubId);
    } else {
      upsertMetaByName('google-adsense-account', '');
    }

    // Load AdSense script only when explicitly enabled & valid non-demo ca-pub- ID
    if (settings.adsenseEnabled && hasRealPubId) {
      const adsSrc = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(pubId)}`;
      if (!existingAdsense || existingAdsense.getAttribute('src') !== adsSrc) {
        if (existingAdsense) existingAdsense.remove();
        const adScript = document.createElement('script');
        adScript.id = 'nadidonor-adsense-src';
        adScript.async = true;
        adScript.crossOrigin = 'anonymous';
        adScript.src = adsSrc;
        document.head.appendChild(adScript);
      }
    } else if (existingAdsense) {
      existingAdsense.remove();
    }
  }, [settings]);

  return null;
};
