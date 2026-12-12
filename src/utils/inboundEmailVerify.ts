export type EmailChallengePurpose = 'register' | 'reset_password';
export type EmailChallengeStatus = 'pending' | 'verified' | 'consumed';

export interface EmailVerificationChallenge {
  id: string;
  code: string;
  email: string;
  purpose: EmailChallengePurpose;
  status: EmailChallengeStatus;
  createdAt: string;
  expiresAt: string;
  verifiedAt?: string;
  consumedAt?: string;
}

export const DEFAULT_INBOUND_VERIFY_EMAIL = 'verifikasi@nadidonor.my.id';
export const EMAIL_CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const EMAIL_CHALLENGE_COOKIE_NAME = 'nadidonor_email_challenge';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // excludes confusing 0/O/1/I
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeVerifyEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().slice(0, 120);
  if (!EMAIL_REGEX.test(cleaned)) return '';
  return cleaned;
}

export function resolveInboundVerifyEmail(
  configured?: string | null,
  envEmail?: string | null,
  canonicalUrl?: string | null
): string {
  const fromSite = normalizeVerifyEmail(configured);
  if (fromSite) return fromSite;
  const fromEnv = normalizeVerifyEmail(envEmail);
  if (fromEnv) return fromEnv;
  if (canonicalUrl) {
    try {
      const host = new URL(canonicalUrl).hostname.replace(/^www\./i, '').toLowerCase();
      if (host && host.includes('.') && !host.includes('localhost')) {
        const derived = `verifikasi@${host}`;
        if (EMAIL_REGEX.test(derived)) return derived;
      }
    } catch {
      // ignore invalid URL
    }
  }
  return DEFAULT_INBOUND_VERIFY_EMAIL;
}

/**
 * Generate a human-readable, high-entropy single-use verification code: NDV-XXXX-XXXX
 * Uses Web Crypto API (compatible with both Node.js 20+ and Cloudflare Workers).
 */
export function generateEmailVerificationCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    part2 += CODE_ALPHABET[bytes[i + 4] % CODE_ALPHABET.length];
  }
  return `NDV-${part1}-${part2}`;
}

export function generateChallengeId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Extract all NDV-XXXX-XXXX verification codes found in email subject or body.
 */
export function extractEmailVerificationCodes(text: string): string[] {
  if (!text) return [];
  const matches = text.toUpperCase().match(/\bNDV-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

/**
 * Extract bare email address from an envelope or RFC 5322 header like "Nama <user@gmail.com>".
 */
export function extractBareEmailAddress(raw: string): string {
  if (!raw) return '';
  const angleMatch = raw.match(/<([^<>\s]+@[^<>\s]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  return EMAIL_REGEX.test(candidate) ? candidate : '';
}

export function buildVerifyEmailSubject(code: string, purpose: EmailChallengePurpose): string {
  return purpose === 'reset_password'
    ? `Reset Sandi NadiDonor [${code}]`
    : `Verifikasi Akun NadiDonor [${code}]`;
}

export function buildVerifyEmailBody(code: string, purpose: EmailChallengePurpose): string {
  const actionLabel =
    purpose === 'reset_password' ? 'reset kata sandi akun' : 'verifikasi pendaftaran akun';
  return `Halo NadiDonor,\n\nSaya mengonfirmasi ${actionLabel} dengan kode:\n${code}\n\n(Cukup tekan Kirim tanpa mengubah kode di atas)`;
}

export function buildInboundEmailLinks(
  recipientEmail: string,
  code: string,
  purpose: EmailChallengePurpose
): {
  recipient: string;
  subject: string;
  body: string;
  mailtoUrl: string;
  gmailWebUrl: string;
  outlookWebUrl: string;
  yahooWebUrl: string;
} {
  const recipient = normalizeVerifyEmail(recipientEmail) || DEFAULT_INBOUND_VERIFY_EMAIL;
  const subject = buildVerifyEmailSubject(code, purpose);
  const body = buildVerifyEmailBody(code, purpose);

  const encTo = encodeURIComponent(recipient);
  const encSub = encodeURIComponent(subject);
  const encBody = encodeURIComponent(body);

  return {
    recipient,
    subject,
    body,
    mailtoUrl: `mailto:${recipient}?subject=${encSub}&body=${encBody}`,
    gmailWebUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${encTo}&su=${encSub}&body=${encBody}`,
    outlookWebUrl: `https://outlook.live.com/mail/0/deeplink/compose?to=${encTo}&subject=${encSub}&body=${encBody}`,
    yahooWebUrl: `https://compose.mail.yahoo.com/?to=${encTo}&subject=${encSub}&body=${encBody}`,
  };
}

/**
 * Prune expired or long-consumed email verification challenges to keep D1/KV small.
 */
export function pruneEmailChallenges(
  challenges: EmailVerificationChallenge[],
  nowMs: number = Date.now()
): EmailVerificationChallenge[] {
  if (!Array.isArray(challenges)) return [];
  return challenges
    .filter((c) => {
      if (!c || !c.id || !c.expiresAt) return false;
      const expMs = Date.parse(c.expiresAt);
      if (Number.isNaN(expMs)) return false;
      // Drop expired challenges after a 2-minute grace window, and drop consumed ones immediately
      if (c.status === 'consumed') return false;
      return expMs + 2 * 60 * 1000 > nowMs;
    })
    .slice(0, 150);
}
