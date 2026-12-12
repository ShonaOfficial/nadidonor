import { BloodRequest, ChatSettings, Donor, SiteSettings } from '../types/nadidonor';
import { DEFAULT_CHAT_SETTINGS } from '../constants/nadidonor';

/**
 * Normalize Indonesian/international phone number to digits-only format accepted by https://wa.me/<digits>
 */
export function normalizeWaPhone(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 8) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

/**
 * Validate and resolve the footer URL that MUST appear at the end of every generated WhatsApp / starter message.
 * Only permits safe http: or https: URLs.
 */
export function sanitizeHttpUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/$/, '');
    }
    return '';
  } catch {
    return '';
  }
}

export function resolveChatFooterUrl(
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string {
  const fromChat = sanitizeHttpUrl(chatSettings?.chatFooterUrl);
  if (fromChat) return fromChat;

  const fromSite = sanitizeHttpUrl(siteSettings?.canonicalUrl);
  if (fromSite) return fromSite;

  if (typeof window !== 'undefined' && window.location?.origin) {
    const fromOrigin = sanitizeHttpUrl(window.location.origin);
    if (fromOrigin) return fromOrigin;
  }

  return DEFAULT_CHAT_SETTINGS.chatFooterUrl;
}

/**
 * Ensure a message always ends with the configured footer URL.
 */
export function ensureMessageEndsWithUrl(message: string, footerUrl: string): string {
  const cleanMsg = String(message || '').trim();
  const safeUrl = sanitizeHttpUrl(footerUrl) || DEFAULT_CHAT_SETTINGS.chatFooterUrl;

  if (!cleanMsg) return safeUrl;

  const normalizedEnd = cleanMsg.replace(/\/+$/, '').toLowerCase();
  const normalizedUrl = safeUrl.replace(/\/+$/, '').toLowerCase();

  if (normalizedEnd.endsWith(normalizedUrl)) {
    return cleanMsg;
  }

  return `${cleanMsg}\n\n${safeUrl}`;
}

export function renderChatTemplate(
  template: string,
  variables: Record<string, string | number | undefined | null>,
  footerUrl: string
): string {
  const safeUrl = sanitizeHttpUrl(footerUrl) || DEFAULT_CHAT_SETTINGS.chatFooterUrl;
  const allVars: Record<string, string> = {
    siteUrl: safeUrl,
  };

  for (const [k, v] of Object.entries(variables)) {
    allVars[k] = String(v ?? '').trim();
  }

  let output = String(template || '').trim();
  for (const [key, value] of Object.entries(allVars)) {
    const token = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
    output = output.replace(token, value);
  }

  // Collapse excess blank lines while preserving intentional newlines
  output = output.replace(/\n{3,}/g, '\n\n').trim();

  // Guarantee the closing URL is always at the end of the message
  return ensureMessageEndsWithUrl(output, safeUrl);
}

export function buildWhatsAppUrl(rawPhone?: string, message?: string): string | null {
  const phone = normalizeWaPhone(rawPhone);
  if (!phone) return null;
  const text = String(message || '').trim();
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${phone}${query}`;
}

export function buildDonorWaMessage(
  donor: Donor,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string {
  const footerUrl = resolveChatFooterUrl(chatSettings, siteSettings);
  const template =
    String(chatSettings?.waDonorTemplate || '').trim() || DEFAULT_CHAT_SETTINGS.waDonorTemplate;

  return renderChatTemplate(
    template,
    {
      donorName: donor.name,
      bloodType: donor.bloodType,
      city: donor.city,
      donorPhone: donor.phone,
    },
    footerUrl
  );
}

export function buildDonorWaLink(
  donor: Donor,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string | null {
  const msg = buildDonorWaMessage(donor, chatSettings, siteSettings);
  return buildWhatsAppUrl(donor.phone, msg);
}

export function buildRequestInviteWaMessage(
  request: BloodRequest,
  donor: Donor,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string {
  const footerUrl = resolveChatFooterUrl(chatSettings, siteSettings);
  const template =
    String(chatSettings?.waRequestInviteTemplate || '').trim() ||
    DEFAULT_CHAT_SETTINGS.waRequestInviteTemplate;

  return renderChatTemplate(
    template,
    {
      donorName: donor.name,
      bloodType: donor.bloodType,
      city: donor.city,
      patientName: request.patientName,
      requestBloodType: request.bloodType,
      component: request.component,
      hospital: request.hospital,
      ward: request.ward,
      requestCity: request.city,
      contactName: request.contactName,
      contactPhone: request.contactPhone,
    },
    footerUrl
  );
}

export function buildRequestInviteWaLink(
  request: BloodRequest,
  donor: Donor,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string | null {
  const msg = buildRequestInviteWaMessage(request, donor, chatSettings, siteSettings);
  return buildWhatsAppUrl(donor.phone, msg);
}

export function buildSeekerWaMessage(
  request: BloodRequest,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string {
  const footerUrl = resolveChatFooterUrl(chatSettings, siteSettings);
  const template =
    String(chatSettings?.waSeekerTemplate || '').trim() || DEFAULT_CHAT_SETTINGS.waSeekerTemplate;

  return renderChatTemplate(
    template,
    {
      patientName: request.patientName,
      requestBloodType: request.bloodType,
      bloodType: request.bloodType,
      component: request.component,
      hospital: request.hospital,
      ward: request.ward,
      city: request.city,
      contactName: request.contactName,
      contactPhone: request.contactPhone,
    },
    footerUrl
  );
}

export function buildSeekerWaLink(
  request: BloodRequest,
  chatSettings?: Partial<ChatSettings> | null,
  siteSettings?: Partial<SiteSettings> | null
): string | null {
  const msg = buildSeekerWaMessage(request, chatSettings, siteSettings);
  return buildWhatsAppUrl(request.contactPhone, msg);
}
