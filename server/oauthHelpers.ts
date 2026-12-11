import crypto from 'node:crypto';
import type { Request } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export type OAuthProvider = 'google';
export type OAuthPurpose = 'login' | 'link_register' | 'password_reset';

interface PendingStateEntry {
  nonceHash: string;
  provider: OAuthProvider;
  purpose: OAuthPurpose;
  redirectUri: string;
  expiresAt: number;
}

export interface GoogleIntentEntry {
  purpose: 'link_register' | 'password_reset';
  email: string;
  name: string;
  avatarUrl: string;
  userId?: string;
  expiresAt: number;
}

export interface SessionEntry {
  userId: string;
  provider: OAuthProvider | 'email';
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __nadidonorPendingStates?: Map<string, PendingStateEntry>;
  __nadidonorSessions?: Map<string, SessionEntry>;
  __nadidonorGoogleIntents?: Map<string, GoogleIntentEntry>;
};

const pendingStates = (globalStore.__nadidonorPendingStates ??= new Map());
const sessions = (globalStore.__nadidonorSessions ??= new Map());
const googleIntents = (globalStore.__nadidonorGoogleIntents ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';
export const GOOGLE_INTENT_COOKIE_NAME = 'oauth_google_intent';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'];
  if (!raw || raw === 'MY_APP_URL') {
    return 'http://localhost:3000';
  }
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

const DEFAULT_CUSTOM_ORIGINS = [
  'https://nadidonor.my.id',
  'https://www.nadidonor.my.id',
];

export function getTrustedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_CUSTOM_ORIGINS);
  const envAppUrl = process.env['APP_URL'];
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    try {
      allowed.add(new URL(envAppUrl.replace(/\/+$/, '')).origin);
    } catch {
      // ignore malformed APP_URL
    }
  }
  const extra = process.env['ALLOWED_ORIGINS'] || '';
  for (const item of extra.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      allowed.add(new URL(trimmed).origin);
    } catch {
      // ignore invalid entries
    }
  }
  return allowed;
}

export function isTrustedOrigin(originStr: string): boolean {
  try {
    const parsed = new URL(originStr);
    if (getTrustedOrigins().has(parsed.origin)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isAllowedRequestOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) return false;

  if (isTrustedOrigin(originHeader)) {
    return true;
  }

  // Fallback for local / preview dev: verify exact Host / X-Forwarded-Host match
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host;
  if (!host) return false;
  try {
    const parsedOrigin = new URL(originHeader);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export function resolveRequestOrigin(req: Request): string {
  const originHeader = req.headers.origin;
  if (originHeader && isTrustedOrigin(originHeader)) {
    return new URL(originHeader).origin;
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host;
  if (host) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || req.protocol || 'https';
    const candidate = `${proto}://${host}`;
    if (isTrustedOrigin(candidate)) {
      return new URL(candidate).origin;
    }
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      return `http://${host}`;
    }
    return `https://${host}`;
  }

  return getExpectedOrigin();
}

export function getRedirectUri(callbackPath: string, req?: Request): string {
  const base = req ? resolveRequestOrigin(req) : getAppUrl();
  return `${base}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(
  provider: OAuthProvider,
  redirectUri: string,
  purpose: OAuthPurpose = 'login'
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    provider,
    purpose,
    redirectUri,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
  expectedProvider: OAuthProvider
): PendingStateEntry | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  if (entry.provider !== expectedProvider) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return entry;
}

export function createGoogleIntent(
  data: Omit<GoogleIntentEntry, 'expiresAt'>
): string {
  const now = Date.now();
  for (const [key, entry] of googleIntents.entries()) {
    if (entry.expiresAt <= now) googleIntents.delete(key);
  }
  const token = crypto.randomBytes(32).toString('hex');
  googleIntents.set(token, { ...data, expiresAt: now + STATE_TTL_MS });
  return token;
}

export function consumeGoogleIntent(
  token: string | undefined,
  expectedPurpose: 'link_register' | 'password_reset'
): GoogleIntentEntry | null {
  if (!token) return null;
  const entry = googleIntents.get(token);
  if (!entry) return null;
  googleIntents.delete(token);
  if (entry.expiresAt <= Date.now()) return null;
  if (entry.purpose !== expectedPurpose) return null;
  return entry;
}

export function saveSession(userId: string, provider: OAuthProvider | 'email'): string {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, { userId, provider, expiresAt: now + SESSION_TTL_MS });
  return sessionId;
}

export function getSession(sessionId: string | undefined): SessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (storedHash.startsWith('pbkdf2:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) {
      return false;
    }
    const derived = crypto.pbkdf2Sync(
      password,
      Buffer.from(saltHex, 'hex'),
      iterations,
      32,
      'sha256'
    );
    const expected = Buffer.from(expectedHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }

  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed.length > 520_000) return null;

  // Allow internal Cloudflare D1 media route URLs
  if (/^\/api\/media\/[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) {
    return trimmed;
  }

  // Allow safe base64 PNG/JPEG/WEBP data URLs from resized profile photo uploads
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  // Allow valid HTTPS URLs only
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
  customPayload?: Record<string, unknown>
): string {
  const payload =
    customPayload ??
    (success
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' });
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Autentikasi berhasil. Jendela ini akan tertutup otomatis.'
    : 'Autentikasi gagal. Silakan tutup jendela ini dan coba lagi.';

  return `<!doctype html>
<html lang="id">
  <head><meta charset="utf-8" /><title>NadiDonor Auth Callback</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; text-align: center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
