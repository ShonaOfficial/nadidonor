import {
  BLOOD_TYPES,
  DEFAULT_CHAT_SETTINGS,
  DEFAULT_DONATION_SETTINGS,
  DEFAULT_DONORS,
  DEFAULT_EVENTS,
  DEFAULT_REQUESTS,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_STOCK_DATA,
  UTD_LIST,
} from '../src/constants/nadidonor';
import type {
  BloodComponent,
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
  ChatAutoDeleteHours,
  ChatConversation,
  ChatMessage,
  ChatParticipantSummary,
  ChatSettings,
  DonationComment,
  DonationSettings,
  Donor,
  DonorEvent,
  DonorEventRegistration,
  DonorEventStatus,
  SiteSettings,
  UrgencyLevel,
  UserDonorPreference,
} from '../src/types/nadidonor';
import {
  maskPublicDonationComment,
  validateAndMergeDonationSettings,
} from '../src/utils/donation';
import { validateAndMergeChatSettings } from '../src/utils/chatSettings';
import {
  computeMessageExpiresAt,
  getChatAutoDeleteLabel,
  parseChatAutoDeleteHours,
  pruneExpiredChatConversations,
} from '../src/utils/chatRetention';
import {
  extractAdsensePublisherId,
  injectAdsenseIntoHtml,
  resolveAdsensePlacements,
  resolveAdsenseSlots,
  resolveAdsTxtContent,
  sanitizeAdsTxtContent,
  syncAdsTxtWithPublisherId,
} from '../src/utils/adsense';

import {
  EMAIL_CHALLENGE_COOKIE_NAME,
  EMAIL_CHALLENGE_TTL_MS,
  extractBareEmailAddress,
  extractEmailVerificationCodes,
  generateChallengeId,
  generateEmailVerificationCode,
  normalizeVerifyEmail,
  pruneEmailChallenges,
  resolveInboundVerifyEmail,
  type EmailChallengePurpose,
  type EmailVerificationChallenge,
} from '../src/utils/inboundEmailVerify';

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success: boolean }>;
}

interface D1DatabaseBinding {
  prepare(query: string): D1PreparedStatement;
}

export interface PagesEnv {
  DB?: D1DatabaseBinding;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  SESSION_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_D1_DATABASE_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  VITE_CLOUDFLARE_TURNSTILE_SITE_KEY?: string;
  CLOUDFLARE_TURNSTILE_SITE_KEY?: string;
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
  GARISKODE_API_KEY?: string;
  ADMIN_EMAIL?: string;
  INBOUND_VERIFY_EMAIL?: string;
  INBOUND_EMAIL_WEBHOOK_SECRET?: string;
}

export interface InboundEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly headers: Headers;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize?: number;
  setReject?: (reason: string) => void;
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

type AuthProvider = 'google' | 'email';
type UserRole = 'user' | 'admin';
type UserStatus = 'active' | 'suspended';
type MediaPurpose = 'avatar' | 'request_doc' | 'chat_photo' | 'general';

interface WorkerUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  role: UserRole;
  status: UserStatus;
  provider: AuthProvider;
  passwordHash?: string;
  bloodType?: BloodType;
  phone?: string;
  city?: string;
  linkedDonorId?: string;
  donorAvailable?: boolean;
  donorUnavailableReason?: string;
  hideOnLeaderboard?: boolean;
  googleLinked?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  detail: string;
}

interface MediaAssetRow {
  id: string;
  owner_user_id: string;
  purpose: MediaPurpose;
  filename: string;
  mime_type: 'image/png' | 'image/jpeg' | 'image/webp';
  byte_size: number;
  data_base64: string;
  created_at: string;
}

type OAuthPurpose = 'login' | 'link_register' | 'password_reset';

const SESSION_COOKIE_NAME = 'oauth_session';
const STATE_COOKIE_NAME = 'oauth_state_nonce';
const GOOGLE_INTENT_COOKIE_NAME = 'oauth_google_intent';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const STATE_TTL_SEC = 10 * 60;
const DEFAULT_TRUSTED_ORIGINS = [
  'https://nadidonor.my.id',
  'https://www.nadidonor.my.id',
];

let schemaReady = false;
const qrCache = new Map<string, { bytes: Uint8Array<ArrayBuffer>; expiresAt: number }>();

// Isolate fallback store when Cloudflare D1 binding/API secrets are not yet configured
const memUsers = new Map<string, WorkerUser>();
const memCollections = new Map<string, unknown>();
const memAuditLogs: AuditLogEntry[] = [];
const memMedia = new Map<string, MediaAssetRow>();

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const out = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function randomHex(byteCount: number): string {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getSigningSecret(env: PagesEnv): string {
  return (
    env.SESSION_SECRET ||
    env.GOOGLE_CLIENT_SECRET ||
    env.CLOUDFLARE_API_TOKEN ||
    env.GARISKODE_API_KEY ||
    'nadidonor-pages-fallback-secret-rotate-in-env'
  );
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const keyDigest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`nadidonor-hmac:${secret}`)
  );
  return crypto.subtle.importKey(
    'raw',
    keyDigest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signPayloadToken(payload: unknown, env: PagesEnv): Promise<string> {
  const body = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(getSigningSecret(env));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(body)));
  return `${body}.${base64UrlEncode(sig)}`;
}

async function verifyPayloadToken<T>(token: string | undefined, env: PagesEnv): Promise<T | null> {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sigBytes = base64UrlDecode(token.slice(dotIdx + 1));
  if (!sigBytes) return null;

  const key = await importHmacKey(getSigningSecret(env));
  const ok = await crypto.subtle.verify('HMAC', key, sigBytes, textEncoder.encode(body));
  if (!ok) return null;

  const decoded = base64UrlDecode(body);
  if (!decoded) return null;
  try {
    return JSON.parse(textDecoder.decode(decoded)) as T;
  } catch {
    return null;
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const iterations = 100_000;
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2:${iterations}:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash.startsWith('pbkdf2:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) {
    return false;
  }
  const salt = hexToBytes(saltHex);
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return timingSafeEqualStr(bytesToHex(new Uint8Array(bits)), expectedHex);
}

// =========================================================================
// D1 ADAPTER (Supports Cloudflare Pages DB binding OR REST API env vars)
// =========================================================================

function hasD1Config(env: PagesEnv): boolean {
  if (env.DB) return true;
  const acct = (env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const dbId = (env.CLOUDFLARE_D1_DATABASE_ID || '').trim();
  const tok = (env.CLOUDFLARE_API_TOKEN || '').trim();
  return (
    /^[a-f0-9]{16,64}$/i.test(acct) &&
    /^[a-f0-9-]{16,64}$/i.test(dbId) &&
    tok.length > 0
  );
}

async function queryD1<T = Record<string, unknown>>(
  env: PagesEnv,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  if (env.DB) {
    const stmt = env.DB.prepare(sql);
    const bound = params.length > 0 ? stmt.bind(...params) : stmt;
    const res = await bound.all<T>();
    return res.results ?? [];
  }

  const acct = (env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const dbId = (env.CLOUDFLARE_D1_DATABASE_ID || '').trim();
  const tok = (env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!acct || !dbId || !tok) {
    throw new Error('Cloudflare D1 belum dikonfigurasi pada environment Cloudflare Pages.');
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${acct}/d1/database/${dbId}/query`;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
      });

      const payload = (await resp.json().catch(() => null)) as {
        success?: boolean;
        errors?: Array<{ message?: string }>;
        result?: Array<{ results?: T[] }>;
      } | null;

      if (resp.ok && payload?.success) {
        return payload.result?.[0]?.results ?? [];
      }

      const msg =
        payload?.errors?.map((e) => e.message).filter(Boolean).join('; ') || `HTTP ${resp.status}`;
      lastError = new Error(`Cloudflare D1 error: ${msg}`);

      if ((resp.status === 429 || resp.status >= 500) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        continue;
      }
      throw lastError;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Cloudflare D1 network error');
      if (attempt < 2 && !lastError.message.startsWith('Cloudflare D1 error:')) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new Error('Cloudflare D1 query failed');
}

async function ensureD1Schema(env: PagesEnv): Promise<void> {
  if (!hasD1Config(env) || schemaReady) return;

  await queryD1(
    env,
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      provider TEXT NOT NULL DEFAULT 'email',
      password_hash TEXT,
      blood_type TEXT,
      phone TEXT,
      city TEXT,
      linked_donor_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    )`
  );

  await queryD1(
    env,
    `CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'avatar',
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`
  );

  await queryD1(
    env,
    `CREATE TABLE IF NOT EXISTS app_collections (
      collection_key TEXT PRIMARY KEY,
      json_data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );

  await queryD1(
    env,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL
    )`
  );

  schemaReady = true;
}

// =========================================================================
// COOKIES, CORS ORIGIN & HELPERS
// =========================================================================

function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') || '';
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      map[k] = decodeURIComponent(v);
    } catch {
      map[k] = v;
    }
  }
  return map;
}

function buildCookieHeader(
  name: string,
  value: string,
  opts: { maxAge?: number; path?: string }
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path || '/'}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
  ];
  if (typeof opts.maxAge === 'number') {
    parts.push(`Max-Age=${opts.maxAge}`);
  }
  return parts.join('; ');
}

function isAllowedOrigin(request: Request, env: PagesEnv): boolean {
  const originHeader = request.headers.get('origin');
  if (!originHeader) return false;
  try {
    const reqOrigin = new URL(request.url).origin;
    const parsedOrigin = new URL(originHeader).origin;
    if (parsedOrigin === reqOrigin) return true;
    if (DEFAULT_TRUSTED_ORIGINS.includes(parsedOrigin)) return true;
    if (env.APP_URL && env.APP_URL !== 'MY_APP_URL') {
      if (parsedOrigin === new URL(env.APP_URL).origin) return true;
    }
    if (env.ALLOWED_ORIGINS) {
      for (const item of env.ALLOWED_ORIGINS.split(',')) {
        if (item.trim() && parsedOrigin === new URL(item.trim()).origin) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function jsonResponse(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed.length > 520_000) return null;
  if (/^\/api\/media\/[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function verifyImageMagicBytes(
  bytes: Uint8Array,
  declaredMime: 'image/png' | 'image/jpeg' | 'image/webp'
): boolean {
  if (bytes.length < 12) return false;
  if (declaredMime === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (declaredMime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (declaredMime === 'image/webp') {
    return (
      textDecoder.decode(bytes.subarray(0, 4)) === 'RIFF' &&
      textDecoder.decode(bytes.subarray(8, 12)) === 'WEBP'
    );
  }
  return false;
}

function renderOAuthCallbackHtml(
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

function normalizeDonationDate(raw: unknown): string | null {
  const todayStr = new Date().toISOString().split('T')[0];
  if (raw === undefined || raw === null || raw === '') return todayStr;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  const tomorrowMs = Date.now() + 36 * 60 * 60 * 1000;
  if (parsed.getTime() > tomorrowMs) return null;
  return trimmed;
}

function sortAndApplyDonation(
  donor: Donor,
  record: {
    id: string;
    date: string;
    location: string;
    component: BloodComponent | 'Whole Blood';
    bags: number;
    note?: string;
  }
): void {
  const list = [record, ...(donor.donations || [])].sort((a, b) => b.date.localeCompare(a.date));
  donor.donations = list;
  donor.donationCount = Math.max((donor.donationCount || 0) + 1, list.length);
  donor.lastDonorDate = list[0]?.date || record.date;
}

function sanitizeSafeSiteUrl(raw: unknown, allowRelativePath = true): string | null {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (allowRelativePath && /^\/[a-zA-Z0-9._/?=&%-]{1,240}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeMetaCode(raw: unknown, maxLen = 140): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (!/^[a-zA-Z0-9._=-]+$/.test(trimmed)) return '';
  return trimmed;
}

function validateAndMergeSiteSettings(
  current: SiteSettings,
  input: Partial<Record<keyof SiteSettings, unknown>>
): { settings?: SiteSettings; error?: string } {
  const next: SiteSettings = { ...DEFAULT_SITE_SETTINGS, ...current };

  if (input.siteTitle !== undefined) {
    const val = typeof input.siteTitle === 'string' ? input.siteTitle.trim().slice(0, 120) : '';
    if (val.length < 3) return { error: 'Judul situs SEO minimal 3 karakter.' };
    next.siteTitle = val;
  }
  if (input.siteDescription !== undefined) {
    const val = typeof input.siteDescription === 'string' ? input.siteDescription.trim().slice(0, 320) : '';
    if (val.length < 10) return { error: 'Deskripsi meta SEO minimal 10 karakter.' };
    next.siteDescription = val;
  }
  if (input.siteKeywords !== undefined) {
    next.siteKeywords = typeof input.siteKeywords === 'string' ? input.siteKeywords.trim().slice(0, 320) : '';
  }
  if (input.organizationName !== undefined) {
    const val = typeof input.organizationName === 'string' ? input.organizationName.trim().slice(0, 80) : '';
    if (val.length < 2) return { error: 'Nama organisasi minimal 2 karakter.' };
    next.organizationName = val;
  }
  if (input.canonicalUrl !== undefined) {
    const url = sanitizeSafeSiteUrl(input.canonicalUrl, false);
    if (url === null) return { error: 'Canonical URL harus diawali https:// atau http://.' };
    next.canonicalUrl = url;
  }
  if (input.robots !== undefined) {
    if (
      input.robots === 'index, follow' ||
      input.robots === 'noindex, nofollow' ||
      input.robots === 'index, nofollow'
    ) {
      next.robots = input.robots;
    } else {
      return { error: 'Pilihan directive robots tidak valid.' };
    }
  }
  if (input.faviconUrl !== undefined) {
    const fav = sanitizeSafeSiteUrl(input.faviconUrl, true);
    if (fav === null) return { error: 'URL Favicon tidak valid.' };
    next.faviconUrl = fav || '/favicon.svg';
  }
  if (input.ogImageUrl !== undefined) {
    const og = sanitizeSafeSiteUrl(input.ogImageUrl, true);
    if (og === null) return { error: 'URL gambar OpenGraph tidak valid.' };
    next.ogImageUrl = og;
  }
  if (input.googleSiteVerification !== undefined) {
    const raw = typeof input.googleSiteVerification === 'string' ? input.googleSiteVerification.trim() : '';
    if (raw && !sanitizeMetaCode(raw)) {
      return { error: 'Kode verifikasi Google Search Console hanya boleh berisi huruf, angka, -, _, =' };
    }
    next.googleSiteVerification = raw;
  }
  if (input.bingSiteVerification !== undefined) {
    const raw = typeof input.bingSiteVerification === 'string' ? input.bingSiteVerification.trim() : '';
    if (raw && !sanitizeMetaCode(raw)) {
      return { error: 'Kode verifikasi Bing Webmaster tidak valid.' };
    }
    next.bingSiteVerification = raw;
  }
  if (input.yandexVerification !== undefined) {
    const raw = typeof input.yandexVerification === 'string' ? input.yandexVerification.trim() : '';
    if (raw && !sanitizeMetaCode(raw)) {
      return { error: 'Kode verifikasi Yandex Webmaster tidak valid.' };
    }
    next.yandexVerification = raw;
  }
  if (input.googleAnalyticsId !== undefined) {
    const raw = typeof input.googleAnalyticsId === 'string' ? input.googleAnalyticsId.trim().toUpperCase() : '';
    if (raw && !/^G-[A-Z0-9]{6,14}$/.test(raw)) {
      return { error: 'Format Google Analytics 4 ID harus seperti G-XXXXXXXXXX.' };
    }
    next.googleAnalyticsId = raw;
  }
  let explicitPubIdProvided = false;
  if (input.adsensePublisherId !== undefined) {
    explicitPubIdProvided = true;
    const raw = typeof input.adsensePublisherId === 'string' ? input.adsensePublisherId.trim() : '';
    if (raw) {
      const detected = extractAdsensePublisherId(raw);
      if (!detected) {
        return {
          error:
            'Kode AdSense tidak dikenali. Tempel Publisher ID (ca-pub-...), meta tag google-adsense-account, atau baris ads.txt yang valid.',
        };
      }
      next.adsensePublisherId = detected;
    } else {
      next.adsensePublisherId = '';
    }
  }
  if (input.adsTxtContent !== undefined) {
    const cleanAdsTxt = sanitizeAdsTxtContent(input.adsTxtContent);
    next.adsTxtContent = cleanAdsTxt;
    if (!next.adsensePublisherId && cleanAdsTxt) {
      const detectedFromTxt = extractAdsensePublisherId(cleanAdsTxt);
      if (detectedFromTxt) {
        next.adsensePublisherId = detectedFromTxt;
      }
    }
  }
  if (next.adsensePublisherId) {
    if (explicitPubIdProvided || !sanitizeAdsTxtContent(next.adsTxtContent)) {
      next.adsTxtContent = syncAdsTxtWithPublisherId(
        next.adsTxtContent || '',
        next.adsensePublisherId
      );
    }
  }
  if (input.adsenseEnabled !== undefined) {
    next.adsenseEnabled = Boolean(input.adsenseEnabled);
  }
  if (input.adsenseDemoMode !== undefined) {
    next.adsenseDemoMode = Boolean(input.adsenseDemoMode);
  }
  if (input.adsensePlacements !== undefined && typeof input.adsensePlacements === 'object') {
    next.adsensePlacements = resolveAdsensePlacements(
      input.adsensePlacements as Partial<Record<string, boolean>>
    );
  } else {
    next.adsensePlacements = resolveAdsensePlacements(next.adsensePlacements);
  }
  if (input.adsenseSlots !== undefined && typeof input.adsenseSlots === 'object') {
    next.adsenseSlots = resolveAdsenseSlots(
      input.adsenseSlots as Partial<Record<string, string>>
    );
  } else {
    next.adsenseSlots = resolveAdsenseSlots(next.adsenseSlots);
  }
  if (next.adsenseEnabled && !next.adsensePublisherId) {
    return { error: 'Masukkan Publisher ID AdSense (ca-pub-...) sebelum mengaktifkan Google AdSense.' };
  }
  if (input.showStockMonitor !== undefined) {
    next.showStockMonitor = Boolean(input.showStockMonitor);
  }
  if (input.inboundVerifyEmail !== undefined) {
    const raw = typeof input.inboundVerifyEmail === 'string' ? input.inboundVerifyEmail.trim() : '';
    if (raw) {
      const normalized = normalizeVerifyEmail(raw);
      if (!normalized) {
        return {
          error:
            'Alamat email verifikasi arah balik tidak valid (contoh: verifikasi@nadidonor.my.id).',
        };
      }
      next.inboundVerifyEmail = normalized;
    } else {
      next.inboundVerifyEmail = '';
    }
  }

  return { settings: next };
}

// =========================================================================
// D1 REPOSITORY FUNCTIONS
// =========================================================================

function mapUserRow(r: Record<string, unknown>): WorkerUser {
  const provider: AuthProvider = r['provider'] === 'google' ? 'google' : 'email';
  return {
    id: String(r['id']),
    name: String(r['name']),
    email: String(r['email']),
    avatarUrl: String(r['avatar_url'] || ''),
    role: r['role'] === 'admin' ? 'admin' : 'user',
    status: r['status'] === 'suspended' ? 'suspended' : 'active',
    provider,
    passwordHash: r['password_hash'] ? String(r['password_hash']) : undefined,
    bloodType: r['blood_type'] ? (String(r['blood_type']) as BloodType) : undefined,
    phone: r['phone'] ? String(r['phone']) : '',
    city: r['city'] ? String(r['city']) : '',
    linkedDonorId: r['linked_donor_id'] ? String(r['linked_donor_id']) : undefined,
    googleLinked: provider === 'google' || Boolean(r['password_hash']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
    lastLoginAt: String(r['last_login_at']),
  };
}

function toPublicUser(u: WorkerUser) {
  const { passwordHash, ...rest } = u;
  return {
    ...rest,
    donorAvailable: u.donorAvailable !== false,
    donorUnavailableReason: u.donorUnavailableReason || '',
    hideOnLeaderboard: Boolean(u.hideOnLeaderboard),
    googleLinked: Boolean(u.googleLinked || u.provider === 'google' || passwordHash),
    hasPassword: Boolean(passwordHash),
  };
}

function applyDonorPrefToUser(
  user: WorkerUser,
  prefs: Record<string, UserDonorPreference>
): WorkerUser {
  const pref = prefs[user.id];
  if (!pref) {
    return {
      ...user,
      donorAvailable: typeof user.donorAvailable === 'boolean' ? user.donorAvailable : true,
      donorUnavailableReason: user.donorUnavailableReason || '',
      hideOnLeaderboard: Boolean(user.hideOnLeaderboard),
    };
  }
  return {
    ...user,
    donorAvailable: pref.donorAvailable !== false,
    donorUnavailableReason: pref.donorUnavailableReason || '',
    hideOnLeaderboard: Boolean(pref.hideOnLeaderboard),
  };
}

async function listUsers(env: PagesEnv): Promise<WorkerUser[]> {
  const prefs = await getCollection<Record<string, UserDonorPreference>>(env, 'userDonorPrefs', {});
  if (!hasD1Config(env)) {
    return Array.from(memUsers.values())
      .map((u) => applyDonorPrefToUser(u, prefs))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  await ensureD1Schema(env);
  const rows = await queryD1(env, 'SELECT * FROM users ORDER BY created_at DESC');
  return rows.map((r) => applyDonorPrefToUser(mapUserRow(r), prefs));
}

async function getUserById(env: PagesEnv, id: string): Promise<WorkerUser | null> {
  const prefs = await getCollection<Record<string, UserDonorPreference>>(env, 'userDonorPrefs', {});
  if (!hasD1Config(env)) {
    const u = memUsers.get(id);
    return u ? applyDonorPrefToUser(u, prefs) : null;
  }
  await ensureD1Schema(env);
  const rows = await queryD1(env, 'SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return rows[0] ? applyDonorPrefToUser(mapUserRow(rows[0]), prefs) : null;
}

async function getUserByEmail(env: PagesEnv, email: string): Promise<WorkerUser | null> {
  const prefs = await getCollection<Record<string, UserDonorPreference>>(env, 'userDonorPrefs', {});
  const lower = email.trim().toLowerCase();
  if (!hasD1Config(env)) {
    for (const u of memUsers.values()) {
      if (u.email.toLowerCase() === lower) return applyDonorPrefToUser(u, prefs);
    }
    return null;
  }
  await ensureD1Schema(env);
  const rows = await queryD1(env, 'SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [
    email,
  ]);
  return rows[0] ? applyDonorPrefToUser(mapUserRow(rows[0]), prefs) : null;
}

async function upsertUser(env: PagesEnv, user: WorkerUser): Promise<void> {
  const prefs = await getCollection<Record<string, UserDonorPreference>>(env, 'userDonorPrefs', {});
  prefs[user.id] = {
    donorAvailable: user.donorAvailable !== false,
    donorUnavailableReason: user.donorUnavailableReason || '',
    hideOnLeaderboard: Boolean(user.hideOnLeaderboard),
  };
  await saveCollection(env, 'userDonorPrefs', prefs);

  if (!hasD1Config(env)) {
    memUsers.set(user.id, { ...user });
    return;
  }
  await ensureD1Schema(env);
  await queryD1(
    env,
    `INSERT INTO users (
      id, name, email, avatar_url, role, status, provider, password_hash,
      blood_type, phone, city, linked_donor_id, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      email = excluded.email,
      avatar_url = excluded.avatar_url,
      role = excluded.role,
      status = excluded.status,
      provider = excluded.provider,
      password_hash = excluded.password_hash,
      blood_type = excluded.blood_type,
      phone = excluded.phone,
      city = excluded.city,
      linked_donor_id = excluded.linked_donor_id,
      updated_at = excluded.updated_at,
      last_login_at = excluded.last_login_at`,
    [
      user.id,
      user.name,
      user.email,
      user.avatarUrl || '',
      user.role,
      user.status,
      user.provider,
      user.passwordHash ?? null,
      user.bloodType ?? null,
      user.phone ?? null,
      user.city ?? null,
      user.linkedDonorId ?? null,
      user.createdAt,
      user.updatedAt,
      user.lastLoginAt,
    ]
  );
}

async function deleteUserRecord(env: PagesEnv, id: string): Promise<void> {
  if (!hasD1Config(env)) {
    memUsers.delete(id);
    return;
  }
  await ensureD1Schema(env);
  await queryD1(env, 'DELETE FROM users WHERE id = ?', [id]);
}

async function getCollection<T>(env: PagesEnv, key: string, fallback: T): Promise<T> {
  if (!hasD1Config(env)) {
    if (!memCollections.has(key)) {
      memCollections.set(key, structuredClone(fallback));
    }
    return structuredClone(memCollections.get(key) as T);
  }
  await ensureD1Schema(env);
  const rows = await queryD1<{ json_data: string }>(
    env,
    'SELECT json_data FROM app_collections WHERE collection_key = ? LIMIT 1',
    [key]
  );
  if (!rows[0]) {
    const initial = structuredClone(fallback);
    // Use INSERT OR IGNORE so concurrent cold-starts after deploy can NEVER overwrite existing D1 data
    await queryD1(
      env,
      `INSERT OR IGNORE INTO app_collections (collection_key, json_data, updated_at)
       VALUES (?, ?, ?)`,
      [key, JSON.stringify(initial), new Date().toISOString()]
    );
    const verifyRows = await queryD1<{ json_data: string }>(
      env,
      'SELECT json_data FROM app_collections WHERE collection_key = ? LIMIT 1',
      [key]
    );
    if (verifyRows[0]) {
      try {
        return JSON.parse(verifyRows[0].json_data) as T;
      } catch {
        return initial;
      }
    }
    return initial;
  }
  try {
    return JSON.parse(rows[0].json_data) as T;
  } catch {
    return structuredClone(fallback);
  }
}

async function saveCollection(env: PagesEnv, key: string, data: unknown): Promise<void> {
  if (!hasD1Config(env)) {
    memCollections.set(key, structuredClone(data));
    return;
  }
  await ensureD1Schema(env);
  await queryD1(
    env,
    `INSERT INTO app_collections (collection_key, json_data, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(collection_key) DO UPDATE SET
       json_data = excluded.json_data,
       updated_at = excluded.updated_at`,
    [key, JSON.stringify(data), new Date().toISOString()]
  );
}

async function appendAuditLog(
  env: PagesEnv,
  actorId: string,
  actorName: string,
  action: string,
  detail: string
): Promise<void> {
  const entry: AuditLogEntry = {
    id: `LOG-${randomHex(4).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    actorId,
    actorName,
    action,
    detail,
  };
  if (!hasD1Config(env)) {
    memAuditLogs.unshift(entry);
    if (memAuditLogs.length > 150) memAuditLogs.length = 150;
    return;
  }
  await ensureD1Schema(env);
  await queryD1(
    env,
    `INSERT INTO audit_logs (id, timestamp, actor_id, actor_name, action, detail)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entry.id, entry.timestamp, entry.actorId, entry.actorName, entry.action, entry.detail]
  );
}

type SessionSnap = Omit<WorkerUser, 'passwordHash'>;

async function createSessionToken(user: WorkerUser, env: PagesEnv): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  if (hasD1Config(env)) {
    return signPayloadToken({ uid: user.id, exp }, env);
  }
  const { passwordHash: _pw, ...snap } = user;
  const compactAvatar =
    snap.avatarUrl && snap.avatarUrl.startsWith('data:') ? '' : (snap.avatarUrl || '');
  return signPayloadToken({ uid: user.id, exp, snap: { ...snap, avatarUrl: compactAvatar } }, env);
}

async function getAuthenticatedUser(request: Request, env: PagesEnv): Promise<WorkerUser | null> {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  const session = await verifyPayloadToken<{ uid?: string; exp?: number; snap?: SessionSnap }>(
    token,
    env
  );
  if (!session?.uid || !session.exp || session.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  let user = await getUserById(env, session.uid);
  if (!user && !hasD1Config(env) && session.snap && session.snap.id === session.uid) {
    user = { ...session.snap };
    memUsers.set(user.id, user);
  }
  if (!user || user.status === 'suspended') return null;
  return user;
}

async function verifyTurnstileToken(
  env: PagesEnv,
  token: string | undefined,
  remoteIp: string | null
): Promise<boolean> {
  const secret = (env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return true;
  if (!token) return false;
  try {
    const form = new URLSearchParams();
    form.append('secret', secret);
    form.append('response', token);
    if (remoteIp) form.append('remoteip', remoteIp);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = (await resp.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch {
    return false;
  }
}

// =========================================================================
// MAIN ROUTE DISPATCHER
// =========================================================================

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // Serve dynamic /ads.txt directly from saved SiteSettings (supports both GET & HEAD for crawlers)
  if ((method === 'GET' || method === 'HEAD') && pathname === '/ads.txt') {
    const saved = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
    const body = resolveAdsTxtContent({ ...DEFAULT_SITE_SETTINGS, ...saved });
    return new Response(method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  // Pass through all non-API & non-OAuth-callback requests to Cloudflare static assets
  // while injecting AdSense meta tag & script into HTML documents so crawlers see them immediately
  const isApi = pathname.startsWith('/api/');
  const isGoogleCallback =
    pathname === '/auth/callback/google' || pathname === '/auth/callback/google/';
  if (!isApi && !isGoogleCallback) {
    const isLikelyStaticAsset = /\.[a-z0-9]{1,8}$/i.test(pathname) && !/\.html?$/i.test(pathname);
    let assetRequest = request;
    if ((method === 'GET' || method === 'HEAD') && !isLikelyStaticAsset) {
      // Strip conditional headers so ASSETS always returns 200 HTML ready for dynamic meta/AdSense injection
      const cleanHeaders = new Headers(request.headers);
      cleanHeaders.delete('if-none-match');
      cleanHeaders.delete('if-modified-since');
      assetRequest = new Request(request.url, {
        method: 'GET',
        headers: cleanHeaders,
      });
    }
    const assetRes = await env.ASSETS.fetch(assetRequest);
    const contentType = assetRes.headers.get('content-type') || '';
    if ((method === 'GET' || method === 'HEAD') && contentType.includes('text/html')) {
      try {
        const saved = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
        const merged = { ...DEFAULT_SITE_SETTINGS, ...saved };
        const rawHtml = await assetRes.text();
        const patchedHtml = injectAdsenseIntoHtml(rawHtml, merged);
        const headers = new Headers(assetRes.headers);
        headers.delete('content-length');
        headers.delete('content-encoding');
        headers.delete('etag');
        headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
        return new Response(method === 'HEAD' ? null : patchedHtml, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
      } catch {
        return assetRes;
      }
    }
    return assetRes;
  }

  // Origin check for mutating API routes (server-to-server inbound email webhook uses Bearer secret auth instead)
  if (
    ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) &&
    pathname !== '/api/webhooks/inbound-email' &&
    !isAllowedOrigin(request, env)
  ) {
    return jsonResponse({ error: 'Permintaan ditolak: Origin tidak valid.' }, 403);
  }

  try {
    // ---------------------------------------------------------------------
    // AUTH CONFIG & STATUS
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/auth/config') {
      let hasAdmin = false;
      try {
        const users = await listUsers(env);
        hasAdmin = users.some((u) => u.role === 'admin');
      } catch {
        hasAdmin = false;
      }
      let siteSettings: SiteSettings = DEFAULT_SITE_SETTINGS;
      try {
        const saved = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
        siteSettings = { ...DEFAULT_SITE_SETTINGS, ...saved };
      } catch {
        siteSettings = DEFAULT_SITE_SETTINGS;
      }
      const inboundVerifyEmail = resolveInboundVerifyEmail(
        siteSettings.inboundVerifyEmail,
        env.INBOUND_VERIFY_EMAIL,
        siteSettings.canonicalUrl
      );
      const turnstileSiteKey = (
        env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY ||
        env.CLOUDFLARE_TURNSTILE_SITE_KEY ||
        ''
      ).trim();
      return jsonResponse({
        googleConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        d1Configured: hasD1Config(env),
        qrConfigured: Boolean((env.GARISKODE_API_KEY || '').trim()),
        turnstileSiteKey,
        turnstileEnforced: Boolean((env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '').trim()),
        hasAdmin,
        inboundVerifyEmail,
      });
    }

    if (method === 'GET' && pathname === '/api/auth/status') {
      const user = await getAuthenticatedUser(request, env);
      if (!user) return jsonResponse({ authenticated: false, user: null });
      return jsonResponse({ authenticated: true, user: toPublicUser(user) });
    }

    // ---------------------------------------------------------------------
    // GOOGLE OAUTH 2.0 (?purpose=login | link_register | password_reset)
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/auth/google/url') {
      const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
      const clientSecret = (env.GOOGLE_CLIENT_SECRET || '').trim();
      if (!clientId || !clientSecret) {
        return jsonResponse(
          { error: 'Layanan autentikasi Google belum aktif.' },
          500
        );
      }

      const rawPurpose = url.searchParams.get('purpose') || 'login';
      const purpose: OAuthPurpose =
        rawPurpose === 'link_register' || rawPurpose === 'password_reset' ? rawPurpose : 'login';

      const redirectUri = `${url.origin}/auth/callback/google`;
      const nonce = randomHex(32);
      const state = await signPayloadToken(
        {
          nonceHash: await sha256Hex(nonce),
          redirectUri,
          purpose,
          exp: Math.floor(Date.now() / 1000) + STATE_TTL_SEC,
        },
        env
      );

      const authParams = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        access_type: 'online',
        prompt: 'select_account',
        state,
      });

      const headers = new Headers();
      headers.append(
        'Set-Cookie',
        buildCookieHeader(STATE_COOKIE_NAME, nonce, {
          maxAge: STATE_TTL_SEC,
          path: '/auth/callback/google',
        })
      );

      return jsonResponse(
        { url: `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}` },
        200,
        headers
      );
    }

    if (method === 'GET' && isGoogleCallback) {
      const error = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      const stateToken = url.searchParams.get('state') || undefined;
      const cookies = parseCookies(request);
      const stateNonce = cookies[STATE_COOKIE_NAME];

      const clearStateCookie = buildCookieHeader(STATE_COOKIE_NAME, '', {
        maxAge: 0,
        path: '/auth/callback/google',
      });

      const verifiedState = await verifyPayloadToken<{
        nonceHash?: string;
        redirectUri?: string;
        purpose?: OAuthPurpose;
        exp?: number;
      }>(stateToken, env);

      const nonceMatches =
        Boolean(verifiedState?.nonceHash) &&
        Boolean(stateNonce) &&
        timingSafeEqualStr(verifiedState!.nonceHash!, await sha256Hex(stateNonce!));

      if (
        error ||
        !code ||
        !verifiedState?.redirectUri ||
        !verifiedState.exp ||
        verifiedState.exp < Math.floor(Date.now() / 1000) ||
        !nonceMatches
      ) {
        return new Response(renderOAuthCallbackHtml(false, error || 'Sesi autentikasi Google tidak valid.'), {
          status: 400,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Set-Cookie': clearStateCookie,
          },
        });
      }

      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: (env.GOOGLE_CLIENT_ID || '').trim(),
          client_secret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
          code,
          redirect_uri: verifiedState.redirectUri,
        }),
      });
      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        return new Response(renderOAuthCallbackHtml(false, 'Google token exchange failed'), {
          status: 500,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Set-Cookie': clearStateCookie,
          },
        });
      }

      const userInfoResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await userInfoResp.json().catch(() => ({}))) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!userInfoResp.ok || !profile.email) {
        return new Response(renderOAuthCallbackHtml(false, 'Gagal membaca profil akun Google'), {
          status: 500,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Set-Cookie': clearStateCookie,
          },
        });
      }

      const normalizedEmail = profile.email.trim().toLowerCase();
      const cleanAvatar = sanitizeAvatarUrl(profile.picture || '') || '';
      const purpose: OAuthPurpose =
        verifiedState.purpose === 'link_register' || verifiedState.purpose === 'password_reset'
          ? verifiedState.purpose
          : 'login';

      if (purpose === 'link_register') {
        if (!profile.email_verified) {
          return new Response(renderOAuthCallbackHtml(false, 'Email Google Anda belum terverifikasi.'), {
            status: 400,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearStateCookie },
          });
        }
        const existingUser = await getUserByEmail(env, normalizedEmail);
        if (existingUser) {
          return new Response(
            renderOAuthCallbackHtml(
              false,
              'Email Google tersebut sudah terdaftar. Silakan masuk akun atau reset kata sandi.'
            ),
            {
              status: 409,
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearStateCookie },
            }
          );
        }

        const intentToken = await signPayloadToken(
          {
            purpose: 'link_register',
            email: normalizedEmail,
            name: (profile.name || normalizedEmail.split('@')[0]).trim(),
            avatarUrl: cleanAvatar,
            exp: Math.floor(Date.now() / 1000) + STATE_TTL_SEC,
          },
          env
        );
        const headers = new Headers();
        headers.set('Content-Type', 'text/html; charset=utf-8');
        headers.append('Set-Cookie', clearStateCookie);
        headers.append(
          'Set-Cookie',
          buildCookieHeader(GOOGLE_INTENT_COOKIE_NAME, intentToken, {
            maxAge: STATE_TTL_SEC,
            path: '/api/auth',
          })
        );
        return new Response(
          renderOAuthCallbackHtml(true, undefined, {
            type: 'GOOGLE_LINK_READY',
            email: normalizedEmail,
            name: (profile.name || '').trim(),
            avatarUrl: cleanAvatar,
          }),
          { status: 200, headers }
        );
      }

      if (purpose === 'password_reset') {
        if (!profile.email_verified) {
          return new Response(renderOAuthCallbackHtml(false, 'Email Google Anda belum terverifikasi.'), {
            status: 400,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearStateCookie },
          });
        }
        const targetUser = await getUserByEmail(env, normalizedEmail);
        if (!targetUser) {
          return new Response(
            renderOAuthCallbackHtml(
              false,
              'Email Google tersebut belum terdaftar di NadiDonor. Silakan daftar akun baru.'
            ),
            {
              status: 404,
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearStateCookie },
            }
          );
        }
        if (targetUser.status === 'suspended') {
          return new Response(
            renderOAuthCallbackHtml(false, 'Akun Anda sedang dinonaktifkan oleh Admin.'),
            {
              status: 403,
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearStateCookie },
            }
          );
        }

        const pwTag = await sha256Hex(targetUser.passwordHash || '');
        const intentToken = await signPayloadToken(
          {
            purpose: 'password_reset',
            userId: targetUser.id,
            email: targetUser.email,
            pwTag,
            exp: Math.floor(Date.now() / 1000) + STATE_TTL_SEC,
          },
          env
        );
        const headers = new Headers();
        headers.set('Content-Type', 'text/html; charset=utf-8');
        headers.append('Set-Cookie', clearStateCookie);
        headers.append(
          'Set-Cookie',
          buildCookieHeader(GOOGLE_INTENT_COOKIE_NAME, intentToken, {
            maxAge: STATE_TTL_SEC,
            path: '/api/auth',
          })
        );
        return new Response(
          renderOAuthCallbackHtml(true, undefined, {
            type: 'GOOGLE_RESET_READY',
            email: targetUser.email,
          }),
          { status: 200, headers }
        );
      }

      const now = new Date().toISOString();
      const adminEmailEnv = env.ADMIN_EMAIL?.trim().toLowerCase();
      const shouldBeAdminByEnv = Boolean(
        adminEmailEnv && profile.email_verified && normalizedEmail === adminEmailEnv
      );

      let user = await getUserByEmail(env, normalizedEmail);
      if (user) {
        user.name = user.name || profile.name || normalizedEmail.split('@')[0];
        user.googleLinked = true;
        if (!user.avatarUrl && cleanAvatar) {
          user.avatarUrl = cleanAvatar;
        }
        if (shouldBeAdminByEnv) user.role = 'admin';
        user.lastLoginAt = now;
        user.updatedAt = now;
        await upsertUser(env, user);
        if (user.linkedDonorId && user.avatarUrl) {
          const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
          const linked = donors.find((d) => d.id === user!.linkedDonorId);
          if (linked && !linked.avatarUrl) {
            linked.avatarUrl = user.avatarUrl;
            await saveCollection(env, 'donors', donors);
          }
        }
        await appendAuditLog(env, user.id, user.name, 'OAUTH_LOGIN', 'Masuk via google');
      } else {
        const existing = await listUsers(env);
        const isFirstUser = existing.length === 0;
        user = {
          id: `USR-${randomHex(4).toUpperCase()}`,
          name: (profile.name || normalizedEmail.split('@')[0]).trim(),
          email: normalizedEmail,
          avatarUrl: cleanAvatar,
          role: shouldBeAdminByEnv || isFirstUser ? 'admin' : 'user',
          status: 'active',
          provider: 'google',
          googleLinked: true,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        await upsertUser(env, user);
        await appendAuditLog(
          env,
          user.id,
          user.name,
          'OAUTH_REGISTER',
          `Registrasi akun baru via google (${user.role})`
        );
      }

      if (user.status === 'suspended') {
        return new Response(
          renderOAuthCallbackHtml(false, 'Akun Anda sedang dinonaktifkan oleh Admin.'),
          {
            status: 403,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Set-Cookie': clearStateCookie,
            },
          }
        );
      }

      const sessionToken = await createSessionToken(user, env);
      const headers = new Headers();
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.append('Set-Cookie', clearStateCookie);
      headers.append(
        'Set-Cookie',
        buildCookieHeader(SESSION_COOKIE_NAME, sessionToken, { maxAge: SESSION_TTL_SEC, path: '/' })
      );
      return new Response(renderOAuthCallbackHtml(true), { status: 200, headers });
    }

    // ---------------------------------------------------------------------
    // EMAIL + PASSWORD AUTH (GOOGLE LINK OR INBOUND EMAIL VERIFICATION)
    // ---------------------------------------------------------------------
    if (method === 'POST' && pathname === '/api/auth/register') {
      const cookies = parseCookies(request);
      const clearIntentCookie = buildCookieHeader(GOOGLE_INTENT_COOKIE_NAME, '', {
        maxAge: 0,
        path: '/api/auth',
      });
      const clearChallengeCookie = buildCookieHeader(EMAIL_CHALLENGE_COOKIE_NAME, '', {
        maxAge: 0,
        path: '/api/auth',
      });

      const intent = await verifyPayloadToken<{
        purpose?: string;
        email?: string;
        name?: string;
        avatarUrl?: string;
        exp?: number;
      }>(cookies[GOOGLE_INTENT_COOKIE_NAME], env);

      const hasValidGoogleIntent = Boolean(
        intent &&
          intent.purpose === 'link_register' &&
          intent.email &&
          intent.exp &&
          intent.exp >= Math.floor(Date.now() / 1000)
      );

      let verifiedEmailChallenge: EmailVerificationChallenge | null = null;
      let activeChallenges: EmailVerificationChallenge[] = [];
      if (!hasValidGoogleIntent) {
        const challengeCookieId = cookies[EMAIL_CHALLENGE_COOKIE_NAME];
        const rawChallenges = await getCollection<EmailVerificationChallenge[]>(
          env,
          'emailChallenges',
          []
        );
        const nowMs = Date.now();
        activeChallenges = pruneEmailChallenges(rawChallenges, nowMs);
        const matched = challengeCookieId
          ? activeChallenges.find(
              (c) =>
                c.id === challengeCookieId &&
                c.purpose === 'register' &&
                c.status === 'verified' &&
                Date.parse(c.expiresAt) > nowMs
            )
          : undefined;
        if (matched) {
          verifiedEmailChallenge = matched;
        }
      }

      if (!hasValidGoogleIntent && !verifiedEmailChallenge) {
        const failHeaders = new Headers();
        failHeaders.append('Set-Cookie', clearIntentCookie);
        return jsonResponse(
          {
            error:
              'Wajib memverifikasi email melalui akun Google atau kirim email arah balik terlebih dahulu.',
          },
          400,
          failHeaders
        );
      }

      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const verifiedEmail = (
        (hasValidGoogleIntent ? intent?.email : verifiedEmailChallenge?.email) || ''
      )
        .trim()
        .toLowerCase();
      const name =
        typeof body['name'] === 'string' && body['name'].trim()
          ? body['name'].trim()
          : ((hasValidGoogleIntent ? intent?.name : '') || '').trim();
      const email = verifiedEmail;
      const password = typeof body['password'] === 'string' ? body['password'] : '';
      const turnstileToken =
        typeof body['turnstileToken'] === 'string' ? body['turnstileToken'] : undefined;

      if (
        typeof body['email'] === 'string' &&
        body['email'].trim() &&
        body['email'].trim().toLowerCase() !== email
      ) {
        return jsonResponse(
          { error: 'Alamat email harus sama persis dengan email yang sudah diverifikasi.' },
          400
        );
      }
      if (name.length < 2 || name.length > 80) {
        return jsonResponse({ error: 'Nama lengkap minimal 2 karakter (maks. 80).' }, 400);
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: 'Format email tidak valid.' }, 400);
      }
      if (password.length < 6 || password.length > 128) {
        return jsonResponse({ error: 'Kata sandi minimal 6 karakter.' }, 400);
      }

      const turnstileOk = await verifyTurnstileToken(
        env,
        turnstileToken,
        request.headers.get('cf-connecting-ip')
      );
      if (!turnstileOk) {
        return jsonResponse({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' }, 400);
      }

      const existingUser = await getUserByEmail(env, email);
      if (existingUser) {
        const conflictHeaders = new Headers();
        conflictHeaders.append('Set-Cookie', clearIntentCookie);
        conflictHeaders.append('Set-Cookie', clearChallengeCookie);
        return jsonResponse(
          { error: 'Email tersebut sudah terdaftar. Silakan masuk.' },
          409,
          conflictHeaders
        );
      }

      // Consume single-use inbound email challenge atomically before creating account
      if (verifiedEmailChallenge) {
        const remaining = activeChallenges.filter((c) => c.id !== verifiedEmailChallenge!.id);
        await saveCollection(env, 'emailChallenges', remaining);
      }

      const users = await listUsers(env);
      const now = new Date().toISOString();
      const bloodType =
        typeof body['bloodType'] === 'string' && BLOOD_TYPES.includes(body['bloodType'] as BloodType)
          ? (body['bloodType'] as BloodType)
          : 'O+';
      const adminEmailEnv = env.ADMIN_EMAIL?.trim().toLowerCase();
      const shouldBeAdminByEnv = Boolean(adminEmailEnv && email === adminEmailEnv);
      const isFirstUser = users.length === 0;

      const newUser: WorkerUser = {
        id: `USR-${randomHex(4).toUpperCase()}`,
        name,
        email,
        avatarUrl: hasValidGoogleIntent ? intent?.avatarUrl || '' : '',
        role: shouldBeAdminByEnv || isFirstUser ? 'admin' : 'user',
        status: 'active',
        provider: 'email',
        googleLinked: hasValidGoogleIntent,
        passwordHash: await hashPassword(password),
        bloodType,
        city:
          typeof body['city'] === 'string' && body['city'].trim()
            ? body['city'].trim().slice(0, 80)
            : 'Kab. Landak',
        phone: typeof body['phone'] === 'string' ? body['phone'].trim().slice(0, 24) : '',
        donorAvailable: typeof body['donorAvailable'] === 'boolean' ? body['donorAvailable'] : true,
        donorUnavailableReason:
          typeof body['donorUnavailableReason'] === 'string'
            ? body['donorUnavailableReason'].trim().slice(0, 160)
            : '',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      const claimDonorId = typeof body['claimDonorId'] === 'string' ? body['claimDonorId'].trim() : '';
      let claimedDonor: Donor | null = null;
      let claimNotice = '';
      if (claimDonorId) {
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const targetDonor = donors.find((d) => d.id === claimDonorId);
        const alreadyLinked = Boolean(
          targetDonor &&
            (targetDonor.ownerUserId || users.some((u) => u.linkedDonorId === targetDonor.id))
        );
        if (targetDonor && !alreadyLinked) {
          targetDonor.ownerUserId = newUser.id;
          targetDonor.avatarUrl = targetDonor.avatarUrl || newUser.avatarUrl || '';
          targetDonor.phoneOnlyRegistration = false;
          newUser.linkedDonorId = targetDonor.id;
          newUser.phone = targetDonor.phone || newUser.phone;
          newUser.bloodType = targetDonor.bloodType || newUser.bloodType;
          newUser.city = targetDonor.city || newUser.city;
          claimedDonor = targetDonor;
          await saveCollection(env, 'donors', donors);
        } else {
          claimNotice = 'Kartu pendonor tersebut sudah dimiliki oleh akun lain atau tidak ditemukan.';
        }
      }

      await upsertUser(env, newUser);
      await appendAuditLog(
        env,
        newUser.id,
        newUser.name,
        'USER_REGISTER',
        `Pendaftaran akun baru dengan sandi & ${
          hasValidGoogleIntent ? 'tautan Google' : 'verifikasi email arah balik'
        } (${newUser.role})${claimedDonor ? ` + klaim kartu ${claimedDonor.id}` : ''}`
      );

      const sessionToken = await createSessionToken(newUser, env);
      const headers = new Headers();
      headers.append('Set-Cookie', clearIntentCookie);
      headers.append('Set-Cookie', clearChallengeCookie);
      headers.append(
        'Set-Cookie',
        buildCookieHeader(SESSION_COOKIE_NAME, sessionToken, {
          maxAge: SESSION_TTL_SEC,
          path: '/',
        })
      );
      return jsonResponse(
        {
          user: toPublicUser(newUser),
          claimedDonor,
          claimNotice: claimNotice || undefined,
        },
        201,
        headers
      );
    }

    if (method === 'POST' && pathname === '/api/auth/reset-password-google') {
      const cookies = parseCookies(request);
      const clearIntentCookie = buildCookieHeader(GOOGLE_INTENT_COOKIE_NAME, '', {
        maxAge: 0,
        path: '/api/auth',
      });

      const intent = await verifyPayloadToken<{
        purpose?: string;
        userId?: string;
        email?: string;
        pwTag?: string;
        exp?: number;
      }>(cookies[GOOGLE_INTENT_COOKIE_NAME], env);

      if (
        !intent ||
        intent.purpose !== 'password_reset' ||
        !intent.email ||
        !intent.exp ||
        intent.exp < Math.floor(Date.now() / 1000)
      ) {
        return jsonResponse(
          {
            error:
              'Verifikasi akun Google untuk reset sandi telah kedaluwarsa. Silakan ulangi verifikasi Google.',
          },
          401,
          { 'Set-Cookie': clearIntentCookie }
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        newPassword?: unknown;
        turnstileToken?: unknown;
      };
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const turnstileToken =
        typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

      if (newPassword.length < 6 || newPassword.length > 128) {
        return jsonResponse({ error: 'Kata sandi baru minimal 6 karakter.' }, 400);
      }

      const turnstileOk = await verifyTurnstileToken(
        env,
        turnstileToken,
        request.headers.get('cf-connecting-ip')
      );
      if (!turnstileOk) {
        return jsonResponse({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' }, 400);
      }

      const user =
        (intent.userId ? await getUserById(env, intent.userId) : null) ||
        (await getUserByEmail(env, intent.email));
      if (!user) {
        return jsonResponse({ error: 'Akun pengguna tidak ditemukan.' }, 404, {
          'Set-Cookie': clearIntentCookie,
        });
      }
      if (user.status === 'suspended') {
        return jsonResponse({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' }, 403, {
          'Set-Cookie': clearIntentCookie,
        });
      }

      const currentTag = await sha256Hex(user.passwordHash || '');
      if (!intent.pwTag || !timingSafeEqualStr(intent.pwTag, currentTag)) {
        return jsonResponse(
          { error: 'Token reset sandi sudah pernah digunakan. Silakan verifikasi Google ulang.' },
          401,
          { 'Set-Cookie': clearIntentCookie }
        );
      }

      const now = new Date().toISOString();
      user.passwordHash = await hashPassword(newPassword);
      user.googleLinked = true;
      user.updatedAt = now;
      user.lastLoginAt = now;
      await upsertUser(env, user);
      await appendAuditLog(
        env,
        user.id,
        user.name,
        'PASSWORD_RESET_GOOGLE',
        `Reset kata sandi melalui verifikasi Google (${user.email})`
      );

      const sessionToken = await createSessionToken(user, env);
      const headers = new Headers();
      headers.append('Set-Cookie', clearIntentCookie);
      headers.append(
        'Set-Cookie',
        buildCookieHeader(SESSION_COOKIE_NAME, sessionToken, {
          maxAge: SESSION_TTL_SEC,
          path: '/',
        })
      );
      return jsonResponse({ user: toPublicUser(user) }, 200, headers);
    }

    // ---------------------------------------------------------------------
    // INBOUND ("REVERSE") EMAIL VERIFICATION & EMAIL PASSWORD RESET
    // ---------------------------------------------------------------------
    if (method === 'POST' && pathname === '/api/auth/email-challenge/start') {
      const body = (await request.json().catch(() => ({}))) as {
        email?: unknown;
        purpose?: unknown;
      };
      const email = normalizeVerifyEmail(body.email);
      const purpose: EmailChallengePurpose =
        body.purpose === 'reset_password' ? 'reset_password' : 'register';

      if (!email) {
        return jsonResponse({ error: 'Masukkan alamat email yang valid.' }, 400);
      }

      const existingUser = await getUserByEmail(env, email);
      if (purpose === 'register' && existingUser) {
        return jsonResponse(
          {
            error:
              'Email tersebut sudah terdaftar. Silakan masuk atau gunakan fitur Lupa Kata Sandi.',
          },
          409
        );
      }
      if (purpose === 'reset_password') {
        if (!existingUser) {
          return jsonResponse({ error: 'Email tersebut belum terdaftar di NadiDonor.' }, 404);
        }
        if (existingUser.status === 'suspended') {
          return jsonResponse({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' }, 403);
        }
      }

      const nowMs = Date.now();
      const rawChallenges = await getCollection<EmailVerificationChallenge[]>(
        env,
        'emailChallenges',
        []
      );
      const activeChallenges = pruneEmailChallenges(rawChallenges, nowMs).filter(
        (c) => !(c.email === email && c.purpose === purpose && c.status === 'pending')
      );

      const challenge: EmailVerificationChallenge = {
        id: generateChallengeId(),
        code: generateEmailVerificationCode(),
        email,
        purpose,
        status: 'pending',
        createdAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + EMAIL_CHALLENGE_TTL_MS).toISOString(),
      };

      await saveCollection(env, 'emailChallenges', [challenge, ...activeChallenges].slice(0, 150));

      const savedSettings = await getCollection<SiteSettings>(
        env,
        'siteSettings',
        DEFAULT_SITE_SETTINGS
      );
      const recipientEmail = resolveInboundVerifyEmail(
        savedSettings.inboundVerifyEmail,
        env.INBOUND_VERIFY_EMAIL,
        savedSettings.canonicalUrl
      );

      const headers = new Headers();
      headers.append(
        'Set-Cookie',
        buildCookieHeader(EMAIL_CHALLENGE_COOKIE_NAME, challenge.id, {
          maxAge: Math.floor(EMAIL_CHALLENGE_TTL_MS / 1000),
          path: '/api/auth',
        })
      );

      return jsonResponse(
        {
          challengeId: challenge.id,
          code: challenge.code,
          email: challenge.email,
          purpose: challenge.purpose,
          recipientEmail,
          expiresAt: challenge.expiresAt,
        },
        201,
        headers
      );
    }

    if (method === 'GET' && pathname === '/api/auth/email-challenge/status') {
      const cookies = parseCookies(request);
      const cookieId = cookies[EMAIL_CHALLENGE_COOKIE_NAME];
      const queryId = (url.searchParams.get('id') || '').trim();

      if (!cookieId || (queryId && queryId !== cookieId)) {
        return jsonResponse({ status: 'expired' });
      }

      const nowMs = Date.now();
      const rawChallenges = await getCollection<EmailVerificationChallenge[]>(
        env,
        'emailChallenges',
        []
      );
      const activeChallenges = pruneEmailChallenges(rawChallenges, nowMs);
      const challenge = activeChallenges.find((c) => c.id === cookieId);

      if (!challenge || Date.parse(challenge.expiresAt) <= nowMs) {
        return jsonResponse({ status: 'expired' });
      }

      return jsonResponse({
        status: challenge.status,
        email: challenge.email,
        purpose: challenge.purpose,
        expiresAt: challenge.expiresAt,
        verifiedAt: challenge.verifiedAt || null,
      });
    }

    if (method === 'POST' && pathname === '/api/auth/reset-password-email') {
      const cookies = parseCookies(request);
      const clearChallengeCookie = buildCookieHeader(EMAIL_CHALLENGE_COOKIE_NAME, '', {
        maxAge: 0,
        path: '/api/auth',
      });
      const challengeCookieId = cookies[EMAIL_CHALLENGE_COOKIE_NAME];

      if (!challengeCookieId) {
        return jsonResponse(
          {
            error:
              'Sesi verifikasi email tidak ditemukan atau kedaluwarsa. Silakan ulangi verifikasi email.',
          },
          401,
          { 'Set-Cookie': clearChallengeCookie }
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        newPassword?: unknown;
        turnstileToken?: unknown;
      };
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const turnstileToken =
        typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

      if (newPassword.length < 6 || newPassword.length > 128) {
        return jsonResponse({ error: 'Kata sandi baru minimal 6 karakter.' }, 400);
      }

      const turnstileOk = await verifyTurnstileToken(
        env,
        turnstileToken,
        request.headers.get('cf-connecting-ip')
      );
      if (!turnstileOk) {
        return jsonResponse({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' }, 400);
      }

      const nowMs = Date.now();
      const rawChallenges = await getCollection<EmailVerificationChallenge[]>(
        env,
        'emailChallenges',
        []
      );
      const activeChallenges = pruneEmailChallenges(rawChallenges, nowMs);
      const matched = activeChallenges.find(
        (c) =>
          c.id === challengeCookieId &&
          c.purpose === 'reset_password' &&
          c.status === 'verified' &&
          Date.parse(c.expiresAt) > nowMs
      );

      if (!matched) {
        return jsonResponse(
          {
            error:
              'Verifikasi email belum diterima atau sudah kedaluwarsa. Silakan kirim ulang email verifikasi.',
          },
          401,
          { 'Set-Cookie': clearChallengeCookie }
        );
      }

      // Atomically consume single-use challenge
      await saveCollection(
        env,
        'emailChallenges',
        activeChallenges.filter((c) => c.id !== matched.id)
      );

      const user = await getUserByEmail(env, matched.email);
      if (!user) {
        return jsonResponse({ error: 'Akun pengguna tidak ditemukan.' }, 404, {
          'Set-Cookie': clearChallengeCookie,
        });
      }
      if (user.status === 'suspended') {
        return jsonResponse({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' }, 403, {
          'Set-Cookie': clearChallengeCookie,
        });
      }

      const now = new Date().toISOString();
      user.passwordHash = await hashPassword(newPassword);
      user.updatedAt = now;
      user.lastLoginAt = now;
      await upsertUser(env, user);
      await appendAuditLog(
        env,
        user.id,
        user.name,
        'PASSWORD_RESET_EMAIL',
        `Reset kata sandi melalui verifikasi email arah balik (${user.email})`
      );

      const sessionToken = await createSessionToken(user, env);
      const headers = new Headers();
      headers.append('Set-Cookie', clearChallengeCookie);
      headers.append(
        'Set-Cookie',
        buildCookieHeader(SESSION_COOKIE_NAME, sessionToken, {
          maxAge: SESSION_TTL_SEC,
          path: '/',
        })
      );
      return jsonResponse({ user: toPublicUser(user) }, 200, headers);
    }

    if (method === 'POST' && pathname === '/api/webhooks/inbound-email') {
      const configuredSecret = (env.INBOUND_EMAIL_WEBHOOK_SECRET || '').trim();
      if (!configuredSecret) {
        return jsonResponse({ error: 'Webhook email belum dikonfigurasi.' }, 503);
      }

      const authHeader = request.headers.get('authorization') || '';
      const providedSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!providedSecret || !timingSafeEqualStr(providedSecret, configuredSecret)) {
        return jsonResponse({ error: 'Token webhook tidak valid.' }, 401);
      }

      const body = (await request.json().catch(() => ({}))) as {
        from?: unknown;
        subject?: unknown;
        text?: unknown;
        html?: unknown;
      };
      const senderEmail = extractBareEmailAddress(typeof body.from === 'string' ? body.from : '');
      if (!senderEmail) {
        return jsonResponse({ error: 'Alamat pengirim tidak valid.' }, 400);
      }

      const combinedText = [
        typeof body.subject === 'string' ? body.subject : '',
        typeof body.text === 'string' ? body.text : '',
        typeof body.html === 'string' ? body.html : '',
      ]
        .join('\n')
        .slice(0, 65536)
        .replace(/=\r?\n/g, '');

      const matched = await verifyInboundEmailCodeForSender(env, senderEmail, combinedText);
      return jsonResponse({ ok: true, matched });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
      const password = typeof body['password'] === 'string' ? body['password'] : '';
      const turnstileToken =
        typeof body['turnstileToken'] === 'string' ? body['turnstileToken'] : undefined;

      if (!email || !password) {
        return jsonResponse({ error: 'Email dan kata sandi wajib diisi.' }, 400);
      }

      const turnstileOk = await verifyTurnstileToken(
        env,
        turnstileToken,
        request.headers.get('cf-connecting-ip')
      );
      if (!turnstileOk) {
        return jsonResponse(
          { error: 'Verifikasi keamanan gagal atau belum diselesaikan.' },
          400
        );
      }

      const user = await getUserByEmail(env, email);
      if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
        return jsonResponse({ error: 'Email atau kata sandi salah.' }, 401);
      }
      if (user.status === 'suspended') {
        return jsonResponse({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' }, 403);
      }

      user.lastLoginAt = new Date().toISOString();
      await upsertUser(env, user);
      await appendAuditLog(env, user.id, user.name, 'USER_LOGIN', 'Masuk dengan Email & Kata Sandi');

      const sessionToken = await createSessionToken(user, env);
      return jsonResponse({ user: toPublicUser(user) }, 200, {
        'Set-Cookie': buildCookieHeader(SESSION_COOKIE_NAME, sessionToken, {
          maxAge: SESSION_TTL_SEC,
          path: '/',
        }),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      return jsonResponse({ ok: true }, 200, {
        'Set-Cookie': buildCookieHeader(SESSION_COOKIE_NAME, '', { maxAge: 0, path: '/' }),
      });
    }

    // ---------------------------------------------------------------------
    // GARISKODE QR PROXY
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/qr') {
      const apiKey = (env.GARISKODE_API_KEY || '').trim();
      if (!apiKey) {
        return jsonResponse(
          { error: 'GARISKODE_API_KEY belum dikonfigurasi di Cloudflare Pages.' },
          503
        );
      }
      const rawData = (url.searchParams.get('data') || '').trim();
      if (!rawData || rawData.length > 500) {
        return jsonResponse({ error: 'Parameter data QR wajib diisi (maks. 500 karakter).' }, 400);
      }
      const parsedSize = Number(url.searchParams.get('size'));
      const size = Number.isFinite(parsedSize)
        ? Math.max(100, Math.min(600, Math.round(parsedSize)))
        : 300;
      const parsedMargin = Number(url.searchParams.get('margin'));
      const margin = Number.isFinite(parsedMargin)
        ? Math.max(0, Math.min(20, Math.round(parsedMargin)))
        : 4;

      const cacheKey = `${size}:${margin}:${rawData}`;
      const now = Date.now();
      const cached = qrCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        return new Response(cached.bytes, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }

      const upstreamUrl = new URL('https://gariskode.my.id/api/qr');
      upstreamUrl.searchParams.set('data', rawData);
      upstreamUrl.searchParams.set('size', String(size));
      upstreamUrl.searchParams.set('margin', String(margin));
      upstreamUrl.searchParams.set('format', 'png');
      upstreamUrl.searchParams.set('key', apiKey);

      const upstream = await fetch(upstreamUrl.toString());
      const ct = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !ct.toLowerCase().startsWith('image/')) {
        return jsonResponse({ error: 'Gagal menghasilkan QR code dari GarisKode API.' }, 502);
      }
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      if (qrCache.size >= 200) {
        const oldest = qrCache.keys().next().value;
        if (oldest) qrCache.delete(oldest);
      }
      qrCache.set(cacheKey, { bytes, expiresAt: now + 3600 * 1000 });
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // ---------------------------------------------------------------------
    // MEDIA UPLOAD / GET / DELETE (D1 OR ISOLATE FALLBACK)
    // ---------------------------------------------------------------------
    if (method === 'POST' && pathname === '/api/media/upload') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);

      const body = (await request.json().catch(() => ({}))) as {
        dataUrl?: unknown;
        filename?: unknown;
        purpose?: unknown;
      };
      if (typeof body.dataUrl !== 'string') {
        return jsonResponse({ error: 'Data gambar wajib dikirim.' }, 400);
      }
      const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
        body.dataUrl.trim()
      );
      if (!match) {
        return jsonResponse({ error: 'Format gambar harus PNG, JPEG, atau WEBP (base64).' }, 400);
      }
      const rawMime = match[1].toLowerCase();
      const mimeType: 'image/png' | 'image/jpeg' | 'image/webp' =
        rawMime === 'image/jpg'
          ? 'image/jpeg'
          : (rawMime as 'image/png' | 'image/jpeg' | 'image/webp');
      const bytes = base64ToBytes(match[2]);
      if (bytes.length === 0 || bytes.length > 512 * 1024) {
        return jsonResponse({ error: 'Ukuran gambar maksimal 512 KB setelah kompresi.' }, 400);
      }
      if (!verifyImageMagicBytes(bytes, mimeType)) {
        return jsonResponse({ error: 'Header berkas gambar tidak cocok dengan tipe file.' }, 400);
      }

      const purpose: MediaPurpose =
        body.purpose === 'request_doc' ||
        body.purpose === 'chat_photo' ||
        body.purpose === 'general'
          ? body.purpose
          : 'avatar';
      const safeFilename =
        typeof body.filename === 'string' && body.filename.trim()
          ? body.filename.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
          : `${purpose}_${Date.now()}.${mimeType.split('/')[1]}`;

      const id = `MED-${randomHex(6).toUpperCase()}`;
      const createdAt = new Date().toISOString();
      const row: MediaAssetRow = {
        id,
        owner_user_id: currentUser.id,
        purpose,
        filename: safeFilename,
        mime_type: mimeType,
        byte_size: bytes.length,
        data_base64: bytesToBase64(bytes),
        created_at: createdAt,
      };

      if (hasD1Config(env)) {
        await ensureD1Schema(env);
        await queryD1(
          env,
          `INSERT INTO media_assets (id, owner_user_id, purpose, filename, mime_type, byte_size, data_base64, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            row.id,
            row.owner_user_id,
            row.purpose,
            row.filename,
            row.mime_type,
            row.byte_size,
            row.data_base64,
            row.created_at,
          ]
        );
      } else {
        memMedia.set(id, row);
      }

      const storageMode = hasD1Config(env) ? 'cloudflare-d1' : 'local-file';
      await appendAuditLog(
        env,
        currentUser.id,
        currentUser.name,
        'MEDIA_UPLOAD',
        `Unggah ${purpose} (${Math.round(bytes.length / 1024)} KB)`
      );
      return jsonResponse(
        {
          id,
          url: `/api/media/${id}`,
          mimeType,
          byteSize: bytes.length,
          storage: storageMode,
        },
        201
      );
    }

    if (pathname.startsWith('/api/media/')) {
      const mediaId = pathname.slice('/api/media/'.length);
      if (!mediaId || mediaId.includes('/')) {
        return jsonResponse({ error: 'ID media tidak valid.' }, 400);
      }

      if (method === 'GET') {
        let asset: MediaAssetRow | undefined;
        if (hasD1Config(env)) {
          await ensureD1Schema(env);
          const rows = await queryD1<MediaAssetRow>(
            env,
            'SELECT * FROM media_assets WHERE id = ? LIMIT 1',
            [mediaId]
          );
          asset = rows[0];
        } else {
          asset = memMedia.get(mediaId);
        }
        if (!asset) return jsonResponse({ error: 'Media tidak ditemukan.' }, 404);
        const bytes = base64ToBytes(asset.data_base64);
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': asset.mime_type,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      if (method === 'DELETE') {
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
        let asset: { id: string; owner_user_id: string } | undefined;
        if (hasD1Config(env)) {
          await ensureD1Schema(env);
          const rows = await queryD1<MediaAssetRow>(
            env,
            'SELECT id, owner_user_id FROM media_assets WHERE id = ? LIMIT 1',
            [mediaId]
          );
          asset = rows[0];
        } else {
          asset = memMedia.get(mediaId);
        }
        if (!asset) return jsonResponse({ error: 'Media tidak ditemukan.' }, 404);
        if (currentUser.role !== 'admin' && asset.owner_user_id !== currentUser.id) {
          return jsonResponse({ error: 'Anda tidak memiliki izin menghapus media ini.' }, 403);
        }
        if (hasD1Config(env)) {
          await queryD1(env, 'DELETE FROM media_assets WHERE id = ?', [mediaId]);
        } else {
          memMedia.delete(mediaId);
        }
        await appendAuditLog(env, currentUser.id, currentUser.name, 'MEDIA_DELETE', `Hapus media ${mediaId}`);
        return jsonResponse({ ok: true });
      }
    }

    // ---------------------------------------------------------------------
    // USER PROFILE & ADMIN CLAIM
    // ---------------------------------------------------------------------
    if (method === 'PATCH' && pathname === '/api/user/profile') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);

      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      if (body['name'] !== undefined) {
        if (
          typeof body['name'] !== 'string' ||
          body['name'].trim().length < 2 ||
          body['name'].trim().length > 80
        ) {
          return jsonResponse({ error: 'Nama tampilan harus 2-80 karakter.' }, 400);
        }
        currentUser.name = body['name'].trim();
      }
      if (body['avatarUrl'] !== undefined) {
        const cleanAvatar = sanitizeAvatarUrl(body['avatarUrl']);
        if (cleanAvatar === null) {
          return jsonResponse(
            { error: 'Format foto profil tidak valid. Unggah foto PNG/JPEG/WEBP atau tautan HTTPS.' },
            400
          );
        }
        currentUser.avatarUrl = cleanAvatar;
      }
      if (typeof body['phone'] === 'string') currentUser.phone = body['phone'].trim().slice(0, 24);
      if (typeof body['city'] === 'string') currentUser.city = body['city'].trim().slice(0, 80);
      if (
        typeof body['bloodType'] === 'string' &&
        BLOOD_TYPES.includes(body['bloodType'] as BloodType)
      ) {
        currentUser.bloodType = body['bloodType'] as BloodType;
      }
      if (typeof body['donorAvailable'] === 'boolean') {
        currentUser.donorAvailable = body['donorAvailable'];
      }
      if (typeof body['donorUnavailableReason'] === 'string') {
        currentUser.donorUnavailableReason = body['donorUnavailableReason'].trim().slice(0, 160);
      }
      if (typeof body['hideOnLeaderboard'] === 'boolean') {
        currentUser.hideOnLeaderboard = body['hideOnLeaderboard'];
      }

      currentUser.updatedAt = new Date().toISOString();
      await upsertUser(env, currentUser);

      // Sinkronkan perubahan profil ke Kartu Pendonor Digital milik pengguna
      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const linked = donors.find(
        (d) => d.id === currentUser.linkedDonorId || d.ownerUserId === currentUser.id
      );
      if (linked) {
        linked.ownerUserId = currentUser.id;
        if (currentUser.name) linked.name = currentUser.name;
        if (currentUser.city) linked.city = currentUser.city;
        if (currentUser.bloodType) linked.bloodType = currentUser.bloodType;
        if (currentUser.phone !== undefined) linked.phone = currentUser.phone;
        if (currentUser.avatarUrl !== undefined) linked.avatarUrl = currentUser.avatarUrl;
        if (typeof currentUser.donorAvailable === 'boolean') {
          linked.donorAvailable = currentUser.donorAvailable;
        }
        if (currentUser.donorUnavailableReason !== undefined) {
          linked.donorUnavailableReason = currentUser.donorUnavailableReason;
        }
        if (typeof currentUser.hideOnLeaderboard === 'boolean') {
          linked.hideOnLeaderboard = currentUser.hideOnLeaderboard;
        }
        await saveCollection(env, 'donors', donors);
      }

      await appendAuditLog(
        env,
        currentUser.id,
        currentUser.name,
        'PROFILE_UPDATE',
        `Memperbarui profil & status donor (${currentUser.donorAvailable === false ? 'Nonaktif / Tidak Bisa Donor' : 'Aktif'})`
      );
      return jsonResponse({ user: toPublicUser(currentUser) });
    }

    // ---------------------------------------------------------------------
    // PLATFORM DATA ROUTES (SITE SETTINGS, DONORS, REQUESTS, BOOKINGS, STOCK)
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/site-settings') {
      const saved = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
      return jsonResponse({ siteSettings: { ...DEFAULT_SITE_SETTINGS, ...saved } });
    }

    if (method === 'GET' && pathname === '/api/data') {
      const currentUser = await getAuthenticatedUser(request, env);
      const isAdmin = currentUser?.role === 'admin';
      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
      const bookings = await getCollection<BookingTicket[]>(env, 'bookings', []);
      const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
      const stockData = await getCollection<BloodStockItem[]>(env, 'stockData', DEFAULT_STOCK_DATA);
      const savedSettings = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
      const savedDonationSettings = await getCollection<DonationSettings>(
        env,
        'donationSettings',
        DEFAULT_DONATION_SETTINGS
      );
      const allUsers = await listUsers(env);

      const safeDonors = donors.map((d) => {
        const owner = allUsers.find((u) => u.linkedDonorId === d.id || u.id === d.ownerUserId);
        const creator = d.createdByUserId
          ? allUsers.find((u) => u.id === d.createdByUserId)
          : undefined;
        const resolvedAvailable =
          typeof d.donorAvailable === 'boolean'
            ? d.donorAvailable
            : owner
              ? owner.donorAvailable !== false
              : true;
        const isPhoneOnly =
          typeof d.phoneOnlyRegistration === 'boolean'
            ? d.phoneOnlyRegistration
            : Boolean(d.createdByUserId && !d.ownerUserId && !d.nik && !d.dob && !(d.weight > 0));
        return {
          ...d,
          donorAvailable: resolvedAvailable,
          donorUnavailableReason: d.donorUnavailableReason || owner?.donorUnavailableReason || '',
          hideOnLeaderboard:
            typeof d.hideOnLeaderboard === 'boolean'
              ? d.hideOnLeaderboard
              : Boolean(owner?.hideOnLeaderboard),
          avatarUrl: d.avatarUrl || owner?.avatarUrl || '',
          ownerUserId: d.ownerUserId || owner?.id,
          createdByUserName: creator?.name || d.createdByUserName || '',
          phoneOnlyRegistration: isPhoneOnly,
          nik: isAdmin ? d.nik : d.nik ? `${d.nik.slice(0, 6)}000000${d.nik.slice(-4)}` : '',
        };
      });
      const savedChatSettings = await getCollection<ChatSettings>(
        env,
        'chatSettings',
        DEFAULT_CHAT_SETTINGS
      );
      return jsonResponse({
        donors: safeDonors,
        requests,
        bookings,
        events,
        stockData,
        siteSettings: { ...DEFAULT_SITE_SETTINGS, ...savedSettings },
        donationSettings: {
          ...DEFAULT_DONATION_SETTINGS,
          ...savedDonationSettings,
          accounts: Array.isArray(savedDonationSettings.accounts) ? savedDonationSettings.accounts : [],
        },
        chatSettings: { ...DEFAULT_CHAT_SETTINGS, ...savedChatSettings },
      });
    }

    // ---------------------------------------------------------------------
    // DIRECT CHAT & WHATSAPP TEMPLATE ROUTES
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/chat/settings') {
      const savedChatSettings = await getCollection<ChatSettings>(
        env,
        'chatSettings',
        DEFAULT_CHAT_SETTINGS
      );
      return jsonResponse({ chatSettings: { ...DEFAULT_CHAT_SETTINGS, ...savedChatSettings } });
    }

    if (pathname.startsWith('/api/chat/conversations')) {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) {
        return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      }

      const sanitizeChatText = (raw: unknown): string =>
        String(raw ?? '')
          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
          .trim();

      const buildSummary = (u: WorkerUser, donorList: Donor[]): ChatParticipantSummary => {
        const linked = donorList.find((d) => d.id === u.linkedDonorId || d.ownerUserId === u.id);
        return {
          id: u.id,
          name: u.name,
          avatarUrl: u.avatarUrl || linked?.avatarUrl || '',
          bloodType: u.bloodType || linked?.bloodType,
          city: u.city || linked?.city,
          role: u.role,
          donorId: linked?.id || u.linkedDonorId,
        };
      };

      const serializeConv = (
        conv: ChatConversation,
        viewerId: string,
        usersList: WorkerUser[],
        donorList: Donor[]
      ): ChatConversation => {
        const participants: Record<string, ChatParticipantSummary> = {};
        for (const pid of conv.participantIds) {
          const u = usersList.find((x) => x.id === pid);
          if (u) {
            participants[pid] = buildSummary(u, donorList);
          } else if (conv.participants?.[pid]) {
            participants[pid] = conv.participants[pid];
          } else {
            participants[pid] = { id: pid, name: 'Pengguna NadiDonor' };
          }
        }
        const lastRead = conv.lastReadAt?.[viewerId] || '';
        const unreadCount = (conv.messages || []).filter(
          (m) => m.senderUserId !== viewerId && (!lastRead || m.createdAt > lastRead)
        ).length;
        return {
          ...conv,
          participants,
          messages: Array.isArray(conv.messages) ? conv.messages : [],
          lastReadAt: conv.lastReadAt || {},
          unreadCount,
        };
      };

      const deleteMediaRowsByIds = async (ids: string[]): Promise<number> => {
        const validIds = Array.from(
          new Set(ids.filter((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id)))
        );
        if (validIds.length === 0) return 0;
        if (hasD1Config(env)) {
          await ensureD1Schema(env);
          let deleted = 0;
          for (const id of validIds) {
            await queryD1(env, 'DELETE FROM media_assets WHERE id = ?', [id]);
            deleted += 1;
          }
          return deleted;
        }
        let deleted = 0;
        for (const id of validIds) {
          if (memMedia.delete(id)) deleted += 1;
        }
        return deleted;
      };

      const enforceChatRetention = async (
        pruneOrphans = false
      ): Promise<{
        conversations: ChatConversation[];
        chatSettings: ChatSettings;
        prunedMessagesCount: number;
        deletedMediaCount: number;
      }> => {
        const savedChatSettings = await getCollection<ChatSettings>(
          env,
          'chatSettings',
          DEFAULT_CHAT_SETTINGS
        );
        const chatSettings: ChatSettings = { ...DEFAULT_CHAT_SETTINGS, ...savedChatSettings };
        const defaultHours: ChatAutoDeleteHours =
          parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ?? 168;
        const rawConversations = await getCollection<ChatConversation[]>(env, 'conversations', []);
        const result = pruneExpiredChatConversations(rawConversations, defaultHours);

        if (result.changed) {
          await saveCollection(env, 'conversations', result.conversations);
        }

        let deletedMediaCount = 0;
        if (result.expiredMediaIds.length > 0) {
          deletedMediaCount += await deleteMediaRowsByIds(result.expiredMediaIds);
        }

        if (pruneOrphans) {
          const referencedIds = new Set<string>();
          for (const c of result.conversations) {
            for (const m of c.messages || []) {
              if (m.imageMediaId) referencedIds.add(m.imageMediaId);
              else if (typeof m.imageUrl === 'string' && m.imageUrl.startsWith('/api/media/')) {
                const derived = m.imageUrl.slice('/api/media/'.length).trim();
                if (derived) referencedIds.add(derived);
              }
            }
          }
          const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
          if (hasD1Config(env)) {
            await ensureD1Schema(env);
            const rows = await queryD1<{ id: string }>(
              env,
              `SELECT id FROM media_assets WHERE purpose = 'chat_photo' AND created_at < ? LIMIT 200`,
              [cutoffIso]
            );
            const orphanIds = rows.map((r) => r.id).filter((id) => !referencedIds.has(id));
            if (orphanIds.length > 0) {
              deletedMediaCount += await deleteMediaRowsByIds(orphanIds);
            }
          } else {
            for (const [id, asset] of memMedia.entries()) {
              if (
                asset.purpose === 'chat_photo' &&
                !referencedIds.has(id) &&
                asset.created_at < cutoffIso
              ) {
                memMedia.delete(id);
                deletedMediaCount += 1;
              }
            }
          }
        }

        return {
          conversations: result.conversations,
          chatSettings,
          prunedMessagesCount: result.prunedMessagesCount,
          deletedMediaCount,
        };
      };

      const touchChatPresence = async (userId: string, offline = false): Promise<string[]> => {
        const now = Date.now();
        const ttlMs = 45 * 1000;
        const stored = await getCollection<Record<string, number>>(env, 'chatPresence', {});
        const next: Record<string, number> = {};
        let changed = false;
        for (const [uid, ts] of Object.entries(stored || {})) {
          if (typeof ts === 'number' && now - ts <= ttlMs) {
            next[uid] = ts;
          } else {
            changed = true;
          }
        }
        if (offline) {
          if (next[userId] !== undefined) {
            delete next[userId];
            changed = true;
          }
        } else {
          const prevTs = next[userId] || 0;
          if (now - prevTs >= 8000) {
            next[userId] = now;
            changed = true;
          } else {
            next[userId] = prevTs || now;
          }
        }
        if (changed) {
          await saveCollection(env, 'chatPresence', next);
        }
        return Object.keys(next);
      };

      if (method === 'POST' && pathname === '/api/chat/presence') {
        const body = (await request.json().catch(() => ({}))) as { offline?: unknown };
        const onlineUserIds = await touchChatPresence(currentUser.id, Boolean(body.offline));
        return jsonResponse({ ok: true, onlineUserIds });
      }

      if (method === 'GET' && pathname === '/api/chat/conversations') {
        const [{ conversations, chatSettings }, onlineUserIds] = await Promise.all([
          enforceChatRetention(false),
          touchChatPresence(currentUser.id, false),
        ]);
        const allUsers = await listUsers(env);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const list = conversations
          .filter((c) => Array.isArray(c.participantIds) && c.participantIds.includes(currentUser.id))
          .map((c) => serializeConv(c, currentUser.id, allUsers, donors))
          .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        return jsonResponse({
          conversations: list,
          onlineUserIds,
          chatSettings,
        });
      }

      if (method === 'POST' && pathname === '/api/chat/conversations') {
        const { conversations, chatSettings } = await enforceChatRetention(false);
        if (chatSettings.inAppChatEnabled === false) {
          return jsonResponse(
            { error: 'Fitur obrolan langsung sedang dinonaktifkan oleh Administrator.' },
            403
          );
        }

        const b = (await request.json().catch(() => ({}))) as {
          targetUserId?: string;
          donorId?: string;
          requestId?: string;
          contextLabel?: string;
          initialMessage?: string;
        };

        const allUsers = await listUsers(env);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);

        let resolvedTargetUserId = String(b.targetUserId || '').trim();
        let resolvedContextLabel = String(b.contextLabel || '').trim().slice(0, 120);
        const resolvedDonorId = String(b.donorId || '').trim() || undefined;
        const resolvedRequestId = String(b.requestId || '').trim() || undefined;

        if (!resolvedTargetUserId && resolvedDonorId) {
          const donor = donors.find((d) => d.id === resolvedDonorId);
          if (!donor) {
            return jsonResponse({ error: 'Data pendonor tidak ditemukan.' }, 404);
          }
          const owner = allUsers.find(
            (u) => u.id === donor.ownerUserId || u.linkedDonorId === donor.id
          );
          if (!owner) {
            return jsonResponse(
              {
                error:
                  'Pendonor ini didaftarkan hanya dengan nomor HP dan belum memiliki akun terdaftar. Silakan hubungi melalui WhatsApp.',
              },
              400
            );
          }
          resolvedTargetUserId = owner.id;
          if (!resolvedContextLabel) {
            resolvedContextLabel = `Pendonor ${donor.bloodType} · ${donor.city}`;
          }
        }

        if (!resolvedTargetUserId && resolvedRequestId) {
          const reqItem = requests.find((r) => r.id === resolvedRequestId);
          if (!reqItem) {
            return jsonResponse({ error: 'Data permintaan darah tidak ditemukan.' }, 404);
          }
          if (!reqItem.createdByUserId) {
            return jsonResponse(
              {
                error:
                  'Pencari donor ini belum memiliki akun terdaftar. Silakan hubungi melalui WhatsApp.',
              },
              400
            );
          }
          resolvedTargetUserId = reqItem.createdByUserId;
          if (!resolvedContextLabel) {
            resolvedContextLabel = `Permintaan ${reqItem.bloodType} · ${reqItem.patientName}`;
          }
        }

        if (!resolvedTargetUserId) {
          return jsonResponse({ error: 'Akun tujuan obrolan tidak valid.' }, 400);
        }
        if (resolvedTargetUserId === currentUser.id) {
          return jsonResponse(
            { error: 'Anda tidak dapat memulai obrolan dengan akun Anda sendiri.' },
            400
          );
        }

        const targetUser = allUsers.find(
          (u) => u.id === resolvedTargetUserId && u.status !== 'suspended'
        );
        if (!targetUser) {
          return jsonResponse(
            {
              error:
                'Akun tujuan tidak ditemukan atau belum terdaftar aktif. Silakan hubungi melalui WhatsApp.',
            },
            404
          );
        }

        let conv = conversations.find(
          (c) =>
            Array.isArray(c.participantIds) &&
            c.participantIds.includes(currentUser.id) &&
            c.participantIds.includes(targetUser.id)
        );
        const defaultAutoDeleteHours: ChatAutoDeleteHours =
          parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ?? 168;
        const now = new Date().toISOString();
        let created = false;
        if (!conv) {
          conv = {
            id: `CHAT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
            participantIds: [currentUser.id, targetUser.id],
            participants: {
              [currentUser.id]: buildSummary(currentUser, donors),
              [targetUser.id]: buildSummary(targetUser, donors),
            },
            contextLabel: resolvedContextLabel || undefined,
            donorId: resolvedDonorId,
            requestId: resolvedRequestId,
            autoDeleteHours: defaultAutoDeleteHours,
            messages: [],
            lastReadAt: { [currentUser.id]: now },
            createdAt: now,
            updatedAt: now,
          };
          conversations.unshift(conv);
          created = true;
        } else {
          if (resolvedContextLabel) conv.contextLabel = resolvedContextLabel;
          if (resolvedDonorId) conv.donorId = resolvedDonorId;
          if (resolvedRequestId) conv.requestId = resolvedRequestId;
          if (conv.autoDeleteHours === undefined) conv.autoDeleteHours = defaultAutoDeleteHours;
          conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
        }

        const initialText = sanitizeChatText(b.initialMessage);
        if (initialText) {
          if (initialText.length > 1000) {
            return jsonResponse({ error: 'Pesan maksimal 1000 karakter.' }, 400);
          }
          const msg: ChatMessage = {
            id: `MSG-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
            conversationId: conv.id,
            senderUserId: currentUser.id,
            senderName: currentUser.name,
            senderAvatarUrl: currentUser.avatarUrl || '',
            text: initialText,
            expiresAt: computeMessageExpiresAt(now, conv.autoDeleteHours),
            createdAt: now,
          };
          conv.messages = [...(conv.messages || []), msg].slice(-300);
          conv.updatedAt = now;
          conv.lastReadAt[currentUser.id] = now;
        }

        await saveCollection(env, 'conversations', conversations);
        return jsonResponse(
          {
            conversation: serializeConv(conv, currentUser.id, allUsers, donors),
            created,
          },
          created ? 201 : 200
        );
      }

      if (method === 'POST' && pathname.endsWith('/messages')) {
        const { conversations, chatSettings } = await enforceChatRetention(false);
        if (chatSettings.inAppChatEnabled === false) {
          return jsonResponse(
            { error: 'Fitur obrolan langsung sedang dinonaktifkan oleh Administrator.' },
            403
          );
        }

        const convId = decodeURIComponent(
          pathname.slice('/api/chat/conversations/'.length, -'/messages'.length)
        );
        const conv = conversations.find((c) => c.id === convId);
        if (!conv) {
          return jsonResponse({ error: 'Percakapan tidak ditemukan.' }, 404);
        }
        if (!conv.participantIds.includes(currentUser.id)) {
          return jsonResponse({ error: 'Anda tidak memiliki akses ke percakapan ini.' }, 403);
        }

        const body = (await request.json().catch(() => ({}))) as {
          text?: unknown;
          imageMediaId?: unknown;
          imageSource?: unknown;
        };
        const text = sanitizeChatText(body.text);
        const rawImageMediaId = typeof body.imageMediaId === 'string' ? body.imageMediaId.trim() : '';
        const imageSource: 'camera' | 'gallery' | undefined =
          body.imageSource === 'camera' || body.imageSource === 'gallery'
            ? body.imageSource
            : undefined;

        if (!text && !rawImageMediaId) {
          return jsonResponse({ error: 'Tulis pesan atau lampirkan foto terlebih dahulu.' }, 400);
        }
        if (text.length > 1000) {
          return jsonResponse({ error: 'Pesan maksimal 1000 karakter.' }, 400);
        }

        let verifiedImageUrl: string | undefined;
        let verifiedImageMediaId: string | undefined;
        if (rawImageMediaId) {
          if (!/^[a-zA-Z0-9_-]{8,64}$/.test(rawImageMediaId)) {
            return jsonResponse({ error: 'ID media foto tidak valid.' }, 400);
          }
          let asset: MediaAssetRow | undefined;
          if (hasD1Config(env)) {
            await ensureD1Schema(env);
            const rows = await queryD1<MediaAssetRow>(
              env,
              'SELECT * FROM media_assets WHERE id = ? LIMIT 1',
              [rawImageMediaId]
            );
            asset = rows[0];
          } else {
            asset = memMedia.get(rawImageMediaId);
          }
          if (!asset || asset.purpose !== 'chat_photo' || asset.owner_user_id !== currentUser.id) {
            return jsonResponse(
              { error: 'Foto tidak ditemukan atau tidak valid. Silakan unggah ulang foto Anda.' },
              400
            );
          }
          verifiedImageMediaId = asset.id;
          verifiedImageUrl = `/api/media/${asset.id}`;
        }

        const effectiveHours: ChatAutoDeleteHours =
          parseChatAutoDeleteHours(conv.autoDeleteHours) ??
          parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ??
          168;
        if (conv.autoDeleteHours === undefined) {
          conv.autoDeleteHours = effectiveHours;
        }

        const now = new Date().toISOString();
        const msg: ChatMessage = {
          id: `MSG-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
          conversationId: conv.id,
          senderUserId: currentUser.id,
          senderName: currentUser.name,
          senderAvatarUrl: currentUser.avatarUrl || '',
          text,
          ...(verifiedImageUrl
            ? {
                imageUrl: verifiedImageUrl,
                imageMediaId: verifiedImageMediaId,
                imageSource: imageSource || 'gallery',
              }
            : {}),
          expiresAt: computeMessageExpiresAt(now, effectiveHours),
          createdAt: now,
        };
        const combined = [...(conv.messages || []), msg];
        if (combined.length > 300) {
          const overflow = combined.slice(0, combined.length - 300);
          const overflowMediaIds = overflow
            .map((m) => m.imageMediaId)
            .filter((id): id is string => Boolean(id));
          if (overflowMediaIds.length > 0) {
            await deleteMediaRowsByIds(overflowMediaIds);
          }
        }
        conv.messages = combined.slice(-300);
        conv.updatedAt = now;
        conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
        await saveCollection(env, 'conversations', conversations);

        const allUsers = await listUsers(env);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        return jsonResponse(
          {
            message: msg,
            conversation: serializeConv(conv, currentUser.id, allUsers, donors),
          },
          201
        );
      }

      if (method === 'PATCH' && pathname.endsWith('/retention')) {
        const convId = decodeURIComponent(
          pathname.slice('/api/chat/conversations/'.length, -'/retention'.length)
        );
        const conversations = await getCollection<ChatConversation[]>(env, 'conversations', []);
        const conv = conversations.find((c) => c.id === convId);
        if (!conv) {
          return jsonResponse({ error: 'Percakapan tidak ditemukan.' }, 404);
        }
        if (!conv.participantIds.includes(currentUser.id)) {
          return jsonResponse({ error: 'Anda tidak memiliki akses ke percakapan ini.' }, 403);
        }

        const body = (await request.json().catch(() => ({}))) as { autoDeleteHours?: unknown };
        const parsedHours = parseChatAutoDeleteHours(body.autoDeleteHours);
        if (parsedHours === null) {
          return jsonResponse(
            {
              error:
                'Pilihan hapus otomatis harus 24 Jam, 3 Hari, 7 Hari, 14 Hari, 30 Hari, atau Nonaktif.',
            },
            400
          );
        }

        const now = new Date().toISOString();
        conv.autoDeleteHours = parsedHours;
        conv.autoDeleteUpdatedBy = currentUser.name;
        conv.autoDeleteUpdatedAt = now;
        conv.messages = (conv.messages || []).map((m) => ({
          ...m,
          expiresAt: computeMessageExpiresAt(m.createdAt, parsedHours),
        }));
        await saveCollection(env, 'conversations', conversations);

        const cleanup = await enforceChatRetention(true);
        const refreshedConv = cleanup.conversations.find((c) => c.id === convId) || conv;
        const allUsers = await listUsers(env);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);

        return jsonResponse({
          conversation: serializeConv(refreshedConv, currentUser.id, allUsers, donors),
          prunedMessagesCount: cleanup.prunedMessagesCount,
          deletedMediaCount: cleanup.deletedMediaCount,
        });
      }

      if (method === 'PATCH' && pathname.endsWith('/read')) {
        const { conversations } = await enforceChatRetention(false);
        const convId = decodeURIComponent(
          pathname.slice('/api/chat/conversations/'.length, -'/read'.length)
        );
        const conv = conversations.find((c) => c.id === convId);
        if (!conv) {
          return jsonResponse({ error: 'Percakapan tidak ditemukan.' }, 404);
        }
        if (!conv.participantIds.includes(currentUser.id)) {
          return jsonResponse({ error: 'Anda tidak memiliki akses ke percakapan ini.' }, 403);
        }

        const now = new Date().toISOString();
        conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
        await saveCollection(env, 'conversations', conversations);
        return jsonResponse({ ok: true, readAt: now });
      }
    }

    // ---------------------------------------------------------------------
    // PUBLIC DONATION PAGE & COMMENTS (PAGINATED LOAD MORE)
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/donations') {
      const savedDonationSettings = await getCollection<DonationSettings>(
        env,
        'donationSettings',
        DEFAULT_DONATION_SETTINGS
      );
      const donationSettings: DonationSettings = {
        ...DEFAULT_DONATION_SETTINGS,
        ...savedDonationSettings,
        accounts: Array.isArray(savedDonationSettings.accounts) ? savedDonationSettings.accounts : [],
      };
      const comments = await getCollection<DonationComment[]>(env, 'donationComments', []);
      const totalAmount = comments.reduce(
        (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
        0
      );
      return jsonResponse({
        donationSettings,
        totalComments: comments.length,
        totalAmount,
      });
    }

    if (method === 'GET' && pathname === '/api/donations/comments') {
      const savedDonationSettings = await getCollection<DonationSettings>(
        env,
        'donationSettings',
        DEFAULT_DONATION_SETTINGS
      );
      const settings: DonationSettings = {
        ...DEFAULT_DONATION_SETTINGS,
        ...savedDonationSettings,
        accounts: Array.isArray(savedDonationSettings.accounts) ? savedDonationSettings.accounts : [],
      };
      const comments = await getCollection<DonationComment[]>(env, 'donationComments', []);
      const defaultLimit = Math.max(1, Math.min(50, Number(settings.commentsPerPage) || 5));
      const rawOffset = Number(url.searchParams.get('offset') ?? 0);
      const rawLimit = Number(url.searchParams.get('limit') ?? defaultLimit);
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
      const limit =
        Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, Math.floor(rawLimit)) : defaultLimit;
      const slice = comments.slice(offset, offset + limit).map(maskPublicDonationComment);
      const totalAmount = comments.reduce(
        (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
        0
      );
      return jsonResponse({
        comments: slice,
        total: comments.length,
        hasMore: offset + slice.length < comments.length,
        pageSize: defaultLimit,
        totalAmount,
      });
    }

    if (method === 'POST' && pathname === '/api/donations/comments') {
      const savedDonationSettings = await getCollection<DonationSettings>(
        env,
        'donationSettings',
        DEFAULT_DONATION_SETTINGS
      );
      const settings: DonationSettings = {
        ...DEFAULT_DONATION_SETTINGS,
        ...savedDonationSettings,
        accounts: Array.isArray(savedDonationSettings.accounts) ? savedDonationSettings.accounts : [],
      };
      if (!settings.enabled) {
        return jsonResponse({ error: 'Halaman donasi sedang dinonaktifkan oleh Administrator.' }, 403);
      }
      if (!settings.commentsEnabled) {
        return jsonResponse({ error: 'Kolom komentar donasi sedang dinonaktifkan oleh Administrator.' }, 403);
      }
      const currentUser = await getAuthenticatedUser(request, env);
      if (settings.requireLoginToComment && !currentUser) {
        return jsonResponse(
          { error: 'Silakan masuk akun terlebih dahulu untuk menulis komentar donasi.' },
          401
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        authorName?: unknown;
        hideName?: unknown;
        amount?: unknown;
        message?: unknown;
      };
      const wantsHideName = settings.allowAnonymousName && Boolean(body.hideName);
      const rawAuthor =
        typeof body.authorName === 'string' && body.authorName.trim()
          ? body.authorName.trim().slice(0, 80)
          : currentUser?.name || '';
      if (!wantsHideName && rawAuthor.length < 2) {
        return jsonResponse(
          { error: 'Nama pengirim minimal 2 karakter atau centang sembunyikan nama.' },
          400
        );
      }
      const rawMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 600) : '';
      if (rawMessage.length < 2) {
        return jsonResponse({ error: 'Komentar atau doa dukungan minimal 2 karakter.' }, 400);
      }

      let numericAmount = 0;
      if (
        settings.showAmountField &&
        body.amount !== undefined &&
        body.amount !== null &&
        body.amount !== ''
      ) {
        const amountStr = String(body.amount).trim();
        if (!/^\d+$/.test(amountStr)) {
          return jsonResponse(
            { error: 'Jumlah donasi hanya boleh berisi angka tanpa huruf atau simbol.' },
            400
          );
        }
        numericAmount = Math.min(1_000_000_000_000, Number(amountStr));
      }

      const comment: DonationComment = {
        id: `DCM-${Date.now()}-${randomHex(2).toUpperCase()}`,
        authorName: rawAuthor || 'Anonim',
        displayName: wantsHideName ? 'Hamba Allah (Anonim)' : rawAuthor,
        hideName: wantsHideName,
        amount: numericAmount,
        message: rawMessage,
        userId: currentUser?.id,
        createdAt: new Date().toISOString(),
      };

      const existingComments = await getCollection<DonationComment[]>(env, 'donationComments', []);
      const nextComments = [comment, ...existingComments].slice(0, 1000);
      await saveCollection(env, 'donationComments', nextComments);
      await appendAuditLog(
        env,
        currentUser?.id || 'GUEST',
        currentUser?.name || comment.displayName,
        'DONATION_COMMENT_CREATE',
        `Komentar donasi baru (${comment.hideName ? 'Anonim' : comment.displayName}${numericAmount > 0 ? ` · Rp ${numericAmount.toLocaleString('id-ID')}` : ''})`
      );

      const totalAmount = nextComments.reduce(
        (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
        0
      );
      return jsonResponse(
        {
          comment: maskPublicDonationComment(comment),
          total: nextComments.length,
          totalAmount,
        },
        201
      );
    }

    if (method === 'POST' && pathname === '/api/donors') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) {
        return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      }

      const b = (await request.json().catch(() => ({}))) as Partial<{
        name: string;
        nik: string;
        dob: string;
        gender: 'Laki-laki' | 'Perempuan';
        weight: number;
        bloodType: BloodType;
        phone: string;
        city: string;
        lastDonorDate: string;
        donorAvailable: boolean;
        donorUnavailableReason: string;
        manualByAdmin: boolean;
        linkToMyAccount: boolean;
        duplicateStrategy: 'keep_existing' | 'replace_existing';
      }>;

      const canonicalPhoneKey = (raw?: string | null): string => {
        const digits = String(raw || '').replace(/\D/g, '');
        if (digits.length < 6) return '';
        if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
        if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
        return digits;
      };

      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const hasExistingCard = Boolean(
        currentUser.linkedDonorId && donors.some((d) => d.id === currentUser.linkedDonorId)
      );
      const wantsPersonalLink =
        b.manualByAdmin === true
          ? false
          : typeof b.linkToMyAccount === 'boolean'
            ? b.linkToMyAccount
            : !hasExistingCard;

      if (wantsPersonalLink && hasExistingCard) {
        return jsonResponse(
          { error: 'Akun Anda sudah memiliki Kartu Pendonor pribadi. Nonaktifkan tautan pribadi untuk menambah pendonor direktori.' },
          400
        );
      }

      const cleanName = typeof b.name === 'string' ? b.name.trim().slice(0, 100) : '';
      const cleanPhone = typeof b.phone === 'string' ? b.phone.trim().slice(0, 24) : '';
      const phoneKey = canonicalPhoneKey(cleanPhone);
      if (cleanName.length < 2 || !phoneKey) {
        return jsonResponse(
          { error: 'Nama pendonor (min. 2 huruf) dan nomor HP aktif wajib diisi.' },
          400
        );
      }

      const cleanNik = typeof b.nik === 'string' ? b.nik.trim() : '';
      if (cleanNik && !/^\d{16}$/.test(cleanNik)) {
        return jsonResponse({ error: 'Jika diisi, NIK harus tepat 16 digit angka.' }, 400);
      }

      const parsedWeight = Number(b.weight);
      const finalWeight = Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 0;
      if (finalWeight > 0 && finalWeight < 45) {
        return jsonResponse(
          { error: 'Jika diisi, berat badan minimal pendonor adalah 45 kg.' },
          400
        );
      }

      const normalizedLastDate = b.lastDonorDate ? normalizeDonationDate(b.lastDonorDate) : '';
      if (b.lastDonorDate && !normalizedLastDate) {
        return jsonResponse({ error: 'Tanggal donor terakhir tidak valid.' }, 400);
      }

      const finalBlood: BloodType = BLOOD_TYPES.includes(b.bloodType as BloodType)
        ? (b.bloodType as BloodType)
        : 'O+';
      const finalCity = (
        typeof b.city === 'string' && b.city.trim() ? b.city.trim() : 'Kab. Landak'
      ).slice(0, 80);

      const existingByPhone = donors.find((d) => canonicalPhoneKey(d.phone) === phoneKey);
      if (existingByPhone) {
        if (b.duplicateStrategy === 'keep_existing') {
          return jsonResponse({
            donor: existingByPhone,
            user: toPublicUser(currentUser),
            keptExisting: true,
            replaced: false,
          });
        }

        if (b.duplicateStrategy === 'replace_existing') {
          const ownedByAnotherUser =
            Boolean(existingByPhone.ownerUserId) && existingByPhone.ownerUserId !== currentUser.id;
          if (ownedByAnotherUser && currentUser.role !== 'admin') {
            return jsonResponse(
              {
                error: `Nomor HP ini tertaut pada Kartu Pribadi akun lain (${existingByPhone.name}). Hanya pemilik akun atau Admin yang dapat mengganti datanya.`,
              },
              403
            );
          }

          existingByPhone.name = cleanName;
          existingByPhone.bloodType = finalBlood;
          existingByPhone.phone = cleanPhone;
          existingByPhone.city = finalCity;
          if (cleanNik) existingByPhone.nik = cleanNik;
          if (typeof b.dob === 'string' && b.dob.trim()) existingByPhone.dob = b.dob.trim();
          if (b.gender === 'Perempuan' || b.gender === 'Laki-laki') existingByPhone.gender = b.gender;
          if (finalWeight > 0) existingByPhone.weight = finalWeight;
          if (normalizedLastDate) existingByPhone.lastDonorDate = normalizedLastDate;
          if (typeof b.donorAvailable === 'boolean') existingByPhone.donorAvailable = b.donorAvailable;
          if (typeof b.donorUnavailableReason === 'string') {
            existingByPhone.donorUnavailableReason = b.donorUnavailableReason.trim().slice(0, 160);
          }

          if (wantsPersonalLink && !existingByPhone.ownerUserId) {
            existingByPhone.ownerUserId = currentUser.id;
            existingByPhone.avatarUrl = existingByPhone.avatarUrl || currentUser.avatarUrl || '';
            currentUser.linkedDonorId = existingByPhone.id;
          }
          if (!existingByPhone.createdByUserId) {
            existingByPhone.createdByUserId = currentUser.id;
            existingByPhone.createdByUserName = currentUser.name;
          }
          existingByPhone.phoneOnlyRegistration =
            !existingByPhone.nik && !existingByPhone.dob && !(existingByPhone.weight > 0);

          await saveCollection(env, 'donors', donors);

          const allUsers = await listUsers(env);
          const owner = allUsers.find(
            (u) =>
              u.linkedDonorId === existingByPhone.id ||
              (existingByPhone.ownerUserId && u.id === existingByPhone.ownerUserId)
          );
          if (owner) {
            owner.name = existingByPhone.name;
            owner.city = existingByPhone.city;
            owner.bloodType = existingByPhone.bloodType;
            owner.phone = existingByPhone.phone;
            if (typeof existingByPhone.donorAvailable === 'boolean') {
              owner.donorAvailable = existingByPhone.donorAvailable;
            }
            if (existingByPhone.donorUnavailableReason !== undefined) {
              owner.donorUnavailableReason = existingByPhone.donorUnavailableReason;
            }
            owner.updatedAt = new Date().toISOString();
            await upsertUser(env, owner);
            if (owner.id === currentUser.id) {
              Object.assign(currentUser, owner);
            }
          }

          await appendAuditLog(
            env,
            currentUser.id,
            currentUser.name,
            'DONOR_DUPLICATE_REPLACE',
            `Memperbarui data pendonor ${existingByPhone.id} karena nomor HP sama (${cleanPhone})`
          );
          return jsonResponse({
            donor: existingByPhone,
            user: toPublicUser(currentUser),
            replaced: true,
            keptExisting: false,
          });
        }

        return jsonResponse(
          {
            code: 'DUPLICATE_PHONE',
            error: `Nomor HP ${cleanPhone} sudah terdaftar atas nama ${existingByPhone.name} (${existingByPhone.bloodType}). Pilih data mana yang ingin disimpan.`,
            existingDonor: {
              ...existingByPhone,
              nik: currentUser.role === 'admin' ? existingByPhone.nik : '',
            },
          },
          409
        );
      }

      const todayStr = new Date().toISOString().split('T')[0];
      const resolvedDonorAvailable =
        typeof b.donorAvailable === 'boolean'
          ? b.donorAvailable
          : wantsPersonalLink
            ? currentUser.donorAvailable !== false
            : true;
      const resolvedUnavailableReason =
        typeof b.donorUnavailableReason === 'string'
          ? b.donorUnavailableReason.trim().slice(0, 160)
          : wantsPersonalLink
            ? currentUser.donorUnavailableReason || ''
            : '';
      const newDonor: Donor = {
        id: `ND-2026-${Math.floor(1000 + Math.random() * 9000)}-${randomHex(1).toUpperCase()}`,
        name: cleanName,
        nik: cleanNik,
        dob: typeof b.dob === 'string' ? b.dob.trim() : '',
        gender: b.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki',
        weight: finalWeight,
        bloodType: finalBlood,
        phone: cleanPhone,
        city: finalCity,
        lastDonorDate: normalizedLastDate || '',
        donationCount: normalizedLastDate ? 1 : 0,
        registeredAt: todayStr,
        avatarUrl: wantsPersonalLink ? currentUser.avatarUrl || '' : '',
        ownerUserId: wantsPersonalLink ? currentUser.id : undefined,
        createdByUserId: currentUser.id,
        createdByUserName: currentUser.name,
        phoneOnlyRegistration: !cleanNik && !(typeof b.dob === 'string' && b.dob.trim()) && finalWeight === 0,
        donorAvailable: resolvedDonorAvailable,
        donorUnavailableReason: resolvedUnavailableReason,
        donations: normalizedLastDate
          ? [
              {
                id: `DON-${Date.now()}`,
                date: normalizedLastDate,
                location: finalCity,
                component: 'Whole Blood',
                bags: 1,
                note: 'Riwayat donasi sebelum registrasi digital',
              },
            ]
          : [],
      };
      donors.unshift(newDonor);
      await saveCollection(env, 'donors', donors);

      if (wantsPersonalLink) {
        currentUser.linkedDonorId = newDonor.id;
        currentUser.name = newDonor.name;
        currentUser.city = newDonor.city;
        currentUser.bloodType = newDonor.bloodType;
        currentUser.phone = newDonor.phone;
        currentUser.updatedAt = new Date().toISOString();
        await upsertUser(env, currentUser);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'DONOR_REGISTER',
          `Membuat Kartu Pendonor ${newDonor.id}`
        );
      } else {
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'DONOR_DIRECTORY_CREATE',
          `Menambahkan pendonor direktori ${newDonor.id} (${newDonor.name})`
        );
      }
      return jsonResponse({ donor: newDonor, user: toPublicUser(currentUser) }, 201);
    }

    if (method === 'POST' && pathname === '/api/donors/bulk') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) {
        return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      }

      const body = (await request.json().catch(() => ({}))) as {
        donors?: Array<{
          name?: unknown;
          phone?: unknown;
          city?: unknown;
          bloodType?: unknown;
          gender?: unknown;
          conflictAction?: 'keep_existing' | 'replace_existing';
        }>;
        defaultCity?: unknown;
        defaultBloodType?: unknown;
      };

      if (!Array.isArray(body.donors) || body.donors.length === 0) {
        return jsonResponse({ error: 'Daftar pendonor untuk diimpor masih kosong.' }, 400);
      }
      if (body.donors.length > 300) {
        return jsonResponse({ error: 'Maksimal 300 pendonor dalam satu kali impor.' }, 400);
      }

      const canonicalPhoneKey = (raw?: string | null): string => {
        const digits = String(raw || '').replace(/\D/g, '');
        if (digits.length < 6) return '';
        if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
        if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
        return digits;
      };

      const defaultCity =
        typeof body.defaultCity === 'string' && body.defaultCity.trim()
          ? body.defaultCity.trim().slice(0, 80)
          : 'Kab. Landak';
      const defaultBloodType: BloodType =
        typeof body.defaultBloodType === 'string' && BLOOD_TYPES.includes(body.defaultBloodType as BloodType)
          ? (body.defaultBloodType as BloodType)
          : 'O+';

      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const todayStr = new Date().toISOString().split('T')[0];
      const existingByPhone = new Map<string, Donor>();
      for (const d of donors) {
        const k = canonicalPhoneKey(d.phone);
        if (k && !existingByPhone.has(k)) existingByPhone.set(k, d);
      }

      const created: Donor[] = [];
      const createdByPhone = new Map<string, Donor>();
      let updatedCount = 0;
      let keptExistingCount = 0;
      let skippedCount = 0;

      for (const row of body.donors) {
        const cleanName = typeof row?.name === 'string' ? row.name.trim().slice(0, 100) : '';
        const cleanPhone = typeof row?.phone === 'string' ? row.phone.trim().slice(0, 24) : '';
        const phoneKey = canonicalPhoneKey(cleanPhone);
        if (cleanName.length < 2 || !phoneKey) {
          skippedCount++;
          continue;
        }
        const cleanCity =
          typeof row?.city === 'string' && row.city.trim()
            ? row.city.trim().slice(0, 80)
            : defaultCity;
        const rowBlood =
          typeof row?.bloodType === 'string' && BLOOD_TYPES.includes(row.bloodType as BloodType)
            ? (row.bloodType as BloodType)
            : defaultBloodType;
        const action = row?.conflictAction === 'replace_existing' ? 'replace_existing' : 'keep_existing';

        const existing = existingByPhone.get(phoneKey);
        if (existing) {
          const ownedByAnother = Boolean(existing.ownerUserId) && existing.ownerUserId !== currentUser.id;
          if (action === 'replace_existing' && (!ownedByAnother || currentUser.role === 'admin')) {
            existing.name = cleanName;
            existing.phone = cleanPhone;
            existing.city = cleanCity;
            existing.bloodType = rowBlood;
            updatedCount++;
          } else {
            keptExistingCount++;
          }
          continue;
        }

        const inBatch = createdByPhone.get(phoneKey);
        if (inBatch) {
          if (action === 'replace_existing') {
            inBatch.name = cleanName;
            inBatch.phone = cleanPhone;
            inBatch.city = cleanCity;
            inBatch.bloodType = rowBlood;
          } else {
            keptExistingCount++;
          }
          continue;
        }

        const newDonor: Donor = {
          id: `ND-2026-${Math.floor(1000 + Math.random() * 9000)}-${randomHex(2).toUpperCase()}`,
          name: cleanName,
          nik: '',
          dob: '',
          gender: row?.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki',
          weight: 0,
          bloodType: rowBlood,
          phone: cleanPhone,
          city: cleanCity,
          lastDonorDate: '',
          donationCount: 0,
          registeredAt: todayStr,
          avatarUrl: '',
          createdByUserId: currentUser.id,
          createdByUserName: currentUser.name,
          phoneOnlyRegistration: true,
          donations: [],
        };
        created.push(newDonor);
        createdByPhone.set(phoneKey, newDonor);
      }

      if (created.length === 0 && updatedCount === 0 && keptExistingCount === 0) {
        return jsonResponse(
          { error: 'Tidak ada baris valid (wajib ada Nama dan Nomor HP aktif).' },
          400
        );
      }

      await saveCollection(env, 'donors', [...created, ...donors]);
      await appendAuditLog(
        env,
        currentUser.id,
        currentUser.name,
        'DONOR_BULK_IMPORT',
        `Impor pendonor: +${created.length} baru, ${updatedCount} diperbarui, ${keptExistingCount} pertahankan lama, ${skippedCount} dilewati`
      );
      return jsonResponse(
        {
          createdCount: created.length,
          updatedCount,
          keptExistingCount,
          skippedCount,
          donors: created,
        },
        201
      );
    }

    if (method === 'POST' && pathname === '/api/donors/bulk-delete') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) {
        return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      }

      const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
      const rawIds = Array.isArray(body.ids)
        ? body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim())
        : [];
      const uniqueIds = Array.from(new Set(rawIds));

      if (uniqueIds.length === 0) {
        return jsonResponse({ error: 'Pilih minimal 1 pendonor untuk dihapus.' }, 400);
      }
      if (uniqueIds.length > 500) {
        return jsonResponse({ error: 'Maksimal 500 pendonor dalam satu kali penghapusan massal.' }, 400);
      }

      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const idSet = new Set(uniqueIds);
      const matched = donors.filter((d) => idSet.has(d.id));
      if (matched.length === 0) {
        return jsonResponse({ error: 'Data pendonor yang dipilih tidak ditemukan.' }, 404);
      }

      const deletable = matched.filter((d) => {
        if (currentUser.role === 'admin') return true;
        const isCreator = Boolean(d.createdByUserId) && d.createdByUserId === currentUser.id;
        const isPersonalCard =
          d.id === currentUser.linkedDonorId || (Boolean(d.ownerUserId) && d.ownerUserId !== currentUser.id);
        return isCreator && !isPersonalCard;
      });

      if (deletable.length === 0) {
        return jsonResponse(
          { error: 'Hanya pendonor yang Anda daftarkan sendiri (bukan kartu pribadi akun lain) yang dapat dihapus.' },
          403
        );
      }

      const deletableSet = new Set(deletable.map((d) => d.id));
      const remaining = donors.filter((d) => !deletableSet.has(d.id));
      if (remaining.length < 1) {
        return jsonResponse({ error: 'Minimal harus ada 1 pendonor aktif tersisa di direktori.' }, 400);
      }

      await saveCollection(env, 'donors', remaining);
      const allUsers = await listUsers(env);
      for (const u of allUsers) {
        if (u.linkedDonorId && deletableSet.has(u.linkedDonorId)) {
          u.linkedDonorId = undefined;
          u.updatedAt = new Date().toISOString();
          await upsertUser(env, u);
        }
      }
      await appendAuditLog(
        env,
        currentUser.id,
        currentUser.name,
        'DONOR_BULK_DELETE',
        `Menghapus massal ${deletableSet.size} pendonor`
      );
      return jsonResponse({
        ok: true,
        deletedCount: deletableSet.size,
        skippedCount: idSet.size - deletableSet.size,
        deletedIds: Array.from(deletableSet),
      });
    }

    if (pathname.startsWith('/api/donors/')) {
      const rest = pathname.slice('/api/donors/'.length);
      const isClaimRoute = method === 'POST' && rest.endsWith('/claim');
      const donorId = decodeURIComponent(isClaimRoute ? rest.slice(0, -'/claim'.length) : rest);
      if (!donorId || donorId.includes('/')) {
        return jsonResponse({ error: 'ID pendonor tidak valid.' }, 400);
      }

      if (isClaimRoute) {
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);

        const body = (await request.json().catch(() => ({}))) as { confirmPhone?: unknown };
        const confirmPhone = typeof body.confirmPhone === 'string' ? body.confirmPhone.trim() : '';

        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const hasExistingPersonalCard = Boolean(
          currentUser.linkedDonorId && donors.some((d) => d.id === currentUser.linkedDonorId)
        );
        if (hasExistingPersonalCard) {
          return jsonResponse(
            { error: `Akun Anda sudah memiliki Kartu Pendonor pribadi (${currentUser.linkedDonorId}).` },
            400
          );
        }

        const donor = donors.find((d) => d.id === donorId);
        if (!donor) return jsonResponse({ error: 'Data pendonor tidak ditemukan.' }, 404);

        const allUsers = await listUsers(env);
        const ownedByOther =
          (Boolean(donor.ownerUserId) && donor.ownerUserId !== currentUser.id) ||
          allUsers.some((u) => u.id !== currentUser.id && u.linkedDonorId === donor.id);
        if (ownedByOther) {
          return jsonResponse(
            { error: 'Kartu pendonor ini sudah diklaim dan dimiliki oleh akun lain.' },
            409
          );
        }

        const canonicalKey = (raw?: string | null): string => {
          const digits = String(raw || '').replace(/\D/g, '');
          if (digits.length < 6) return '';
          if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
          if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
          return digits;
        };
        const donorPhoneKey = canonicalKey(donor.phone);
        const confirmPhoneKey = canonicalKey(confirmPhone);
        if (donorPhoneKey && confirmPhoneKey !== donorPhoneKey) {
          return jsonResponse(
            { error: 'Konfirmasi nomor HP tidak cocok dengan data pendonor yang diklaim.' },
            400
          );
        }

        const now = new Date().toISOString();
        donor.ownerUserId = currentUser.id;
        donor.avatarUrl = donor.avatarUrl || currentUser.avatarUrl || '';
        donor.phoneOnlyRegistration = false;
        await saveCollection(env, 'donors', donors);

        currentUser.linkedDonorId = donor.id;
        if (donor.phone) currentUser.phone = donor.phone;
        if (donor.bloodType) currentUser.bloodType = donor.bloodType;
        if (!currentUser.city && donor.city) currentUser.city = donor.city;
        currentUser.updatedAt = now;
        await upsertUser(env, currentUser);

        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'DONOR_CLAIM',
          `Mengklaim kartu pendonor ${donor.id} (${donor.phone}) sebagai milik pribadi`
        );
        return jsonResponse({ donor, user: toPublicUser(currentUser) });
      }

      if (method === 'PATCH') {
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const donor = donors.find((d) => d.id === donorId);
        if (!donor) return jsonResponse({ error: 'Pendonor tidak ditemukan.' }, 404);
        const isOwner =
          currentUser.linkedDonorId === donor.id ||
          (Boolean(donor.ownerUserId) && donor.ownerUserId === currentUser.id);
        const isCreator = Boolean(donor.createdByUserId) && donor.createdByUserId === currentUser.id;

        const b = (await request.json().catch(() => ({}))) as Partial<{
          name: string;
          weight: number;
          phone: string;
          city: string;
          lastDonorDate: string;
          bloodType: BloodType;
          donorAvailable: boolean;
          donorUnavailableReason: string;
          recordDonationToday: boolean;
          recordDonation: boolean;
          donationDate: string;
          location: string;
          note: string;
        }>;

        if (b.recordDonationToday || b.recordDonation) {
          if (currentUser.role !== 'admin' && !isOwner) {
            return jsonResponse(
              { error: 'Hanya pemilik kartu atau Admin yang dapat mencatat riwayat donor.' },
              403
            );
          }
          const validDate = normalizeDonationDate(b.donationDate);
          if (!validDate) {
            return jsonResponse({ error: 'Tanggal donor tidak valid (maksimal hari ini).' }, 400);
          }
          sortAndApplyDonation(donor, {
            id: `DON-${Date.now()}`,
            date: validDate,
            location: (b.location || 'UTD PMI').trim().slice(0, 100),
            component: 'Whole Blood',
            bags: 1,
            note: (b.note || 'Donor sukarela').trim().slice(0, 140),
          });
        } else {
          if (currentUser.role !== 'admin' && !isOwner && !isCreator) {
            return jsonResponse(
              { error: 'Hanya pemilik kartu, pembuat data, atau Admin yang dapat mengubah data ini.' },
              403
            );
          }
          if (typeof b.phone === 'string') {
            const nextPhone = b.phone.trim().slice(0, 24);
            const digits = nextPhone.replace(/\D/g, '');
            const nextKey =
              digits.length < 6
                ? ''
                : digits.startsWith('62') && digits.length >= 9
                  ? `0${digits.slice(2)}`
                  : digits.startsWith('8') && digits.length >= 9
                    ? `0${digits}`
                    : digits;
            if (nextKey) {
              const conflict = donors.find((other) => {
                if (other.id === donor.id) return false;
                const od = (other.phone || '').replace(/\D/g, '');
                const ok =
                  od.length < 6
                    ? ''
                    : od.startsWith('62') && od.length >= 9
                      ? `0${od.slice(2)}`
                      : od.startsWith('8') && od.length >= 9
                        ? `0${od}`
                        : od;
                return ok === nextKey;
              });
              if (conflict) {
                return jsonResponse(
                  { error: `Nomor HP ${nextPhone} sudah digunakan oleh pendonor lain (${conflict.name}).` },
                  409
                );
              }
            }
            donor.phone = nextPhone;
          }
          if (typeof b.name === 'string' && b.name.trim()) donor.name = b.name.trim().slice(0, 100);
          if (typeof b.weight === 'number' && b.weight >= 0) donor.weight = b.weight;
          if (typeof b.city === 'string' && b.city.trim()) donor.city = b.city.trim().slice(0, 80);
          if (typeof b.lastDonorDate === 'string') donor.lastDonorDate = b.lastDonorDate;
          if (b.bloodType && BLOOD_TYPES.includes(b.bloodType)) donor.bloodType = b.bloodType;
          if (typeof b.donorAvailable === 'boolean') donor.donorAvailable = b.donorAvailable;
          if (typeof b.donorUnavailableReason === 'string') {
            donor.donorUnavailableReason = b.donorUnavailableReason.trim().slice(0, 160);
          }
          if (typeof (b as { hideOnLeaderboard?: unknown }).hideOnLeaderboard === 'boolean') {
            donor.hideOnLeaderboard = Boolean((b as { hideOnLeaderboard?: unknown }).hideOnLeaderboard);
          }
          const rawCardSkin = (b as { cardSkin?: unknown }).cardSkin;
          if (
            typeof rawCardSkin === 'string' &&
            (['sync', 'crimson', 'obsidian', 'platinum', 'emerald', 'sapphire', 'gold'] as const).includes(
              rawCardSkin as 'sync' | 'crimson' | 'obsidian' | 'platinum' | 'emerald' | 'sapphire' | 'gold'
            )
          ) {
            donor.cardSkin = rawCardSkin as Donor['cardSkin'];
          }

          const allUsers = await listUsers(env);
          const owner = allUsers.find(
            (u) => u.linkedDonorId === donor.id || (donor.ownerUserId && u.id === donor.ownerUserId)
          );
          if (owner) {
            owner.linkedDonorId = donor.id;
            owner.name = donor.name;
            owner.city = donor.city;
            owner.bloodType = donor.bloodType;
            owner.phone = donor.phone;
            if (typeof donor.donorAvailable === 'boolean') owner.donorAvailable = donor.donorAvailable;
            if (donor.donorUnavailableReason !== undefined) {
              owner.donorUnavailableReason = donor.donorUnavailableReason;
            }
            if (typeof donor.hideOnLeaderboard === 'boolean') {
              owner.hideOnLeaderboard = donor.hideOnLeaderboard;
            }
            owner.updatedAt = new Date().toISOString();
            await upsertUser(env, owner);
          }
        }
        await saveCollection(env, 'donors', donors);
        await appendAuditLog(env, currentUser.id, currentUser.name, 'DONOR_UPDATE', `Memperbarui pendonor ${donor.id}`);
        return jsonResponse({ donor });
      }

      if (method === 'DELETE') {
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const target = donors.find((d) => d.id === donorId);
        if (!target) {
          return jsonResponse({ error: 'Pendonor tidak ditemukan.' }, 404);
        }
        const isCreator =
          Boolean(target.createdByUserId) &&
          target.createdByUserId === currentUser.id &&
          target.id !== currentUser.linkedDonorId &&
          (!target.ownerUserId || target.ownerUserId === currentUser.id);
        if (currentUser.role !== 'admin' && !isCreator) {
          return jsonResponse(
            { error: 'Hanya pembuat data atau Administrator yang dapat menghapus pendonor ini.' },
            403
          );
        }
        if (donors.length <= 1) {
          return jsonResponse({ error: 'Minimal harus ada 1 pendonor aktif.' }, 400);
        }
        await saveCollection(
          env,
          'donors',
          donors.filter((d) => d.id !== donorId)
        );
        const allUsers = await listUsers(env);
        for (const u of allUsers) {
          if (u.linkedDonorId === donorId) {
            u.linkedDonorId = undefined;
            u.updatedAt = new Date().toISOString();
            await upsertUser(env, u);
          }
        }
        await appendAuditLog(env, currentUser.id, currentUser.name, 'DONOR_DELETE', `Menghapus pendonor ${donorId}`);
        return jsonResponse({ ok: true });
      }
    }

    if (method === 'POST' && pathname === '/api/requests') {
      const b = (await request.json().catch(() => ({}))) as Partial<{
        patientName: string;
        patientAge: number;
        diagnosis: string;
        hospital: string;
        ward: string;
        city: string;
        mrn: string;
        doctor: string;
        bloodType: BloodType;
        component: 'PRC' | 'WB' | 'TC' | 'FFP' | 'Cryo';
        bagsNeeded: number;
        urgency: UrgencyLevel;
        contactName: string;
        contactPhone: string;
        notes: string;
        attachmentUrl: string;
      }>;
      if (!b.patientName || !b.hospital || !b.contactName || !b.contactPhone) {
        return jsonResponse({ error: 'Data permintaan darah tidak lengkap.' }, 400);
      }
      const cleanAttachment = b.attachmentUrl ? sanitizeAvatarUrl(b.attachmentUrl) : '';
      if (b.attachmentUrl && cleanAttachment === null) {
        return jsonResponse({ error: 'URL lampiran gambar tidak valid.' }, 400);
      }

      const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
      const currentUser = await getAuthenticatedUser(request, env);
      const newReq: BloodRequest = {
        id: `REQ-${Math.floor(100 + Math.random() * 899)}`,
        patientName: b.patientName.trim().slice(0, 100),
        patientAge: Math.max(0, Math.min(120, Number(b.patientAge) || 0)),
        diagnosis: (b.diagnosis || '-').trim().slice(0, 180),
        hospital: b.hospital.trim().slice(0, 120),
        ward: (b.ward || '-').trim().slice(0, 80),
        city: (b.city || 'Kab. Landak').trim().slice(0, 80),
        mrn: (b.mrn || '-').trim().slice(0, 40),
        doctor: (b.doctor || '-').trim().slice(0, 100),
        bloodType: BLOOD_TYPES.includes(b.bloodType as BloodType) ? (b.bloodType as BloodType) : 'O+',
        component: b.component || 'PRC',
        bagsNeeded: Math.max(1, Math.min(10, Number(b.bagsNeeded) || 1)),
        bagsFulfilled: 0,
        urgency: ['cito', 'mendesak', 'terjadwal'].includes(String(b.urgency))
          ? (b.urgency as UrgencyLevel)
          : 'mendesak',
        contactName: b.contactName.trim().slice(0, 80),
        contactPhone: b.contactPhone.trim().slice(0, 24),
        notes: (b.notes || '').trim().slice(0, 240),
        attachmentUrl: cleanAttachment || undefined,
        timeLabel: 'Baru saja',
        createdAt: new Date().toISOString(),
        createdByUserId: currentUser?.id,
        createdByUserName: currentUser?.name,
        pledges: [],
      };
      requests.unshift(newReq);
      await saveCollection(env, 'requests', requests);
      if (currentUser) {
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'REQUEST_CREATE',
          `Membuat permintaan ${newReq.id} (${newReq.bloodType})`
        );
      }
      return jsonResponse({ request: newReq }, 201);
    }

    if (method === 'POST' && pathname.startsWith('/api/requests/') && pathname.endsWith('/pledge')) {
      const reqId = decodeURIComponent(
        pathname.slice('/api/requests/'.length, -'/pledge'.length)
      );
      const b = (await request.json().catch(() => ({}))) as {
        donorName?: string;
        donorBlood?: BloodType;
        donorPhone?: string;
      };
      if (!b.donorName || !b.donorPhone || !b.donorBlood) {
        return jsonResponse({ error: 'Data kesediaan donor wajib diisi.' }, 400);
      }

      const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
      const target = requests.find((r) => r.id === reqId);
      if (!target) return jsonResponse({ error: 'Permintaan tidak ditemukan.' }, 404);
      if (target.bagsFulfilled >= target.bagsNeeded) {
        return jsonResponse({ error: 'Kebutuhan kantong darah ini sudah terpenuhi.' }, 400);
      }

      const todayStr = new Date().toISOString().split('T')[0];
      target.bagsFulfilled += 1;
      target.pledges = [
        {
          id: `PLG-${Date.now()}`,
          donorName: b.donorName.trim().slice(0, 80),
          donorBlood: BLOOD_TYPES.includes(b.donorBlood) ? b.donorBlood : target.bloodType,
          donorPhone: b.donorPhone.trim().slice(0, 24),
          createdAt: 'Baru saja',
        },
        ...(target.pledges || []),
      ];
      await saveCollection(env, 'requests', requests);

      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const matched = donors.find(
        (d) => d.name.toLowerCase() === b.donorName!.trim().toLowerCase()
      );
      if (matched) {
        matched.donationCount = (matched.donationCount || 0) + 1;
        matched.lastDonorDate = todayStr;
        matched.donations = [
          {
            id: `DON-${Date.now()}`,
            date: todayStr,
            location: target.hospital,
            component: target.component,
            bags: 1,
            note: `Bantu pasien ${target.patientName}`,
          },
          ...(matched.donations || []),
        ];
        await saveCollection(env, 'donors', donors);
      }
      return jsonResponse({ request: target });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/requests/')) {
      const reqId = decodeURIComponent(pathname.slice('/api/requests/'.length));
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      if (currentUser.role !== 'admin') {
        return jsonResponse({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' }, 403);
      }
      const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
      await saveCollection(
        env,
        'requests',
        requests.filter((r) => r.id !== reqId)
      );
      await appendAuditLog(env, currentUser.id, currentUser.name, 'REQUEST_DELETE', `Menghapus permintaan ${reqId}`);
      return jsonResponse({ ok: true });
    }

    if (method === 'POST' && pathname === '/api/bookings') {
      const b = (await request.json().catch(() => ({}))) as {
        utdId?: string;
        donorId?: string;
        date?: string;
        slot?: string;
        type?: string;
      };
      const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
      const utd = UTD_LIST.find((u) => u.id === b.utdId);
      const donor = donors.find((d) => d.id === b.donorId);
      if (!utd || !donor || !b.date || !b.slot) {
        return jsonResponse({ error: 'Data booking jadwal UTD tidak lengkap.' }, 400);
      }
      const bookings = await getCollection<BookingTicket[]>(env, 'bookings', []);
      const ticket: BookingTicket = {
        code: `BKG-${Math.floor(10000 + Math.random() * 89999)}`,
        utdId: utd.id,
        utdName: utd.name,
        donorId: donor.id,
        donorName: donor.name,
        donorBlood: donor.bloodType,
        date: b.date,
        slot: b.slot,
        type: b.type || 'Donor Darah Sukarela (Whole Blood)',
        status: 'Terjadwal',
      };
      bookings.unshift(ticket);
      await saveCollection(env, 'bookings', bookings);
      return jsonResponse({ ticket }, 201);
    }

    if (method === 'PATCH' && pathname.startsWith('/api/bookings/') && pathname.endsWith('/cancel')) {
      const code = decodeURIComponent(
        pathname.slice('/api/bookings/'.length, -'/cancel'.length)
      );
      const bookings = await getCollection<BookingTicket[]>(env, 'bookings', []);
      const ticket = bookings.find((t) => t.code === code);
      if (!ticket) return jsonResponse({ error: 'Tiket booking tidak ditemukan.' }, 404);
      ticket.status = 'Dibatalkan';
      await saveCollection(env, 'bookings', bookings);
      return jsonResponse({ ticket });
    }

    // ---------------------------------------------------------------------
    // COMMUNITY DONOR EVENTS (AKSI DONOR / MOBIL UNIT & QR CHECK-IN)
    // ---------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/events') {
      const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
      return jsonResponse({ events });
    }

    if (method === 'POST' && pathname === '/api/events') {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      if (currentUser.role !== 'admin') {
        return jsonResponse({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' }, 403);
      }

      const b = (await request.json().catch(() => ({}))) as Partial<Record<string, unknown>>;
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, 140) : '';
      const organizer = typeof b.organizer === 'string' ? b.organizer.trim().slice(0, 120) : '';
      const date = typeof b.date === 'string' ? b.date.trim() : '';
      const startTime = typeof b.startTime === 'string' ? b.startTime.trim() : '08:00';
      const endTime = typeof b.endTime === 'string' ? b.endTime.trim() : '14:00';
      const locationName = typeof b.locationName === 'string' ? b.locationName.trim().slice(0, 140) : '';
      const address = typeof b.address === 'string' ? b.address.trim().slice(0, 220) : '';
      const city = typeof b.city === 'string' && b.city.trim() ? b.city.trim().slice(0, 80) : 'Kab. Landak';
      const quota = Math.max(5, Math.min(2000, Math.round(Number(b.quota) || 50)));
      const description = typeof b.description === 'string' ? b.description.trim().slice(0, 600) : '';
      const contactPhone = typeof b.contactPhone === 'string' ? b.contactPhone.trim().slice(0, 28) : '';
      const status: DonorEventStatus =
        b.status === 'closed' || b.status === 'completed' ? b.status : 'open';

      if (title.length < 4 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || locationName.length < 3) {
        return jsonResponse(
          { error: 'Judul acara (min. 4 karakter), tanggal (YYYY-MM-DD), dan nama lokasi wajib diisi.' },
          400
        );
      }

      const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
      const newEvent: DonorEvent = {
        id: `EVT-${new Date().getFullYear()}-${randomHex(2).toUpperCase()}`,
        title,
        organizer: organizer || 'PMI & Komunitas NadiDonor',
        date,
        startTime: /^\d{2}:\d{2}$/.test(startTime) ? startTime : '08:00',
        endTime: /^\d{2}:\d{2}$/.test(endTime) ? endTime : '14:00',
        locationName,
        address: address || locationName,
        city,
        quota,
        description,
        contactPhone,
        status,
        createdAt: new Date().toISOString(),
        registrations: [],
      };
      events.unshift(newEvent);
      await saveCollection(env, 'events', events);
      await appendAuditLog(env, currentUser.id, currentUser.name, 'EVENT_CREATE', `Membuat aksi donor ${newEvent.id} (${newEvent.title})`);
      return jsonResponse({ event: newEvent }, 201);
    }

    if (pathname.startsWith('/api/events/')) {
      const rest = pathname.slice('/api/events/'.length);
      const canonicalPhoneKey = (raw?: string | null): string => {
        const digits = String(raw || '').replace(/\D/g, '');
        if (digits.length < 6) return '';
        if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
        if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
        return digits;
      };

      if (method === 'POST' && rest.endsWith('/register')) {
        const eventId = decodeURIComponent(rest.slice(0, -'/register'.length));
        const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
        const ev = events.find((e) => e.id === eventId);
        if (!ev) return jsonResponse({ error: 'Acara aksi donor tidak ditemukan.' }, 404);
        if (ev.status !== 'open') return jsonResponse({ error: 'Pendaftaran untuk acara ini sudah ditutup.' }, 400);
        if ((ev.registrations || []).length >= ev.quota) {
          return jsonResponse({ error: 'Kuota peserta acara ini sudah penuh.' }, 400);
        }

        const currentUser = await getAuthenticatedUser(request, env);
        const b = (await request.json().catch(() => ({}))) as {
          name?: unknown;
          phone?: unknown;
          bloodType?: unknown;
          donorId?: unknown;
        };
        const name = typeof b.name === 'string' ? b.name.trim().slice(0, 100) : currentUser?.name || '';
        const phone = typeof b.phone === 'string' ? b.phone.trim().slice(0, 24) : currentUser?.phone || '';
        const phoneKey = canonicalPhoneKey(phone);
        const bloodType: BloodType = BLOOD_TYPES.includes(b.bloodType as BloodType)
          ? (b.bloodType as BloodType)
          : currentUser?.bloodType || 'O+';

        if (name.length < 2 || !phoneKey) {
          return jsonResponse({ error: 'Nama peserta (min. 2 huruf) dan nomor HP aktif wajib diisi.' }, 400);
        }

        const regs = Array.isArray(ev.registrations) ? ev.registrations : [];
        const already = regs.find(
          (r) =>
            (currentUser?.id && r.userId === currentUser.id) ||
            (phoneKey && canonicalPhoneKey(r.phone) === phoneKey)
        );
        if (already) {
          return jsonResponse({ error: 'Anda atau nomor HP ini sudah terdaftar pada acara ini.' }, 409);
        }

        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const matchedDonor =
          (typeof b.donorId === 'string' && donors.find((d) => d.id === b.donorId)) ||
          (currentUser?.linkedDonorId && donors.find((d) => d.id === currentUser.linkedDonorId)) ||
          donors.find((d) => canonicalPhoneKey(d.phone) === phoneKey);

        const newReg: DonorEventRegistration = {
          id: `REG-${randomHex(3).toUpperCase()}`,
          userId: currentUser?.id,
          donorId: matchedDonor?.id,
          name,
          phone,
          bloodType,
          status: 'registered',
          registeredAt: new Date().toISOString(),
        };
        ev.registrations = [newReg, ...regs];
        await saveCollection(env, 'events', events);
        if (currentUser) {
          await appendAuditLog(env, currentUser.id, currentUser.name, 'EVENT_REGISTER', `Mendaftar aksi donor ${ev.id}`);
        }
        return jsonResponse({ event: ev, registration: newReg }, 201);
      }

      if (method === 'POST' && rest.endsWith('/checkin')) {
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
        if (currentUser.role !== 'admin') {
          return jsonResponse({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' }, 403);
        }

        const eventId = decodeURIComponent(rest.slice(0, -'/checkin'.length));
        const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
        const ev = events.find((e) => e.id === eventId);
        if (!ev) return jsonResponse({ error: 'Acara aksi donor tidak ditemukan.' }, 404);

        const b = (await request.json().catch(() => ({}))) as {
          code?: unknown;
          recordDonation?: unknown;
        };
        const rawCode = typeof b.code === 'string' ? b.code.trim() : '';
        if (!rawCode) {
          return jsonResponse(
            { error: 'Masukkan payload QR Kartu Digital, ID Pendonor, ID Registrasi, atau nomor HP.' },
            400
          );
        }

        let parsedDonorId = '';
        if (rawCode.toUpperCase().startsWith('NADIDONOR|')) {
          const parts = rawCode.split('|');
          parsedDonorId = (parts[1] || '').trim();
        } else if (/^ND-/i.test(rawCode)) {
          parsedDonorId = rawCode.trim();
        }
        const codePhoneKey = canonicalPhoneKey(rawCode);

        const regs = Array.isArray(ev.registrations) ? ev.registrations : [];
        let reg = regs.find(
          (r) =>
            r.id.toLowerCase() === rawCode.toLowerCase() ||
            (parsedDonorId && r.donorId?.toLowerCase() === parsedDonorId.toLowerCase()) ||
            (codePhoneKey && canonicalPhoneKey(r.phone) === codePhoneKey)
        );

        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const matchedDonor = donors.find(
          (d) =>
            (parsedDonorId && d.id.toLowerCase() === parsedDonorId.toLowerCase()) ||
            (reg?.donorId && d.id === reg.donorId) ||
            (codePhoneKey && canonicalPhoneKey(d.phone) === codePhoneKey)
        );

        if (!reg) {
          if (!matchedDonor) {
            return jsonResponse(
              { error: 'Peserta atau Kartu Pendonor tidak ditemukan. Periksa kembali kode QR, ID Pendonor, atau nomor HP.' },
              404
            );
          }
          reg = {
            id: `REG-${randomHex(3).toUpperCase()}`,
            userId: matchedDonor.ownerUserId,
            donorId: matchedDonor.id,
            name: matchedDonor.name,
            phone: matchedDonor.phone,
            bloodType: matchedDonor.bloodType,
            status: 'checked_in',
            registeredAt: new Date().toISOString(),
            checkedInAt: new Date().toISOString(),
          };
          ev.registrations = [reg, ...regs];
        } else {
          reg.status = 'checked_in';
          reg.checkedInAt = reg.checkedInAt || new Date().toISOString();
          if (matchedDonor && !reg.donorId) reg.donorId = matchedDonor.id;
        }

        let updatedDonor: Donor | null = null;
        if (Boolean(b.recordDonation) && matchedDonor && !reg.donationRecorded) {
          const todayStr = new Date().toISOString().split('T')[0];
          sortAndApplyDonation(matchedDonor, {
            id: `DON-${Date.now()}`,
            date: todayStr,
            location: `${ev.locationName} (${ev.title})`.slice(0, 100),
            component: 'Whole Blood',
            bags: 1,
            note: `Check-in QR Aksi Donor ${ev.id} oleh ${currentUser.name}`,
          });
          reg.donationRecorded = true;
          updatedDonor = matchedDonor;
          await saveCollection(env, 'donors', donors);
        }

        await saveCollection(env, 'events', events);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'EVENT_CHECKIN',
          `Check-in ${reg.name} (${reg.donorId || reg.phone}) pada ${ev.id}${updatedDonor ? ' + catat 1x donor' : ''}`
        );
        return jsonResponse({ event: ev, registration: reg, updatedDonor });
      }

      if (!rest.includes('/')) {
        const eventId = decodeURIComponent(rest);
        const currentUser = await getAuthenticatedUser(request, env);
        if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
        if (currentUser.role !== 'admin') {
          return jsonResponse({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' }, 403);
        }

        if (method === 'PATCH') {
          const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
          const target = events.find((e) => e.id === eventId);
          if (!target) return jsonResponse({ error: 'Acara aksi donor tidak ditemukan.' }, 404);
          const b = (await request.json().catch(() => ({}))) as Partial<Record<string, unknown>>;
          if (typeof b.title === 'string' && b.title.trim().length >= 4) target.title = b.title.trim().slice(0, 140);
          if (typeof b.organizer === 'string' && b.organizer.trim()) target.organizer = b.organizer.trim().slice(0, 120);
          if (typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim())) target.date = b.date.trim();
          if (typeof b.startTime === 'string' && /^\d{2}:\d{2}$/.test(b.startTime.trim())) target.startTime = b.startTime.trim();
          if (typeof b.endTime === 'string' && /^\d{2}:\d{2}$/.test(b.endTime.trim())) target.endTime = b.endTime.trim();
          if (typeof b.locationName === 'string' && b.locationName.trim()) target.locationName = b.locationName.trim().slice(0, 140);
          if (typeof b.address === 'string') target.address = b.address.trim().slice(0, 220);
          if (typeof b.city === 'string' && b.city.trim()) target.city = b.city.trim().slice(0, 80);
          if (typeof b.quota === 'number' && Number.isFinite(b.quota)) target.quota = Math.max(5, Math.min(2000, Math.round(b.quota)));
          if (typeof b.description === 'string') target.description = b.description.trim().slice(0, 600);
          if (typeof b.contactPhone === 'string') target.contactPhone = b.contactPhone.trim().slice(0, 28);
          if (b.status === 'open' || b.status === 'closed' || b.status === 'completed') target.status = b.status;
          await saveCollection(env, 'events', events);
          await appendAuditLog(env, currentUser.id, currentUser.name, 'EVENT_UPDATE', `Memperbarui aksi donor ${target.id} (${target.status})`);
          return jsonResponse({ event: target });
        }

        if (method === 'DELETE') {
          const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
          const next = events.filter((e) => e.id !== eventId);
          if (next.length === events.length) {
            return jsonResponse({ error: 'Acara aksi donor tidak ditemukan.' }, 404);
          }
          await saveCollection(env, 'events', next);
          await appendAuditLog(env, currentUser.id, currentUser.name, 'EVENT_DELETE', `Menghapus aksi donor ${eventId}`);
          return jsonResponse({ ok: true });
        }
      }
    }

    // ---------------------------------------------------------------------
    // ADMIN PANEL ROUTES
    // ---------------------------------------------------------------------
    if (pathname.startsWith('/api/admin/')) {
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) return jsonResponse({ error: 'Silakan masuk terlebih dahulu.' }, 401);
      if (currentUser.role !== 'admin') {
        return jsonResponse({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' }, 403);
      }

      if (method === 'GET' && pathname === '/api/admin/overview') {
        const users = await listUsers(env);
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
        const bookings = await getCollection<BookingTicket[]>(env, 'bookings', []);
        const stockData = await getCollection<BloodStockItem[]>(env, 'stockData', DEFAULT_STOCK_DATA);
        const auditRows = hasD1Config(env)
          ? await queryD1<AuditLogEntry>(
              env,
              'SELECT id, timestamp, actor_id as actorId, actor_name as actorName, action, detail FROM audit_logs ORDER BY timestamp DESC LIMIT 120'
            )
          : memAuditLogs.slice(0, 120);
        const mediaRows = hasD1Config(env)
          ? await queryD1<MediaAssetRow>(
              env,
              'SELECT id, owner_user_id, purpose, filename, mime_type, byte_size, created_at FROM media_assets ORDER BY created_at DESC LIMIT 80'
            )
          : Array.from(memMedia.values()).slice(0, 80);

        return jsonResponse({
          users: users.map(toPublicUser),
          auditLogs: auditRows,
          mediaAssets: mediaRows.map((m) => ({
            id: m.id,
            ownerUserId: m.owner_user_id,
            purpose: m.purpose,
            filename: m.filename,
            mimeType: m.mime_type,
            byteSize: m.byte_size,
            url: `/api/media/${m.id}`,
            createdAt: m.created_at,
          })),
          d1Configured: hasD1Config(env),
          donorsCount: donors.length,
          requestsCount: requests.length,
          bookingsCount: bookings.length,
          stockData,
        });
      }

      if (
        method === 'POST' &&
        pathname.startsWith('/api/admin/users/') &&
        pathname.endsWith('/record-donation')
      ) {
        const targetId = decodeURIComponent(
          pathname.slice('/api/admin/users/'.length, -'/record-donation'.length)
        );
        const targetUser = await getUserById(env, targetId);
        if (!targetUser) return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);

        const body = (await request.json().catch(() => ({}))) as {
          donationDate?: unknown;
          location?: unknown;
          note?: unknown;
          component?: unknown;
          bags?: unknown;
        };

        const validDate = normalizeDonationDate(body.donationDate);
        if (!validDate) {
          return jsonResponse(
            { error: 'Tanggal donor tidak valid (format YYYY-MM-DD, maksimal hari ini).' },
            400
          );
        }

        const location =
          typeof body.location === 'string' && body.location.trim()
            ? body.location.trim().slice(0, 100)
            : 'UTD PMI';
        const note =
          typeof body.note === 'string' && body.note.trim()
            ? body.note.trim().slice(0, 140)
            : `Dicatat oleh Admin (${currentUser.name})`;
        const validComponents: Array<BloodComponent | 'Whole Blood'> = [
          'Whole Blood',
          'PRC',
          'WB',
          'TC',
          'FFP',
          'Cryo',
        ];
        const component = validComponents.includes(body.component as BloodComponent | 'Whole Blood')
          ? (body.component as BloodComponent | 'Whole Blood')
          : 'Whole Blood';
        const bags =
          typeof body.bags === 'number' && Number.isFinite(body.bags)
            ? Math.max(1, Math.min(4, Math.round(body.bags)))
            : 1;

        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        let donor = donors.find(
          (d) => d.id === targetUser.linkedDonorId || d.ownerUserId === targetUser.id
        );
        const todayStr = new Date().toISOString().split('T')[0];

        if (!donor) {
          donor = {
            id: `ND-2026-${Math.floor(1000 + Math.random() * 9000)}`,
            name: targetUser.name,
            nik: `610801${String(Math.floor(1000000000 + Math.random() * 8999999999)).slice(0, 10)}`,
            dob: '1995-01-01',
            gender: 'Laki-laki',
            weight: 60,
            bloodType: targetUser.bloodType || 'O+',
            phone: targetUser.phone || '',
            city: targetUser.city || 'Kab. Landak',
            lastDonorDate: '',
            donationCount: 0,
            registeredAt: todayStr,
            avatarUrl: targetUser.avatarUrl || '',
            ownerUserId: targetUser.id,
            donations: [],
          };
          donors.unshift(donor);
          targetUser.linkedDonorId = donor.id;
        }

        sortAndApplyDonation(donor, {
          id: `DON-${Date.now()}`,
          date: validDate,
          location,
          component,
          bags,
          note,
        });
        targetUser.updatedAt = new Date().toISOString();

        await saveCollection(env, 'donors', donors);
        await upsertUser(env, targetUser);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_RECORD_DONATION',
          `Catat donor (${validDate}) untuk ${targetUser.name} (${donor.id})`
        );
        return jsonResponse({ donor, user: toPublicUser(targetUser) });
      }

      if (method === 'PATCH' && pathname === '/api/admin/site-settings') {
        const currentSettings = await getCollection<SiteSettings>(
          env,
          'siteSettings',
          DEFAULT_SITE_SETTINGS
        );
        const body = (await request.json().catch(() => ({}))) as Partial<
          Record<keyof SiteSettings, unknown>
        >;
        const { settings, error } = validateAndMergeSiteSettings(currentSettings, body);
        if (error || !settings) {
          return jsonResponse({ error: error || 'Pengaturan SEO & situs tidak valid.' }, 400);
        }
        await saveCollection(env, 'siteSettings', settings);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_SITE_SETTINGS_UPDATE',
          `Memperbarui pengaturan SEO, verifikasi & AdSense (${settings.adsenseEnabled ? 'AdSense Aktif' : 'AdSense Nonaktif'})`
        );
        return jsonResponse({ siteSettings: settings });
      }

      if (method === 'PATCH' && pathname === '/api/admin/chat-settings') {
        const currentSettings = await getCollection<ChatSettings>(
          env,
          'chatSettings',
          DEFAULT_CHAT_SETTINGS
        );
        const body = (await request.json().catch(() => ({}))) as Partial<
          Record<keyof ChatSettings, unknown>
        >;
        const { settings, error } = validateAndMergeChatSettings(currentSettings, body);
        if (error || !settings) {
          return jsonResponse(
            { error: error || 'Pengaturan obrolan & template WhatsApp tidak valid.' },
            400
          );
        }
        await saveCollection(env, 'chatSettings', settings);
        const cleanup = await runScheduledChatCleanup(env);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_CHAT_SETTINGS_UPDATE',
          `Memperbarui pengaturan obrolan & WA (URL akhir: ${settings.chatFooterUrl}, hapus otomatis default: ${getChatAutoDeleteLabel(settings.defaultAutoDeleteHours)})`
        );
        return jsonResponse({ chatSettings: settings, cleanup });
      }

      if (method === 'POST' && pathname === '/api/admin/chat/prune-now') {
        const cleanup = await runScheduledChatCleanup(env);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_CHAT_PRUNE_EXPIRED',
          `Membersihkan pesan & foto obrolan kedaluwarsa (${cleanup.prunedMessagesCount} pesan, ${cleanup.deletedMediaCount} foto media D1)`
        );
        return jsonResponse({ ok: true, ...cleanup });
      }

      if (method === 'POST' && pathname === '/api/admin/chat/clear-all') {
        const existingConversations = await getCollection<ChatConversation[]>(
          env,
          'conversations',
          []
        );
        const deletedConversationsCount = existingConversations.length;
        const deletedMessagesCount = existingConversations.reduce(
          (sum, c) => sum + (Array.isArray(c.messages) ? c.messages.length : 0),
          0
        );
        const referencedMediaIds = new Set<string>();
        for (const c of existingConversations) {
          for (const m of c.messages || []) {
            if (m.imageMediaId && /^[a-zA-Z0-9_-]{8,64}$/.test(m.imageMediaId)) {
              referencedMediaIds.add(m.imageMediaId);
            } else if (typeof m.imageUrl === 'string' && m.imageUrl.startsWith('/api/media/')) {
              const derived = m.imageUrl.slice('/api/media/'.length).trim();
              if (/^[a-zA-Z0-9_-]{8,64}$/.test(derived)) {
                referencedMediaIds.add(derived);
              }
            }
          }
        }

        await saveCollection(env, 'conversations', []);

        let deletedMediaCount = 0;
        if (hasD1Config(env)) {
          await ensureD1Schema(env);
          const countRows = await queryD1<{ cnt: number }>(
            env,
            `SELECT COUNT(*) AS cnt FROM media_assets WHERE purpose = 'chat_photo'`
          );
          deletedMediaCount = Number(countRows[0]?.cnt || 0);
          if (deletedMediaCount > 0) {
            await queryD1(env, `DELETE FROM media_assets WHERE purpose = 'chat_photo'`);
          }
          for (const mediaId of referencedMediaIds) {
            await queryD1(env, 'DELETE FROM media_assets WHERE id = ?', [mediaId]);
          }
        } else {
          for (const [id, asset] of memMedia.entries()) {
            if (asset.purpose === 'chat_photo' || referencedMediaIds.has(id)) {
              memMedia.delete(id);
              deletedMediaCount += 1;
            }
          }
        }

        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_CHAT_CLEAR_ALL',
          `Menghapus permanen seluruh obrolan (${deletedConversationsCount} percakapan, ${deletedMessagesCount} pesan, ${deletedMediaCount} media foto D1)`
        );

        return jsonResponse({
          ok: true,
          deletedConversationsCount,
          deletedMessagesCount,
          deletedMediaCount,
        });
      }

      if (method === 'PATCH' && pathname === '/api/admin/donation-settings') {
        const currentSettings = await getCollection<DonationSettings>(
          env,
          'donationSettings',
          DEFAULT_DONATION_SETTINGS
        );
        const body = (await request.json().catch(() => ({}))) as Partial<
          Record<keyof DonationSettings, unknown>
        >;
        const { settings, error } = validateAndMergeDonationSettings(currentSettings, body);
        if (error || !settings) {
          return jsonResponse({ error: error || 'Pengaturan donasi tidak valid.' }, 400);
        }
        await saveCollection(env, 'donationSettings', settings);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_DONATION_SETTINGS_UPDATE',
          `Memperbarui pengaturan donasi (${settings.accounts.length} rekening, ${settings.commentsPerPage} komentar/muat, komentar ${settings.commentsEnabled ? 'aktif' : 'nonaktif'})`
        );
        return jsonResponse({ donationSettings: settings });
      }

      if (method === 'GET' && pathname === '/api/admin/donations/comments') {
        const comments = await getCollection<DonationComment[]>(env, 'donationComments', []);
        const totalAmount = comments.reduce(
          (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
          0
        );
        return jsonResponse({ comments, total: comments.length, totalAmount });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/donations/comments/')) {
        const commentId = decodeURIComponent(pathname.slice('/api/admin/donations/comments/'.length));
        const comments = await getCollection<DonationComment[]>(env, 'donationComments', []);
        const nextComments = comments.filter((c) => c.id !== commentId);
        if (nextComments.length === comments.length) {
          return jsonResponse({ error: 'Komentar tidak ditemukan.' }, 404);
        }
        await saveCollection(env, 'donationComments', nextComments);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_DONATION_COMMENT_DELETE',
          `Menghapus komentar donasi ${commentId}`
        );
        const totalAmount = nextComments.reduce(
          (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
          0
        );
        return jsonResponse({ ok: true, total: nextComments.length, totalAmount });
      }

      if (pathname.startsWith('/api/admin/users/')) {
        const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
        if (method === 'PATCH') {
          const body = (await request.json().catch(() => ({}))) as {
            role?: 'user' | 'admin';
            status?: 'active' | 'suspended';
          };
          const target = await getUserById(env, targetId);
          if (!target) return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
          if (body.role === 'user' || body.role === 'admin') {
            if (target.id === currentUser.id && body.role === 'user') {
              const allUsers = await listUsers(env);
              if (!allUsers.some((u) => u.role === 'admin' && u.id !== target.id)) {
                return jsonResponse({ error: 'Tidak dapat menurunkan peran Admin terakhir.' }, 400);
              }
            }
            target.role = body.role;
          }
          if (body.status === 'active' || body.status === 'suspended') {
            if (target.id === currentUser.id && body.status === 'suspended') {
              return jsonResponse({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' }, 400);
            }
            target.status = body.status;
          }
          target.updatedAt = new Date().toISOString();
          await upsertUser(env, target);
          await appendAuditLog(
            env,
            currentUser.id,
            currentUser.name,
            'ADMIN_USER_UPDATE',
            `Ubah akses ${target.email}: role=${target.role}, status=${target.status}`
          );
          return jsonResponse({ user: toPublicUser(target) });
        }

        if (method === 'DELETE') {
          if (targetId === currentUser.id) {
            return jsonResponse({ error: 'Tidak dapat menghapus akun Admin yang sedang aktif.' }, 400);
          }
          const target = await getUserById(env, targetId);
          if (!target) return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
          await deleteUserRecord(env, targetId);
          await appendAuditLog(
            env,
            currentUser.id,
            currentUser.name,
            'ADMIN_USER_DELETE',
            `Hapus pengguna ${target.email}`
          );
          return jsonResponse({ ok: true });
        }
      }

      if (method === 'PATCH' && pathname === '/api/admin/stock') {
        const body = (await request.json().catch(() => ({}))) as {
          bloodType?: BloodType;
          delta?: number;
          bags?: number;
          target?: number;
        };
        const stockData = await getCollection<BloodStockItem[]>(env, 'stockData', DEFAULT_STOCK_DATA);
        const item = stockData.find((s) => s.type === body.bloodType);
        if (!item) return jsonResponse({ error: 'Golongan darah tidak valid.' }, 400);
        if (typeof body.delta === 'number') item.bags = Math.max(0, item.bags + body.delta);
        if (typeof body.bags === 'number') item.bags = Math.max(0, Math.round(body.bags));
        if (typeof body.target === 'number') item.target = Math.max(1, Math.round(body.target));
        await saveCollection(env, 'stockData', stockData);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_STOCK_UPDATE',
          `Stok ${item.type}: ${item.bags}/${item.target} kantong`
        );
        return jsonResponse({ stockData });
      }

      if (method === 'PATCH' && pathname.startsWith('/api/admin/requests/')) {
        const reqId = decodeURIComponent(pathname.slice('/api/admin/requests/'.length));
        const body = (await request.json().catch(() => ({}))) as {
          urgency?: UrgencyLevel;
          bagsFulfilled?: number;
          bagsNeeded?: number;
        };
        const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
        const target = requests.find((r) => r.id === reqId);
        if (!target) return jsonResponse({ error: 'Permintaan tidak ditemukan.' }, 404);
        if (body.urgency && ['cito', 'mendesak', 'terjadwal'].includes(body.urgency)) {
          target.urgency = body.urgency;
        }
        if (typeof body.bagsNeeded === 'number') {
          target.bagsNeeded = Math.max(1, Math.min(20, Math.round(body.bagsNeeded)));
        }
        if (typeof body.bagsFulfilled === 'number') {
          target.bagsFulfilled = Math.max(0, Math.min(target.bagsNeeded, Math.round(body.bagsFulfilled)));
        }
        await saveCollection(env, 'requests', requests);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_REQUEST_MODERATE',
          `Moderasi ${target.id}: ${target.bagsFulfilled}/${target.bagsNeeded} (${target.urgency})`
        );
        return jsonResponse({ request: target });
      }

      if (method === 'POST' && pathname === '/api/admin/clear-demo-requests') {
        const body = (await request.json().catch(() => ({}))) as { mode?: string };
        const mode = body.mode === 'all' ? 'all' : 'demo_only';
        const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
        const demoIds = new Set(DEFAULT_REQUESTS.map((r) => r.id));
        const nextRequests = mode === 'all' ? [] : requests.filter((r) => !demoIds.has(r.id));
        const removedCount = requests.length - nextRequests.length;
        await saveCollection(env, 'requests', nextRequests);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          mode === 'all' ? 'ADMIN_CLEAR_ALL_REQUESTS' : 'ADMIN_CLEAR_DEMO_REQUESTS',
          mode === 'all'
            ? `Mengosongkan seluruh permintaan darah (${removedCount} item)`
            : `Menghapus permintaan darah demo (${removedCount} item)`
        );
        return jsonResponse({ ok: true, removedCount, requests: nextRequests });
      }

      if (method === 'GET' && pathname === '/api/admin/export-backup') {
        const donors = await getCollection<Donor[]>(env, 'donors', DEFAULT_DONORS);
        const requests = await getCollection<BloodRequest[]>(env, 'requests', DEFAULT_REQUESTS);
        const bookings = await getCollection<BookingTicket[]>(env, 'bookings', []);
        const events = await getCollection<DonorEvent[]>(env, 'events', DEFAULT_EVENTS);
        const stockData = await getCollection<BloodStockItem[]>(env, 'stockData', DEFAULT_STOCK_DATA);
        const siteSettings = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
        const donationSettings = await getCollection<DonationSettings>(
          env,
          'donationSettings',
          DEFAULT_DONATION_SETTINGS
        );
        const donationComments = await getCollection<DonationComment[]>(env, 'donationComments', []);
        return jsonResponse({
          exportedAt: new Date().toISOString(),
          app: 'NadiDonor',
          donors,
          requests,
          bookings,
          events,
          stockData,
          siteSettings,
          donationSettings,
          donationComments,
        });
      }

      if (method === 'POST' && pathname === '/api/admin/restore-backup') {
        const body = (await request.json().catch(() => ({}))) as {
          donors?: Donor[];
          requests?: BloodRequest[];
          bookings?: BookingTicket[];
          events?: DonorEvent[];
          stockData?: BloodStockItem[];
          siteSettings?: Partial<SiteSettings>;
          donationSettings?: Partial<DonationSettings>;
          donationComments?: DonationComment[];
        };
        const restored: string[] = [];
        if (Array.isArray(body.donors)) {
          await saveCollection(env, 'donors', body.donors);
          restored.push(`pendonor (${body.donors.length})`);
        }
        if (Array.isArray(body.requests)) {
          await saveCollection(env, 'requests', body.requests);
          restored.push(`permintaan (${body.requests.length})`);
        }
        if (Array.isArray(body.bookings)) {
          await saveCollection(env, 'bookings', body.bookings);
          restored.push(`booking (${body.bookings.length})`);
        }
        if (Array.isArray(body.events)) {
          await saveCollection(env, 'events', body.events);
          restored.push(`aksi donor (${body.events.length})`);
        }
        if (Array.isArray(body.stockData) && body.stockData.length > 0) {
          await saveCollection(env, 'stockData', body.stockData);
          restored.push(`stok (${body.stockData.length})`);
        }
        if (body.siteSettings && typeof body.siteSettings === 'object') {
          const current = await getCollection<SiteSettings>(env, 'siteSettings', DEFAULT_SITE_SETTINGS);
          const validated = validateAndMergeSiteSettings(current, body.siteSettings);
          if (validated.settings) {
            await saveCollection(env, 'siteSettings', validated.settings);
            restored.push('pengaturan situs');
          }
        }
        if (body.donationSettings && typeof body.donationSettings === 'object') {
          const current = await getCollection<DonationSettings>(
            env,
            'donationSettings',
            DEFAULT_DONATION_SETTINGS
          );
          const validated = validateAndMergeDonationSettings(current, body.donationSettings);
          if (validated.settings) {
            await saveCollection(env, 'donationSettings', validated.settings);
            restored.push('pengaturan donasi');
          }
        }
        if (Array.isArray(body.donationComments)) {
          await saveCollection(env, 'donationComments', body.donationComments);
          restored.push(`komentar donasi (${body.donationComments.length})`);
        }
        if (restored.length === 0) {
          return jsonResponse({ error: 'Tidak ada data cadangan yang valid di dalam file JSON.' }, 400);
        }
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_RESTORE_BACKUP',
          `Memulihkan cadangan ke database: ${restored.join(', ')}`
        );
        return jsonResponse({ ok: true, restored });
      }

      if (method === 'POST' && pathname === '/api/admin/reset-demo') {
        await saveCollection(env, 'donors', DEFAULT_DONORS);
        await saveCollection(env, 'requests', DEFAULT_REQUESTS);
        await saveCollection(env, 'bookings', []);
        await saveCollection(env, 'events', DEFAULT_EVENTS);
        await saveCollection(env, 'stockData', DEFAULT_STOCK_DATA);
        await appendAuditLog(
          env,
          currentUser.id,
          currentUser.name,
          'ADMIN_RESET_DEMO',
          'Reset data Bursa/UTD ke awal'
        );
        return jsonResponse({
          donors: DEFAULT_DONORS,
          requests: DEFAULT_REQUESTS,
          bookings: [],
          events: DEFAULT_EVENTS,
          stockData: DEFAULT_STOCK_DATA,
        });
      }
    }

    return jsonResponse({ error: 'Endpoint tidak ditemukan.' }, 404);
  } catch (err) {
    console.error('Cloudflare Pages Function error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Terjadi kesalahan pada server.' },
      500
    );
  }
}

export async function runScheduledChatCleanup(env: PagesEnv): Promise<{
  prunedMessagesCount: number;
  prunedConversationsCount: number;
  deletedMediaCount: number;
}> {
  const savedChatSettings = await getCollection<ChatSettings>(
    env,
    'chatSettings',
    DEFAULT_CHAT_SETTINGS
  );
  const defaultHours: ChatAutoDeleteHours =
    parseChatAutoDeleteHours(savedChatSettings.defaultAutoDeleteHours) ?? 168;
  const rawConversations = await getCollection<ChatConversation[]>(env, 'conversations', []);
  const result = pruneExpiredChatConversations(rawConversations, defaultHours);

  if (result.changed) {
    await saveCollection(env, 'conversations', result.conversations);
  }

  let deletedMediaCount = 0;
  const deleteIds = async (ids: string[]) => {
    const validIds = Array.from(
      new Set(ids.filter((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id)))
    );
    if (validIds.length === 0) return;
    if (hasD1Config(env)) {
      await ensureD1Schema(env);
      for (const id of validIds) {
        await queryD1(env, 'DELETE FROM media_assets WHERE id = ?', [id]);
        deletedMediaCount += 1;
      }
    } else {
      for (const id of validIds) {
        if (memMedia.delete(id)) deletedMediaCount += 1;
      }
    }
  };

  if (result.expiredMediaIds.length > 0) {
    await deleteIds(result.expiredMediaIds);
  }

  const referencedIds = new Set<string>();
  for (const c of result.conversations) {
    for (const m of c.messages || []) {
      if (m.imageMediaId) referencedIds.add(m.imageMediaId);
      else if (typeof m.imageUrl === 'string' && m.imageUrl.startsWith('/api/media/')) {
        const derived = m.imageUrl.slice('/api/media/'.length).trim();
        if (derived) referencedIds.add(derived);
      }
    }
  }
  const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  if (hasD1Config(env)) {
    await ensureD1Schema(env);
    const rows = await queryD1<{ id: string }>(
      env,
      `SELECT id FROM media_assets WHERE purpose = 'chat_photo' AND created_at < ? LIMIT 200`,
      [cutoffIso]
    );
    const orphanIds = rows.map((r) => r.id).filter((id) => !referencedIds.has(id));
    if (orphanIds.length > 0) await deleteIds(orphanIds);
  } else {
    for (const [id, asset] of memMedia.entries()) {
      if (
        asset.purpose === 'chat_photo' &&
        !referencedIds.has(id) &&
        asset.created_at < cutoffIso
      ) {
        memMedia.delete(id);
        deletedMediaCount += 1;
      }
    }
  }

  return {
    prunedMessagesCount: result.prunedMessagesCount,
    prunedConversationsCount: result.prunedConversationsCount,
    deletedMediaCount,
  };
}

async function verifyInboundEmailCodeForSender(
  env: PagesEnv,
  senderEmail: string,
  textPayload: string
): Promise<boolean> {
  const codes = extractEmailVerificationCodes(textPayload);
  if (codes.length === 0) return false;

  const nowMs = Date.now();
  const rawChallenges = await getCollection<EmailVerificationChallenge[]>(
    env,
    'emailChallenges',
    []
  );
  const activeChallenges = pruneEmailChallenges(rawChallenges, nowMs);
  const target = activeChallenges.find(
    (c) =>
      c.status === 'pending' &&
      c.email === senderEmail &&
      codes.includes(c.code) &&
      Date.parse(c.expiresAt) > nowMs
  );

  if (!target) return false;

  target.status = 'verified';
  target.verifiedAt = new Date(nowMs).toISOString();
  await saveCollection(env, 'emailChallenges', activeChallenges);
  await appendAuditLog(
    env,
    'system',
    'Email Routing',
    'EMAIL_INBOUND_VERIFIED',
    `Verifikasi email arah balik diterima dari ${senderEmail} (${target.purpose})`
  );
  return true;
}

async function readStreamHeadText(
  stream: ReadableStream<Uint8Array> | undefined,
  maxBytes = 65536
): Promise<string> {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return textDecoder.decode(merged);
}

/**
 * Cloudflare Email Routing Worker handler (invoked from worker.ts export default.email).
 * Receives incoming verification emails sent by users (e.g. to verifikasi@nadidonor.my.id),
 * checks sender authentication headers, extracts the NDV-XXXX-XXXX code, and marks the
 * matching pending challenge in D1 as verified.
 */
export async function handleInboundVerificationEmail(
  message: InboundEmailMessage,
  env: PagesEnv
): Promise<void> {
  const senderEmail = extractBareEmailAddress(message.from || '');
  if (!senderEmail) {
    message.setReject?.('Invalid sender address');
    return;
  }

  // Reject clearly spoofed mail if both SPF and DKIM explicitly fail
  const authResults = (message.headers?.get('authentication-results') || '').toLowerCase();
  if (authResults.includes('spf=fail') && authResults.includes('dkim=fail')) {
    message.setReject?.('Sender authentication failed');
    return;
  }

  const subjectHeader = message.headers?.get('subject') || '';
  const rawHeadText = await readStreamHeadText(message.raw, 65536);
  const combinedText = `${subjectHeader}\n${rawHeadText}`.replace(/=\r?\n/g, '');

  await verifyInboundEmailCodeForSender(env, senderEmail, combinedText);
}

