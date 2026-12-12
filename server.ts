import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { isD1Configured } from './server/d1Client.ts';
import {
  GOOGLE_INTENT_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeGoogleIntent,
  consumeOAuthState,
  createGoogleIntent,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getSession,
  hashPassword,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  sanitizeAvatarUrl,
  saveSession,
  verifyPassword,
  type OAuthPurpose,
} from './server/oauthHelpers.ts';
import {
  appendAuditLog,
  deleteAllChatPhotos,
  deleteMediaAsset,
  deleteMediaAssetsByIds,
  deleteUserInD1,
  getMediaAsset,
  hydrateStoreFromD1,
  listMediaAssets,
  loadStore,
  pruneOrphanChatPhotos,
  saveMediaAsset,
  saveStore,
  toPublicUser,
  type AuthProvider,
  type MediaPurpose,
  type NadiDonorStore,
  type ServerUser,
} from './server/store.ts';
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
} from './src/constants/nadidonor.ts';
import type {
  BloodComponent,
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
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
} from './src/types/nadidonor.ts';
import {
  maskPublicDonationComment,
  validateAndMergeDonationSettings,
} from './src/utils/donation.ts';
import { validateAndMergeChatSettings } from './src/utils/chatSettings.ts';
import {
  computeMessageExpiresAt,
  parseChatAutoDeleteHours,
  pruneExpiredChatConversations,
} from './src/utils/chatRetention.ts';
import {
  extractAdsensePublisherId,
  injectAdsenseIntoHtml,
  resolveAdsensePlacements,
  resolveAdsenseSlots,
  resolveAdsTxtContent,
  sanitizeAdsTxtContent,
  syncAdsTxtWithPublisherId,
} from './src/utils/adsense.ts';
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
} from './src/utils/inboundEmailVerify.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1.5mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

function getCookieStateOptions(callbackPath: string) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: callbackPath,
  };
}

function getAuthenticatedUser(req: Request): ServerUser | null {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) return null;
  const store = loadStore();
  const user = store.users.find((u) => u.id === session.userId) || null;
  if (!user || user.status === 'suspended') return null;
  return user;
}

function requireOriginForMutation(req: Request, res: Response, next: NextFunction): void {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Permintaan ditolak: Origin tidak valid.' });
    return;
  }
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  (req as Request & { currentUser: ServerUser }).currentUser = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak: Khusus Administrator NadiDonor.' });
    return;
  }
  (req as Request & { currentUser: ServerUser }).currentUser = user;
  next();
}

async function verifyTurnstileToken(token: string | undefined, remoteIp?: string): Promise<boolean> {
  const secret = process.env['CLOUDFLARE_TURNSTILE_SECRET_KEY'];
  if (!secret) {
    // Turnstile is optional unless CLOUDFLARE_TURNSTILE_SECRET_KEY is configured
    return true;
  }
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
  } catch (err) {
    console.error('Turnstile verification error:', err);
    return false;
  }
}

function upsertOAuthUser(params: {
  email: string;
  name: string;
  avatarUrl: string;
  provider: AuthProvider;
  emailVerified?: boolean;
}): ServerUser {
  const store = loadStore();
  const normalizedEmail = params.email.trim().toLowerCase();
  const now = new Date().toISOString();

  const adminEmailEnv = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
  const shouldBeAdminByEnv = Boolean(
    adminEmailEnv && params.emailVerified && normalizedEmail === adminEmailEnv
  );

  let user = store.users.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (user) {
    user.name = user.name || params.name;
    user.googleLinked = true;
    if (!user.avatarUrl && params.avatarUrl) {
      user.avatarUrl = sanitizeAvatarUrl(params.avatarUrl) || '';
    }
    if (shouldBeAdminByEnv) {
      user.role = 'admin';
    }
    if (user.linkedDonorId && user.avatarUrl) {
      const linked = store.donors.find((d) => d.id === user!.linkedDonorId);
      if (linked && !linked.avatarUrl) {
        linked.avatarUrl = user.avatarUrl;
      }
    }
    user.lastLoginAt = now;
    user.updatedAt = now;
    appendAuditLog(store, user.id, user.name, 'OAUTH_LOGIN', `Masuk via ${params.provider}`);
    saveStore(store);
    return user;
  }

  const isFirstUser = store.users.length === 0;
  user = {
    id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name: params.name.trim() || normalizedEmail.split('@')[0],
    email: normalizedEmail,
    avatarUrl: sanitizeAvatarUrl(params.avatarUrl) || '',
    role: shouldBeAdminByEnv || isFirstUser ? 'admin' : 'user',
    status: 'active',
    provider: params.provider,
    googleLinked: true,
    turnstileVerified: true,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };
  store.users.unshift(user);
  appendAuditLog(
    store,
    user.id,
    user.name,
    'OAUTH_REGISTER',
    `Registrasi akun baru via ${params.provider} (${user.role})`
  );
  saveStore(store);
  return user;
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

function syncUserToLinkedDonor(store: ReturnType<typeof loadStore>, user: ServerUser): void {
  const linked = store.donors.find(
    (d) => d.id === user.linkedDonorId || d.ownerUserId === user.id
  );
  if (!linked) return;
  linked.ownerUserId = user.id;
  if (user.name) linked.name = user.name;
  if (user.city) linked.city = user.city;
  if (user.bloodType) linked.bloodType = user.bloodType;
  if (user.phone !== undefined) linked.phone = user.phone;
  if (user.avatarUrl !== undefined) linked.avatarUrl = user.avatarUrl;
  if (typeof user.donorAvailable === 'boolean') linked.donorAvailable = user.donorAvailable;
  if (user.donorUnavailableReason !== undefined) {
    linked.donorUnavailableReason = user.donorUnavailableReason;
  }
  if (typeof user.hideOnLeaderboard === 'boolean') {
    linked.hideOnLeaderboard = user.hideOnLeaderboard;
  }
}

function syncDonorToOwnerUser(store: ReturnType<typeof loadStore>, donor: Donor): void {
  const owner = store.users.find(
    (u) => u.linkedDonorId === donor.id || (donor.ownerUserId && u.id === donor.ownerUserId)
  );
  if (!owner) return;
  owner.linkedDonorId = donor.id;
  owner.name = donor.name;
  owner.city = donor.city;
  owner.bloodType = donor.bloodType;
  owner.phone = donor.phone;
  if (donor.avatarUrl !== undefined) owner.avatarUrl = donor.avatarUrl;
  if (typeof donor.donorAvailable === 'boolean') owner.donorAvailable = donor.donorAvailable;
  if (donor.donorUnavailableReason !== undefined) {
    owner.donorUnavailableReason = donor.donorUnavailableReason;
  }
  if (typeof donor.hideOnLeaderboard === 'boolean') {
    owner.hideOnLeaderboard = donor.hideOnLeaderboard;
  }
  owner.updatedAt = new Date().toISOString();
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
  if (input.inboundVerifyEmail !== undefined) {
    const raw = typeof input.inboundVerifyEmail === 'string' ? input.inboundVerifyEmail.trim().toLowerCase() : '';
    if (raw) {
      const normalized = normalizeVerifyEmail(raw);
      if (!normalized) {
        return { error: 'Format alamat email verifikasi masuk tidak valid (contoh: verifikasi@nadidonor.my.id).' };
      }
      next.inboundVerifyEmail = normalized;
    } else {
      next.inboundVerifyEmail = '';
    }
  }
  if (input.showStockMonitor !== undefined) {
    next.showStockMonitor = Boolean(input.showStockMonitor);
  }

  return { settings: next };
}

function verifyImageMagicBytes(
  buffer: Buffer,
  declaredMime: 'image/png' | 'image/jpeg' | 'image/webp'
): boolean {
  if (buffer.length < 12) return false;
  if (declaredMime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (declaredMime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (declaredMime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

// =========================================================================
// 1. AUTH ENDPOINTS (GOOGLE OAUTH + EMAIL/PASSWORD + OPTIONAL TURNSTILE)
// =========================================================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    runtime: 'node-dev',
    framework: 'express',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/config', (_req, res) => {
  const store = loadStore();
  const inboundVerifyEmail = resolveInboundVerifyEmail(
    store.siteSettings?.inboundVerifyEmail,
    process.env['INBOUND_VERIFY_EMAIL'],
    store.siteSettings?.canonicalUrl
  );
  res.json({
    googleConfigured: Boolean(process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']),
    d1Configured: isD1Configured(),
    qrConfigured: Boolean(process.env['GARISKODE_API_KEY']),
    turnstileSiteKey: (
      process.env['VITE_CLOUDFLARE_TURNSTILE_SITE_KEY'] ||
      process.env['CLOUDFLARE_TURNSTILE_SITE_KEY'] ||
      ''
    ).trim(),
    turnstileEnforced: Boolean((process.env['CLOUDFLARE_TURNSTILE_SECRET_KEY'] || '').trim()),
    hasAdmin: store.users.some((u) => u.role === 'admin'),
    inboundVerifyEmail,
  });
});

app.get('/api/auth/status', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.json({ authenticated: false, user: null });
    return;
  }
  res.json({ authenticated: true, user: toPublicUser(user) });
});

// Google OAuth URL (?purpose=login | link_register | password_reset)
app.get('/api/auth/google/url', (req, res) => {
  const clientId = process.env['GOOGLE_CLIENT_ID'];
  if (!clientId || !process.env['GOOGLE_CLIENT_SECRET']) {
    res.status(500).json({
      error: 'Layanan login Google belum aktif pada server ini.',
    });
    return;
  }

  const rawPurpose = typeof req.query['purpose'] === 'string' ? req.query['purpose'] : 'login';
  const purpose: OAuthPurpose =
    rawPurpose === 'link_register' || rawPurpose === 'password_reset' ? rawPurpose : 'login';

  const redirectUri = getRedirectUri('/auth/callback/google', req);
  const { state, nonce } = createOAuthState('google', redirectUri, purpose);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...getCookieStateOptions('/auth/callback/google'),
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

// Google OAuth Callback
app.get(['/auth/callback/google', '/auth/callback/google/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, getCookieStateOptions('/auth/callback/google'));

  const verifiedState = consumeOAuthState(state, stateNonce, 'google');
  if (error || !code || !verifiedState) {
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Sesi autentikasi Google tidak valid.'));
    return;
  }

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env['GOOGLE_CLIENT_ID'] || '',
        client_secret: process.env['GOOGLE_CLIENT_SECRET'] || '',
        code,
        redirect_uri: verifiedState.redirectUri,
      }),
    });

    const tokenData = (await tokenResp.json()) as { access_token?: string; error?: string };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Google token exchange failed');
    }

    const userInfoResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = (await userInfoResp.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!userInfoResp.ok || !profile.email) {
      throw new Error('Gagal membaca profil akun Google');
    }

    const normalizedEmail = profile.email.trim().toLowerCase();
    const cleanAvatar = sanitizeAvatarUrl(profile.picture || '') || '';

    if (verifiedState.purpose === 'link_register') {
      if (!profile.email_verified) {
        res
          .status(400)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Email Google Anda belum terverifikasi.'));
        return;
      }
      const store = loadStore();
      if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
        res
          .status(409)
          .type('html')
          .send(
            renderOAuthCallbackHtml(
              false,
              'Email Google tersebut sudah terdaftar. Silakan masuk akun atau reset kata sandi.'
            )
          );
        return;
      }

      const intentToken = createGoogleIntent({
        purpose: 'link_register',
        email: normalizedEmail,
        name: (profile.name || normalizedEmail.split('@')[0]).trim(),
        avatarUrl: cleanAvatar,
      });
      res.cookie(GOOGLE_INTENT_COOKIE_NAME, intentToken, {
        ...getCookieStateOptions('/api/auth'),
        maxAge: 10 * 60 * 1000,
      });
      res.type('html').send(
        renderOAuthCallbackHtml(true, undefined, {
          type: 'GOOGLE_LINK_READY',
          email: normalizedEmail,
          name: (profile.name || '').trim(),
          avatarUrl: cleanAvatar,
        })
      );
      return;
    }

    if (verifiedState.purpose === 'password_reset') {
      if (!profile.email_verified) {
        res
          .status(400)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Email Google Anda belum terverifikasi.'));
        return;
      }
      const store = loadStore();
      const targetUser = store.users.find((u) => u.email.toLowerCase() === normalizedEmail);
      if (!targetUser) {
        res
          .status(404)
          .type('html')
          .send(
            renderOAuthCallbackHtml(
              false,
              'Email Google tersebut belum terdaftar di NadiDonor. Silakan daftar akun baru.'
            )
          );
        return;
      }
      if (targetUser.status === 'suspended') {
        res
          .status(403)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Akun Anda sedang dinonaktifkan oleh Admin.'));
        return;
      }

      const intentToken = createGoogleIntent({
        purpose: 'password_reset',
        email: targetUser.email,
        name: targetUser.name,
        avatarUrl: targetUser.avatarUrl || cleanAvatar,
        userId: targetUser.id,
      });
      res.cookie(GOOGLE_INTENT_COOKIE_NAME, intentToken, {
        ...getCookieStateOptions('/api/auth'),
        maxAge: 10 * 60 * 1000,
      });
      res.type('html').send(
        renderOAuthCallbackHtml(true, undefined, {
          type: 'GOOGLE_RESET_READY',
          email: targetUser.email,
        })
      );
      return;
    }

    const user = upsertOAuthUser({
      email: normalizedEmail,
      name: profile.name || normalizedEmail.split('@')[0],
      avatarUrl: cleanAvatar,
      provider: 'google',
      emailVerified: Boolean(profile.email_verified),
    });

    if (user.status === 'suspended') {
      res.status(403).type('html').send(renderOAuthCallbackHtml(false, 'Akun Anda sedang dinonaktifkan oleh Admin.'));
      return;
    }

    const sessionId = saveSession(user.id, 'google');
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Gagal memproses autentikasi Google.'));
  }
});

// Register with Email + Password (supports verified Google account link OR verified Inbound Email challenge)
app.post('/api/auth/register', requireOriginForMutation, async (req, res) => {
  const body = req.body as {
    name?: unknown;
    email?: unknown;
    password?: unknown;
    bloodType?: unknown;
    city?: unknown;
    phone?: unknown;
    donorAvailable?: unknown;
    donorUnavailableReason?: unknown;
    turnstileToken?: unknown;
    claimDonorId?: unknown;
  };

  const intentToken = req.cookies?.[GOOGLE_INTENT_COOKIE_NAME] as string | undefined;
  const googleIntent = consumeGoogleIntent(intentToken, 'link_register');
  if (intentToken) {
    res.clearCookie(GOOGLE_INTENT_COOKIE_NAME, getCookieStateOptions('/api/auth'));
  }

  const store = loadStore();
  let verifiedEmailChallenge: EmailVerificationChallenge | null = null;
  if (!googleIntent) {
    const challengeCookieId = req.cookies?.[EMAIL_CHALLENGE_COOKIE_NAME] as string | undefined;
    const activeChallenges = pruneEmailChallenges(store.emailChallenges || []);
    const nowMs = Date.now();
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

  if (!googleIntent && !verifiedEmailChallenge) {
    res.status(400).json({
      error:
        'Wajib memverifikasi email melalui akun Google atau verifikasi kirim email arah balik terlebih dahulu.',
    });
    return;
  }

  const verifiedEmail = (googleIntent?.email || verifiedEmailChallenge?.email || '').trim().toLowerCase();
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim()
      : (googleIntent?.name || '').trim();
  const email = verifiedEmail;
  const password = typeof body.password === 'string' ? body.password : '';
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

  if (typeof body.email === 'string' && body.email.trim() && body.email.trim().toLowerCase() !== email) {
    res.status(400).json({
      error: 'Alamat email harus sama persis dengan email yang sudah diverifikasi.',
    });
    return;
  }

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Nama lengkap minimal 2 karakter (maks. 80).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Format email tidak valid.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  const turnstileOk = await verifyTurnstileToken(turnstileToken, req.ip);
  if (!turnstileOk) {
    res.status(400).json({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' });
    return;
  }

  if (store.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
    return;
  }

  // Consume email verification challenge single-use atomically
  if (verifiedEmailChallenge) {
    store.emailChallenges = pruneEmailChallenges(store.emailChallenges || []).filter(
      (c) => c.id !== verifiedEmailChallenge!.id
    );
    res.clearCookie(EMAIL_CHALLENGE_COOKIE_NAME, getCookieStateOptions('/api/auth'));
  }

  const now = new Date().toISOString();
  const bloodType =
    typeof body.bloodType === 'string' && BLOOD_TYPES.includes(body.bloodType as BloodType)
      ? (body.bloodType as BloodType)
      : 'O+';

  const adminEmailEnv = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
  const shouldBeAdminByEnv = Boolean(adminEmailEnv && email === adminEmailEnv);
  const isFirstUser = store.users.length === 0;

  const newUser: ServerUser = {
    id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name,
    email,
    avatarUrl: googleIntent?.avatarUrl || '',
    role: shouldBeAdminByEnv || isFirstUser ? 'admin' : 'user',
    status: 'active',
    provider: 'email',
    googleLinked: Boolean(googleIntent),
    passwordHash: hashPassword(password),
    bloodType,
    city: typeof body.city === 'string' && body.city.trim() ? body.city.trim().slice(0, 80) : 'Kab. Landak',
    phone: typeof body.phone === 'string' ? body.phone.trim().slice(0, 24) : '',
    donorAvailable: typeof body.donorAvailable === 'boolean' ? body.donorAvailable : true,
    donorUnavailableReason:
      typeof body.donorUnavailableReason === 'string'
        ? body.donorUnavailableReason.trim().slice(0, 160)
        : '',
    turnstileVerified: Boolean(process.env['CLOUDFLARE_TURNSTILE_SECRET_KEY']),
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };

  const claimDonorId = typeof body.claimDonorId === 'string' ? body.claimDonorId.trim() : '';
  let claimedDonor: Donor | null = null;
  let claimNotice = '';
  if (claimDonorId) {
    const targetDonor = store.donors.find((d) => d.id === claimDonorId);
    const alreadyLinked = Boolean(
      targetDonor &&
        (targetDonor.ownerUserId || store.users.some((u) => u.linkedDonorId === targetDonor.id))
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
    } else {
      claimNotice = 'Kartu pendonor tersebut sudah dimiliki oleh akun lain atau tidak ditemukan.';
    }
  }

  store.users.unshift(newUser);
  appendAuditLog(
    store,
    newUser.id,
    newUser.name,
    'USER_REGISTER',
    `Pendaftaran akun baru dengan sandi & tautan Google (${newUser.role})${
      claimedDonor ? ` + klaim kartu ${claimedDonor.id}` : ''
    }`
  );
  saveStore(store);

  const sessionId = saveSession(newUser.id, 'email');
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.status(201).json({
    user: toPublicUser(newUser),
    claimedDonor,
    claimNotice: claimNotice || undefined,
  });
});

// Reset Password directly after verifying Google ownership
app.post('/api/auth/reset-password-google', requireOriginForMutation, async (req, res) => {
  const body = req.body as { newPassword?: unknown; turnstileToken?: unknown };
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

  const intentToken = req.cookies?.[GOOGLE_INTENT_COOKIE_NAME] as string | undefined;
  const resetIntent = consumeGoogleIntent(intentToken, 'password_reset');
  res.clearCookie(GOOGLE_INTENT_COOKIE_NAME, getCookieStateOptions('/api/auth'));

  if (!resetIntent) {
    res.status(401).json({
      error: 'Verifikasi akun Google untuk reset sandi telah kedaluwarsa. Silakan ulangi verifikasi Google.',
    });
    return;
  }

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    return;
  }

  const turnstileOk = await verifyTurnstileToken(turnstileToken, req.ip);
  if (!turnstileOk) {
    res.status(400).json({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' });
    return;
  }

  const store = loadStore();
  const user = store.users.find(
    (u) =>
      (resetIntent.userId && u.id === resetIntent.userId) ||
      u.email.toLowerCase() === resetIntent.email.toLowerCase()
  );

  if (!user) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' });
    return;
  }

  const now = new Date().toISOString();
  user.passwordHash = hashPassword(newPassword);
  user.googleLinked = true;
  user.updatedAt = now;
  user.lastLoginAt = now;

  appendAuditLog(
    store,
    user.id,
    user.name,
    'PASSWORD_RESET_GOOGLE',
    `Reset kata sandi melalui verifikasi Google (${user.email})`
  );
  saveStore(store);

  const sessionId = saveSession(user.id, 'email');
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ user: toPublicUser(user) });
});

// Start an Inbound ("Reverse") Email Verification Challenge (zero-cost OTP alternative)
app.post('/api/auth/email-challenge/start', requireOriginForMutation, (req, res) => {
  const body = req.body as { email?: unknown; purpose?: unknown };
  const email = normalizeVerifyEmail(body.email);
  const purpose: EmailChallengePurpose =
    body.purpose === 'reset_password' ? 'reset_password' : 'register';

  if (!email) {
    res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
    return;
  }

  const store = loadStore();
  const existingUser = store.users.find((u) => u.email.toLowerCase() === email);

  if (purpose === 'register' && existingUser) {
    res.status(409).json({
      error: 'Email tersebut sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.',
    });
    return;
  }

  if (purpose === 'reset_password') {
    if (!existingUser) {
      res.status(404).json({ error: 'Email tersebut belum terdaftar di NadiDonor.' });
      return;
    }
    if (existingUser.status === 'suspended') {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' });
      return;
    }
  }

  const nowMs = Date.now();
  const activeChallenges = pruneEmailChallenges(store.emailChallenges || [], nowMs).filter(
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

  store.emailChallenges = [challenge, ...activeChallenges].slice(0, 150);
  saveStore(store);

  const recipientEmail = resolveInboundVerifyEmail(
    store.siteSettings?.inboundVerifyEmail,
    process.env.INBOUND_VERIFY_EMAIL,
    store.siteSettings?.canonicalUrl
  );

  res.cookie(EMAIL_CHALLENGE_COOKIE_NAME, challenge.id, {
    ...BASE_COOKIE_OPTIONS,
    path: '/api/auth',
    maxAge: EMAIL_CHALLENGE_TTL_MS,
  });

  res.status(201).json({
    challengeId: challenge.id,
    code: challenge.code,
    email: challenge.email,
    purpose: challenge.purpose,
    recipientEmail,
    expiresAt: challenge.expiresAt,
  });
});

// Poll Inbound Email Verification Challenge status (bound to HttpOnly challenge cookie)
app.get('/api/auth/email-challenge/status', (req, res) => {
  const cookieId = req.cookies?.[EMAIL_CHALLENGE_COOKIE_NAME] as string | undefined;
  const queryId = typeof req.query.id === 'string' ? req.query.id.trim() : '';

  if (!cookieId || (queryId && queryId !== cookieId)) {
    res.json({ status: 'expired' });
    return;
  }

  const store = loadStore();
  const nowMs = Date.now();
  const activeChallenges = pruneEmailChallenges(store.emailChallenges || [], nowMs);
  const challenge = activeChallenges.find((c) => c.id === cookieId);

  if (!challenge || Date.parse(challenge.expiresAt) <= nowMs) {
    res.json({ status: 'expired' });
    return;
  }

  res.json({
    status: challenge.status,
    email: challenge.email,
    purpose: challenge.purpose,
    expiresAt: challenge.expiresAt,
    verifiedAt: challenge.verifiedAt || null,
  });
});

// Reset Password after verifying email ownership via Inbound ("Reverse") Email
app.post('/api/auth/reset-password-email', requireOriginForMutation, async (req, res) => {
  const body = req.body as { newPassword?: unknown; turnstileToken?: unknown };
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

  const challengeCookieId = req.cookies?.[EMAIL_CHALLENGE_COOKIE_NAME] as string | undefined;
  if (!challengeCookieId) {
    res.status(401).json({
      error: 'Sesi verifikasi email tidak ditemukan atau kedaluwarsa. Silakan ulangi verifikasi email.',
    });
    return;
  }

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    return;
  }

  const turnstileOk = await verifyTurnstileToken(turnstileToken, req.ip);
  if (!turnstileOk) {
    res.status(400).json({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' });
    return;
  }

  const store = loadStore();
  const nowMs = Date.now();
  const activeChallenges = pruneEmailChallenges(store.emailChallenges || [], nowMs);
  const matched = activeChallenges.find(
    (c) =>
      c.id === challengeCookieId &&
      c.purpose === 'reset_password' &&
      c.status === 'verified' &&
      Date.parse(c.expiresAt) > nowMs
  );

  if (!matched) {
    res.clearCookie(EMAIL_CHALLENGE_COOKIE_NAME, getCookieStateOptions('/api/auth'));
    res.status(401).json({
      error: 'Verifikasi email belum diterima atau sudah kedaluwarsa. Silakan kirim ulang email verifikasi.',
    });
    return;
  }

  // Atomically consume single-use challenge
  store.emailChallenges = activeChallenges.filter((c) => c.id !== matched.id);
  res.clearCookie(EMAIL_CHALLENGE_COOKIE_NAME, getCookieStateOptions('/api/auth'));

  const user = store.users.find((u) => u.email.toLowerCase() === matched.email.toLowerCase());
  if (!user) {
    saveStore(store);
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }
  if (user.status === 'suspended') {
    saveStore(store);
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' });
    return;
  }

  const now = new Date().toISOString();
  user.passwordHash = hashPassword(newPassword);
  user.updatedAt = now;
  user.lastLoginAt = now;

  appendAuditLog(
    store,
    user.id,
    user.name,
    'PASSWORD_RESET_EMAIL',
    `Reset kata sandi melalui verifikasi email arah balik (${user.email})`
  );
  saveStore(store);

  const sessionId = saveSession(user.id, 'email');
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ user: toPublicUser(user) });
});

// Optional authenticated webhook for forwarding inbound emails from external Email Workers
app.post('/api/webhooks/inbound-email', (req, res) => {
  const configuredSecret = (process.env.INBOUND_EMAIL_WEBHOOK_SECRET || '').trim();
  if (!configuredSecret) {
    res.status(503).json({ error: 'Webhook email belum dikonfigurasi.' });
    return;
  }

  const authHeader = String(req.headers.authorization || '');
  const providedSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const expectedBuf = Buffer.from(configuredSecret, 'utf8');
  const providedBuf = Buffer.from(providedSecret, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    res.status(401).json({ error: 'Token webhook tidak valid.' });
    return;
  }

  const body = req.body as { from?: unknown; subject?: unknown; text?: unknown; html?: unknown };
  const senderEmail = extractBareEmailAddress(typeof body.from === 'string' ? body.from : '');
  if (!senderEmail) {
    res.status(400).json({ error: 'Alamat pengirim tidak valid.' });
    return;
  }

  const combinedText = [
    typeof body.subject === 'string' ? body.subject : '',
    typeof body.text === 'string' ? body.text : '',
    typeof body.html === 'string' ? body.html : '',
  ]
    .join('\n')
    .slice(0, 65536)
    .replace(/=\r?\n/g, '');

  const codes = extractEmailVerificationCodes(combinedText);
  if (codes.length === 0) {
    res.json({ ok: true, matched: false });
    return;
  }

  const store = loadStore();
  const nowMs = Date.now();
  const activeChallenges = pruneEmailChallenges(store.emailChallenges || [], nowMs);
  const target = activeChallenges.find(
    (c) =>
      c.status === 'pending' &&
      c.email === senderEmail &&
      codes.includes(c.code) &&
      Date.parse(c.expiresAt) > nowMs
  );

  if (!target) {
    res.json({ ok: true, matched: false });
    return;
  }

  target.status = 'verified';
  target.verifiedAt = new Date(nowMs).toISOString();
  store.emailChallenges = activeChallenges;
  appendAuditLog(
    store,
    'system',
    'Email Routing',
    'EMAIL_INBOUND_VERIFIED',
    `Verifikasi email arah balik diterima dari ${senderEmail} (${target.purpose})`
  );
  saveStore(store);

  res.json({ ok: true, matched: true });
});

// Login with Email + Password
app.post('/api/auth/login', requireOriginForMutation, async (req, res) => {
  const body = req.body as {
    email?: unknown;
    password?: unknown;
    turnstileToken?: unknown;
  };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

  if (!email || !password) {
    res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    return;
  }

  const turnstileOk = await verifyTurnstileToken(turnstileToken, req.ip);
  if (!turnstileOk) {
    res.status(400).json({ error: 'Verifikasi keamanan gagal atau belum diselesaikan.' });
    return;
  }

  const store = loadStore();
  const user = store.users.find((u) => u.email.toLowerCase() === email);
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Email atau kata sandi salah.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' });
    return;
  }

  user.lastLoginAt = new Date().toISOString();
  appendAuditLog(store, user.id, user.name, 'USER_LOGIN', 'Masuk dengan Email & Kata Sandi');
  saveStore(store);

  const sessionId = saveSession(user.id, 'email');
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ user: toPublicUser(user) });
});

app.post('/api/auth/logout', requireOriginForMutation, (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// =========================================================================
// 2. CLOUDFLARE D1 MEDIA STORAGE (PHOTOS & SUPPORTING IMAGES)
// =========================================================================

app.post('/api/media/upload', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as {
    dataUrl?: unknown;
    filename?: unknown;
    purpose?: unknown;
  };

  if (typeof body.dataUrl !== 'string') {
    res.status(400).json({ error: 'Data gambar wajib dikirim.' });
    return;
  }

  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    body.dataUrl.trim()
  );
  if (!match) {
    res.status(400).json({ error: 'Format gambar harus PNG, JPEG, atau WEBP (base64).' });
    return;
  }

  const rawMime = match[1].toLowerCase();
  const mimeType: 'image/png' | 'image/jpeg' | 'image/webp' =
    rawMime === 'image/jpg' ? 'image/jpeg' : (rawMime as 'image/png' | 'image/jpeg' | 'image/webp');
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length === 0 || buffer.length > 512 * 1024) {
    res.status(400).json({ error: 'Ukuran gambar maksimal 512 KB setelah kompresi.' });
    return;
  }

  if (!verifyImageMagicBytes(buffer, mimeType)) {
    res.status(400).json({ error: 'Header berkas gambar tidak cocok dengan tipe file.' });
    return;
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

  const id = `MED-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const createdAt = new Date().toISOString();

  try {
    const result = await saveMediaAsset({
      id,
      ownerUserId: currentUser.id,
      purpose,
      filename: safeFilename,
      mimeType,
      byteSize: buffer.length,
      dataBase64: buffer.toString('base64'),
      createdAt,
    });

    const store = loadStore();
    appendAuditLog(
      store,
      currentUser.id,
      currentUser.name,
      'MEDIA_UPLOAD',
      `Unggah ${purpose} (${Math.round(buffer.length / 1024)} KB) ke ${result.storage}`
    );
    saveStore(store);

    res.status(201).json({
      id,
      url: `/api/media/${id}`,
      mimeType,
      byteSize: buffer.length,
      storage: result.storage,
    });
  } catch (err) {
    console.error('Failed to store media:', err);
    res.status(500).json({ error: 'Gagal menyimpan berkas gambar.' });
  }
});

app.get('/api/media/:id', async (req, res) => {
  const id = req.params['id'];
  try {
    const asset = await getMediaAsset(id);
    if (!asset) {
      res.status(404).json({ error: 'Media tidak ditemukan.' });
      return;
    }
    const buf = Buffer.from(asset.dataBase64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    console.error('Failed to load media from D1:', err);
    res.status(500).json({ error: 'Gagal mengambil media.' });
  }
});

app.delete('/api/media/:id', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const id = req.params['id'];
  try {
    const asset = await getMediaAsset(id);
    if (!asset) {
      res.status(404).json({ error: 'Media tidak ditemukan.' });
      return;
    }
    if (currentUser.role !== 'admin' && asset.ownerUserId !== currentUser.id) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus media ini.' });
      return;
    }
    await deleteMediaAsset(id);
    const store = loadStore();
    appendAuditLog(store, currentUser.id, currentUser.name, 'MEDIA_DELETE', `Hapus media ${id}`);
    saveStore(store);
    res.json({ ok: true });
  } catch (err) {
    console.error('Failed to delete media:', err);
    res.status(500).json({ error: 'Gagal menghapus media.' });
  }
});

// =========================================================================
// 2B. GARISKODE QR GENERATOR PROXY (KEEP API KEY SERVER-SIDE)
// =========================================================================

const qrCacheGlobal = globalThis as typeof globalThis & {
  __nadidonorQrCache?: Map<string, { buffer: Buffer; expiresAt: number }>;
};
const qrCache = (qrCacheGlobal.__nadidonorQrCache ??= new Map());

app.get('/api/qr', async (req, res) => {
  const apiKey = (process.env['GARISKODE_API_KEY'] || '').trim();
  if (!apiKey) {
    res.status(503).json({ error: 'GARISKODE_API_KEY belum dikonfigurasi di Settings > Secrets.' });
    return;
  }

  const rawData = typeof req.query['data'] === 'string' ? req.query['data'].trim() : '';
  if (!rawData || rawData.length > 500) {
    res.status(400).json({ error: 'Parameter data QR wajib diisi (maks. 500 karakter).' });
    return;
  }

  const parsedSize = Number(req.query['size']);
  const size = Number.isFinite(parsedSize) ? Math.max(100, Math.min(600, Math.round(parsedSize))) : 300;

  const parsedMargin = Number(req.query['margin']);
  const margin = Number.isFinite(parsedMargin) ? Math.max(0, Math.min(20, Math.round(parsedMargin))) : 4;

  const cacheKey = `${size}:${margin}:${rawData}`;
  const now = Date.now();
  const cached = qrCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(cached.buffer);
    return;
  }

  try {
    const upstreamUrl = new URL('https://gariskode.my.id/api/qr');
    upstreamUrl.searchParams.set('data', rawData);
    upstreamUrl.searchParams.set('size', String(size));
    upstreamUrl.searchParams.set('margin', String(margin));
    upstreamUrl.searchParams.set('format', 'png');
    upstreamUrl.searchParams.set('key', apiKey);

    const upstream = await fetch(upstreamUrl.toString());
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/')) {
      res.status(502).json({ error: 'Gagal menghasilkan QR code dari GarisKode API.' });
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (qrCache.size >= 200) {
      const oldestKey = qrCache.keys().next().value;
      if (oldestKey) qrCache.delete(oldestKey);
    }
    qrCache.set(cacheKey, { buffer: buf, expiresAt: now + 60 * 60 * 1000 });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch (err) {
    console.error('GarisKode QR proxy error:', err);
    res.status(500).json({ error: 'Kesalahan jaringan saat menghubungi GarisKode QR API.' });
  }
});

// =========================================================================
// 3. USER PROFILE EDITING (NAME, PHOTO, BIODATA) & FIRST-RUN ADMIN CLAIM
// =========================================================================

app.patch('/api/user/profile', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as {
    name?: unknown;
    avatarUrl?: unknown;
    phone?: unknown;
    city?: unknown;
    bloodType?: unknown;
    donorAvailable?: unknown;
    donorUnavailableReason?: unknown;
    hideOnLeaderboard?: unknown;
  };

  const store = loadStore();
  const user = store.users.find((u) => u.id === currentUser.id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 80) {
      res.status(400).json({ error: 'Nama tampilan harus 2-80 karakter.' });
      return;
    }
    user.name = body.name.trim();
  }

  if (body.avatarUrl !== undefined) {
    const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
    if (cleanAvatar === null) {
      res.status(400).json({
        error: 'Format foto profil tidak valid. Unggah foto PNG/JPEG/WEBP atau tautan HTTPS.',
      });
      return;
    }
    user.avatarUrl = cleanAvatar;
  }

  if (body.phone !== undefined && typeof body.phone === 'string') {
    user.phone = body.phone.trim().slice(0, 24);
  }
  if (body.city !== undefined && typeof body.city === 'string') {
    user.city = body.city.trim().slice(0, 80);
  }
  if (
    body.bloodType !== undefined &&
    typeof body.bloodType === 'string' &&
    BLOOD_TYPES.includes(body.bloodType as BloodType)
  ) {
    user.bloodType = body.bloodType as BloodType;
  }
  if (typeof body.donorAvailable === 'boolean') {
    user.donorAvailable = body.donorAvailable;
  }
  if (typeof body.donorUnavailableReason === 'string') {
    user.donorUnavailableReason = body.donorUnavailableReason.trim().slice(0, 160);
  }
  if (typeof body.hideOnLeaderboard === 'boolean') {
    user.hideOnLeaderboard = body.hideOnLeaderboard;
  }

  user.updatedAt = new Date().toISOString();
  syncUserToLinkedDonor(store, user);
  appendAuditLog(
    store,
    user.id,
    user.name,
    'PROFILE_UPDATE',
    `Memperbarui profil & status donor (${user.donorAvailable === false ? 'Nonaktif / Tidak Bisa Donor' : 'Aktif'})`
  );
  saveStore(store);
  res.json({ user: toPublicUser(user) });
});

// =========================================================================
// 4. PLATFORM DATA API (BURSA, DONORS, REQUESTS, BOOKINGS, STOCK)
// =========================================================================

app.get('/api/site-settings', (_req, res) => {
  const store = loadStore();
  res.json({ siteSettings: store.siteSettings || DEFAULT_SITE_SETTINGS });
});

app.get('/api/data', (req, res) => {
  const store = loadStore();
  const currentUser = getAuthenticatedUser(req);
  const isAdmin = currentUser?.role === 'admin';

  const safeDonors = store.donors.map((d) => {
    const owner = store.users.find((u) => u.linkedDonorId === d.id || u.id === d.ownerUserId);
    const creator = d.createdByUserId
      ? store.users.find((u) => u.id === d.createdByUserId)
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

  res.json({
    donors: safeDonors,
    requests: store.requests,
    bookings: store.bookings,
    events: Array.isArray(store.events) ? store.events : DEFAULT_EVENTS,
    stockData: store.stockData,
    siteSettings: store.siteSettings || DEFAULT_SITE_SETTINGS,
    donationSettings: store.donationSettings || DEFAULT_DONATION_SETTINGS,
    chatSettings: store.chatSettings || DEFAULT_CHAT_SETTINGS,
  });
});

function canonicalPhoneKey(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '';
  if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
  if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
  return digits;
}

app.post('/api/donors', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const b = req.body as Partial<{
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

  const store = loadStore();
  const ownerRecord = store.users.find((u) => u.id === currentUser.id);
  const hasExistingCard = Boolean(
    ownerRecord?.linkedDonorId && store.donors.some((d) => d.id === ownerRecord.linkedDonorId)
  );
  const wantsPersonalLink =
    b.manualByAdmin === true
      ? false
      : typeof b.linkToMyAccount === 'boolean'
        ? b.linkToMyAccount
        : !hasExistingCard;

  if (wantsPersonalLink && hasExistingCard) {
    res.status(400).json({
      error: 'Akun Anda sudah memiliki Kartu Pendonor pribadi. Nonaktifkan tautan pribadi untuk menambah pendonor direktori.',
    });
    return;
  }

  const cleanName = typeof b.name === 'string' ? b.name.trim().slice(0, 100) : '';
  const cleanPhone = typeof b.phone === 'string' ? b.phone.trim().slice(0, 24) : '';
  const phoneKey = canonicalPhoneKey(cleanPhone);
  if (cleanName.length < 2 || !phoneKey) {
    res.status(400).json({ error: 'Nama pendonor (min. 2 huruf) dan nomor HP aktif wajib diisi.' });
    return;
  }

  const cleanNik = typeof b.nik === 'string' ? b.nik.trim() : '';
  if (cleanNik && !/^\d{16}$/.test(cleanNik)) {
    res.status(400).json({ error: 'Jika diisi, NIK harus tepat 16 digit angka.' });
    return;
  }

  const parsedWeight = Number(b.weight);
  const finalWeight = Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 0;
  if (finalWeight > 0 && finalWeight < 45) {
    res.status(400).json({ error: 'Jika diisi, berat badan minimal pendonor adalah 45 kg.' });
    return;
  }

  const normalizedLastDate = b.lastDonorDate ? normalizeDonationDate(b.lastDonorDate) : '';
  if (b.lastDonorDate && !normalizedLastDate) {
    res.status(400).json({ error: 'Tanggal donor terakhir tidak valid.' });
    return;
  }

  const finalBlood: BloodType = BLOOD_TYPES.includes(b.bloodType as BloodType)
    ? (b.bloodType as BloodType)
    : 'O+';
  const finalCity = (typeof b.city === 'string' && b.city.trim() ? b.city.trim() : 'Kab. Landak').slice(
    0,
    80
  );

  // Duplicate phone check (prevents any phone collision)
  const existingByPhone = store.donors.find((d) => canonicalPhoneKey(d.phone) === phoneKey);
  if (existingByPhone) {
    if (b.duplicateStrategy === 'keep_existing') {
      res.status(200).json({
        donor: existingByPhone,
        user: ownerRecord ? toPublicUser(ownerRecord) : undefined,
        keptExisting: true,
        replaced: false,
      });
      return;
    }

    if (b.duplicateStrategy === 'replace_existing') {
      const ownedByAnotherUser =
        Boolean(existingByPhone.ownerUserId) && existingByPhone.ownerUserId !== currentUser.id;
      if (ownedByAnotherUser && currentUser.role !== 'admin') {
        res.status(403).json({
          error: `Nomor HP ini tertaut pada Kartu Pribadi akun lain (${existingByPhone.name}). Hanya pemilik akun atau Admin yang dapat mengganti datanya.`,
        });
        return;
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

      if (wantsPersonalLink && ownerRecord && !existingByPhone.ownerUserId) {
        existingByPhone.ownerUserId = currentUser.id;
        existingByPhone.avatarUrl = existingByPhone.avatarUrl || currentUser.avatarUrl || '';
        ownerRecord.linkedDonorId = existingByPhone.id;
      }
      if (!existingByPhone.createdByUserId) {
        existingByPhone.createdByUserId = currentUser.id;
        existingByPhone.createdByUserName = currentUser.name;
      }
      existingByPhone.phoneOnlyRegistration =
        !existingByPhone.nik && !existingByPhone.dob && !(existingByPhone.weight > 0);
      syncDonorToOwnerUser(store, existingByPhone);
      appendAuditLog(
        store,
        currentUser.id,
        currentUser.name,
        'DONOR_DUPLICATE_REPLACE',
        `Memperbarui data pendonor ${existingByPhone.id} karena nomor HP sama (${cleanPhone})`
      );
      saveStore(store);
      res.status(200).json({
        donor: existingByPhone,
        user: ownerRecord ? toPublicUser(ownerRecord) : undefined,
        replaced: true,
        keptExisting: false,
      });
      return;
    }

    res.status(409).json({
      code: 'DUPLICATE_PHONE',
      error: `Nomor HP ${cleanPhone} sudah terdaftar atas nama ${existingByPhone.name} (${existingByPhone.bloodType}). Pilih data mana yang ingin disimpan.`,
      existingDonor: {
        ...existingByPhone,
        nik: currentUser.role === 'admin' ? existingByPhone.nik : '',
      },
    });
    return;
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const donorId = `ND-2026-${Math.floor(1000 + Math.random() * 9000)}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  const resolvedDonorAvailable =
    typeof b.donorAvailable === 'boolean'
      ? b.donorAvailable
      : wantsPersonalLink && ownerRecord
        ? ownerRecord.donorAvailable !== false
        : true;
  const resolvedUnavailableReason =
    typeof b.donorUnavailableReason === 'string'
      ? b.donorUnavailableReason.trim().slice(0, 160)
      : wantsPersonalLink && ownerRecord
        ? ownerRecord.donorUnavailableReason || ''
        : '';
  const newDonor: Donor = {
    id: donorId,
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

  store.donors.unshift(newDonor);
  if (wantsPersonalLink && ownerRecord) {
    ownerRecord.linkedDonorId = newDonor.id;
    ownerRecord.name = newDonor.name;
    ownerRecord.city = newDonor.city;
    ownerRecord.bloodType = newDonor.bloodType;
    ownerRecord.phone = newDonor.phone;
    ownerRecord.updatedAt = new Date().toISOString();
    appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_REGISTER', `Membuat Kartu Pendonor ${newDonor.id}`);
  } else {
    appendAuditLog(
      store,
      currentUser.id,
      currentUser.name,
      'DONOR_DIRECTORY_CREATE',
      `Menambahkan pendonor direktori ${newDonor.id} (${newDonor.name})`
    );
  }
  saveStore(store);
  res.status(201).json({
    donor: newDonor,
    user: ownerRecord ? toPublicUser(ownerRecord) : undefined,
  });
});

app.post('/api/donors/bulk', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as {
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
    res.status(400).json({ error: 'Daftar pendonor untuk diimpor masih kosong.' });
    return;
  }
  if (body.donors.length > 300) {
    res.status(400).json({ error: 'Maksimal 300 pendonor dalam satu kali impor.' });
    return;
  }

  const defaultCity =
    typeof body.defaultCity === 'string' && body.defaultCity.trim()
      ? body.defaultCity.trim().slice(0, 80)
      : 'Kab. Landak';
  const defaultBloodType: BloodType =
    typeof body.defaultBloodType === 'string' && BLOOD_TYPES.includes(body.defaultBloodType as BloodType)
      ? (body.defaultBloodType as BloodType)
      : 'O+';

  const store = loadStore();
  const todayStr = new Date().toISOString().split('T')[0];
  const existingByPhone = new Map<string, Donor>();
  for (const d of store.donors) {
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
        syncDonorToOwnerUser(store, existing);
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
      id: `ND-2026-${Math.floor(1000 + Math.random() * 9000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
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
    res.status(400).json({ error: 'Tidak ada baris valid (wajib ada Nama dan Nomor HP aktif).' });
    return;
  }

  if (created.length > 0) {
    store.donors = [...created, ...store.donors];
  }
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'DONOR_BULK_IMPORT',
    `Impor pendonor: +${created.length} baru, ${updatedCount} diperbarui, ${keptExistingCount} pertahankan lama, ${skippedCount} dilewati`
  );
  saveStore(store);
  res.status(201).json({
    createdCount: created.length,
    updatedCount,
    keptExistingCount,
    skippedCount,
    donors: created,
  });
});

app.patch('/api/donors/:id', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const donor = store.donors.find((d) => d.id === req.params['id']);
  if (!donor) {
    res.status(404).json({ error: 'Pendonor tidak ditemukan.' });
    return;
  }
  const isOwner =
    currentUser.linkedDonorId === donor.id ||
    (Boolean(donor.ownerUserId) && donor.ownerUserId === currentUser.id);
  const isCreator = Boolean(donor.createdByUserId) && donor.createdByUserId === currentUser.id;

  const b = req.body as Partial<{
    name: string;
    weight: number;
    phone: string;
    city: string;
    lastDonorDate: string;
    bloodType: BloodType;
    donorAvailable: boolean;
    donorUnavailableReason: string;
    hideOnLeaderboard: boolean;
    cardSkin: string;
    recordDonationToday: boolean;
    recordDonation: boolean;
    donationDate: string;
    location: string;
    note: string;
  }>;

  if (b.recordDonationToday || b.recordDonation) {
    if (currentUser.role !== 'admin' && !isOwner) {
      res.status(403).json({ error: 'Hanya pemilik kartu atau Admin yang dapat mencatat riwayat donor.' });
      return;
    }
    const validDate = normalizeDonationDate(b.donationDate);
    if (!validDate) {
      res.status(400).json({ error: 'Tanggal donor tidak valid (maksimal hari ini).' });
      return;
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
      res.status(403).json({ error: 'Hanya pemilik kartu, pembuat data, atau Admin yang dapat mengubah data ini.' });
      return;
    }
    if (typeof b.phone === 'string') {
      const nextPhone = b.phone.trim().slice(0, 24);
      const nextPhoneKey = canonicalPhoneKey(nextPhone);
      if (nextPhoneKey) {
        const conflict = store.donors.find(
          (other) => other.id !== donor.id && canonicalPhoneKey(other.phone) === nextPhoneKey
        );
        if (conflict) {
          res.status(409).json({
            error: `Nomor HP ${nextPhone} sudah digunakan oleh pendonor lain (${conflict.name}).`,
          });
          return;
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
    if (typeof b.hideOnLeaderboard === 'boolean') {
      donor.hideOnLeaderboard = b.hideOnLeaderboard;
    }
    if (
      typeof b.cardSkin === 'string' &&
      (['sync', 'crimson', 'obsidian', 'platinum', 'emerald', 'sapphire', 'gold'] as const).includes(
        b.cardSkin as 'sync' | 'crimson' | 'obsidian' | 'platinum' | 'emerald' | 'sapphire' | 'gold'
      )
    ) {
      donor.cardSkin = b.cardSkin as Donor['cardSkin'];
    }
    syncDonorToOwnerUser(store, donor);
  }

  appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_UPDATE', `Memperbarui pendonor ${donor.id}`);
  saveStore(store);
  res.json({ donor });
});

app.post('/api/donors/:id/claim', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { confirmPhone?: unknown };
  const confirmPhone = typeof body.confirmPhone === 'string' ? body.confirmPhone.trim() : '';

  const store = loadStore();
  const user = store.users.find((u) => u.id === currentUser.id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const hasExistingPersonalCard = Boolean(
    user.linkedDonorId && store.donors.some((d) => d.id === user.linkedDonorId)
  );
  if (hasExistingPersonalCard) {
    res.status(400).json({
      error: `Akun Anda sudah memiliki Kartu Pendonor pribadi (${user.linkedDonorId}).`,
    });
    return;
  }

  const donor = store.donors.find((d) => d.id === req.params['id']);
  if (!donor) {
    res.status(404).json({ error: 'Data pendonor tidak ditemukan.' });
    return;
  }

  const ownedByOther =
    (Boolean(donor.ownerUserId) && donor.ownerUserId !== user.id) ||
    store.users.some((u) => u.id !== user.id && u.linkedDonorId === donor.id);
  if (ownedByOther) {
    res.status(409).json({ error: 'Kartu pendonor ini sudah diklaim dan dimiliki oleh akun lain.' });
    return;
  }

  const donorPhoneKey = canonicalPhoneKey(donor.phone);
  const confirmPhoneKey = canonicalPhoneKey(confirmPhone);
  if (donorPhoneKey && confirmPhoneKey !== donorPhoneKey) {
    res.status(400).json({ error: 'Konfirmasi nomor HP tidak cocok dengan data pendonor yang diklaim.' });
    return;
  }

  const now = new Date().toISOString();
  donor.ownerUserId = user.id;
  donor.avatarUrl = donor.avatarUrl || user.avatarUrl || '';
  donor.phoneOnlyRegistration = false;

  user.linkedDonorId = donor.id;
  if (donor.phone) user.phone = donor.phone;
  if (donor.bloodType) user.bloodType = donor.bloodType;
  if (!user.city && donor.city) user.city = donor.city;
  user.updatedAt = now;

  appendAuditLog(
    store,
    user.id,
    user.name,
    'DONOR_CLAIM',
    `Mengklaim kartu pendonor ${donor.id} (${donor.phone}) sebagai milik pribadi`
  );
  saveStore(store);
  res.json({ donor, user: toPublicUser(user) });
});

app.post('/api/donors/bulk-delete', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { ids?: unknown };
  const rawIds = Array.isArray(body.ids)
    ? body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim())
    : [];
  const uniqueIds = Array.from(new Set(rawIds));

  if (uniqueIds.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 pendonor untuk dihapus.' });
    return;
  }
  if (uniqueIds.length > 500) {
    res.status(400).json({ error: 'Maksimal 500 pendonor dalam satu kali penghapusan massal.' });
    return;
  }

  const store = loadStore();
  const idSet = new Set(uniqueIds);
  const matched = store.donors.filter((d) => idSet.has(d.id));
  if (matched.length === 0) {
    res.status(404).json({ error: 'Data pendonor yang dipilih tidak ditemukan.' });
    return;
  }

  const deletable = matched.filter((d) => {
    if (currentUser.role === 'admin') return true;
    const isCreator = Boolean(d.createdByUserId) && d.createdByUserId === currentUser.id;
    const isPersonalCard =
      d.id === currentUser.linkedDonorId || (Boolean(d.ownerUserId) && d.ownerUserId !== currentUser.id);
    return isCreator && !isPersonalCard;
  });

  if (deletable.length === 0) {
    res.status(403).json({
      error: 'Hanya pendonor yang Anda daftarkan sendiri (bukan kartu pribadi akun lain) yang dapat dihapus.',
    });
    return;
  }

  const deletableSet = new Set(deletable.map((d) => d.id));
  const remaining = store.donors.filter((d) => !deletableSet.has(d.id));
  if (remaining.length < 1) {
    res.status(400).json({ error: 'Minimal harus ada 1 pendonor aktif tersisa di direktori.' });
    return;
  }

  store.donors = remaining;
  for (const u of store.users) {
    if (u.linkedDonorId && deletableSet.has(u.linkedDonorId)) {
      u.linkedDonorId = undefined;
      u.updatedAt = new Date().toISOString();
    }
  }

  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'DONOR_BULK_DELETE',
    `Menghapus massal ${deletableSet.size} pendonor`
  );
  saveStore(store);
  res.json({
    ok: true,
    deletedCount: deletableSet.size,
    skippedCount: idSet.size - deletableSet.size,
    deletedIds: Array.from(deletableSet),
  });
});

app.delete('/api/donors/:id', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const target = store.donors.find((d) => d.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Pendonor tidak ditemukan.' });
    return;
  }
  const isCreator =
    Boolean(target.createdByUserId) &&
    target.createdByUserId === currentUser.id &&
    target.id !== currentUser.linkedDonorId &&
    (!target.ownerUserId || target.ownerUserId === currentUser.id);

  if (currentUser.role !== 'admin' && !isCreator) {
    res.status(403).json({ error: 'Hanya pembuat data atau Administrator yang dapat menghapus pendonor ini.' });
    return;
  }
  if (store.donors.length <= 1) {
    res.status(400).json({ error: 'Minimal harus ada 1 pendonor aktif.' });
    return;
  }
  store.donors = store.donors.filter((d) => d.id !== target.id);
  for (const u of store.users) {
    if (u.linkedDonorId === target.id) {
      u.linkedDonorId = undefined;
      u.updatedAt = new Date().toISOString();
    }
  }
  appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_DELETE', `Menghapus pendonor ${target.id}`);
  saveStore(store);
  res.json({ ok: true });
});

app.post('/api/requests', requireOriginForMutation, (req, res) => {
  const b = req.body as Partial<{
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
    res.status(400).json({ error: 'Data permintaan darah tidak lengkap.' });
    return;
  }

  const cleanAttachment = b.attachmentUrl ? sanitizeAvatarUrl(b.attachmentUrl) : '';
  if (b.attachmentUrl && cleanAttachment === null) {
    res.status(400).json({ error: 'URL lampiran gambar tidak valid.' });
    return;
  }

  const store = loadStore();
  const currentUser = getAuthenticatedUser(req);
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
    urgency: (['cito', 'mendesak', 'terjadwal'].includes(String(b.urgency))
      ? b.urgency
      : 'mendesak') as UrgencyLevel,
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

  store.requests.unshift(newReq);
  if (currentUser) {
    appendAuditLog(
      store,
      currentUser.id,
      currentUser.name,
      'REQUEST_CREATE',
      `Membuat permintaan ${newReq.id} (${newReq.bloodType})`
    );
  }
  saveStore(store);
  res.status(201).json({ request: newReq });
});

app.post('/api/requests/:id/pledge', requireOriginForMutation, (req, res) => {
  const b = req.body as { donorName?: string; donorBlood?: BloodType; donorPhone?: string };
  if (!b.donorName || !b.donorPhone || !b.donorBlood) {
    res.status(400).json({ error: 'Data kesediaan donor wajib diisi.' });
    return;
  }
  const store = loadStore();
  const target = store.requests.find((r) => r.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Permintaan tidak ditemukan.' });
    return;
  }
  if (target.bagsFulfilled >= target.bagsNeeded) {
    res.status(400).json({ error: 'Kebutuhan kantong darah ini sudah terpenuhi.' });
    return;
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

  const matchedDonor = store.donors.find(
    (d) => d.name.toLowerCase() === b.donorName!.trim().toLowerCase()
  );
  if (matchedDonor) {
    matchedDonor.donationCount = (matchedDonor.donationCount || 0) + 1;
    matchedDonor.lastDonorDate = todayStr;
    matchedDonor.donations = [
      {
        id: `DON-${Date.now()}`,
        date: todayStr,
        location: target.hospital,
        component: target.component,
        bags: 1,
        note: `Bantu pasien ${target.patientName}`,
      },
      ...(matchedDonor.donations || []),
    ];
  }

  saveStore(store);
  res.json({ request: target });
});

app.delete('/api/requests/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  store.requests = store.requests.filter((r) => r.id !== req.params['id']);
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'REQUEST_DELETE',
    `Menghapus permintaan ${req.params['id']}`
  );
  saveStore(store);
  res.json({ ok: true });
});

app.post('/api/bookings', requireOriginForMutation, (req, res) => {
  const b = req.body as {
    utdId?: string;
    donorId?: string;
    date?: string;
    slot?: string;
    type?: string;
  };
  const store = loadStore();
  const utd = UTD_LIST.find((u) => u.id === b.utdId);
  const donor = store.donors.find((d) => d.id === b.donorId);
  if (!utd || !donor || !b.date || !b.slot) {
    res.status(400).json({ error: 'Data booking jadwal UTD tidak lengkap.' });
    return;
  }

  const ticket = {
    code: `BKG-${Math.floor(10000 + Math.random() * 89999)}`,
    utdId: utd.id,
    utdName: utd.name,
    donorId: donor.id,
    donorName: donor.name,
    donorBlood: donor.bloodType,
    date: b.date,
    slot: b.slot,
    type: b.type || 'Donor Darah Sukarela (Whole Blood)',
    status: 'Terjadwal' as const,
  };
  store.bookings.unshift(ticket);
  saveStore(store);
  res.status(201).json({ ticket });
});

app.patch('/api/bookings/:code/cancel', requireOriginForMutation, (req, res) => {
  const store = loadStore();
  const ticket = store.bookings.find((t) => t.code === req.params['code']);
  if (!ticket) {
    res.status(404).json({ error: 'Tiket booking tidak ditemukan.' });
    return;
  }
  ticket.status = 'Dibatalkan';
  saveStore(store);
  res.json({ ticket });
});

// =========================================================================
// 4B. COMMUNITY DONOR EVENTS (AKSI DONOR / MOBIL UNIT & QR CHECK-IN)
// =========================================================================

app.get('/api/events', (_req, res) => {
  const store = loadStore();
  res.json({ events: Array.isArray(store.events) ? store.events : DEFAULT_EVENTS });
});

app.post('/api/events', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const b = (req.body || {}) as Partial<{
    title: unknown;
    organizer: unknown;
    date: unknown;
    startTime: unknown;
    endTime: unknown;
    locationName: unknown;
    address: unknown;
    city: unknown;
    quota: unknown;
    description: unknown;
    contactPhone: unknown;
    status: unknown;
  }>;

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
    res.status(400).json({
      error: 'Judul acara (min. 4 karakter), tanggal (YYYY-MM-DD), dan nama lokasi wajib diisi.',
    });
    return;
  }

  const store = loadStore();
  if (!Array.isArray(store.events)) store.events = [];
  const newEvent: DonorEvent = {
    id: `EVT-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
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

  store.events.unshift(newEvent);
  appendAuditLog(store, currentUser.id, currentUser.name, 'EVENT_CREATE', `Membuat aksi donor ${newEvent.id} (${newEvent.title})`);
  saveStore(store);
  res.status(201).json({ event: newEvent });
});

app.patch('/api/events/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  if (!Array.isArray(store.events)) store.events = [];
  const target = store.events.find((e) => e.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Acara aksi donor tidak ditemukan.' });
    return;
  }

  const b = (req.body || {}) as Partial<Record<string, unknown>>;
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

  appendAuditLog(store, currentUser.id, currentUser.name, 'EVENT_UPDATE', `Memperbarui aksi donor ${target.id} (${target.status})`);
  saveStore(store);
  res.json({ event: target });
});

app.delete('/api/events/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  if (!Array.isArray(store.events)) store.events = [];
  const before = store.events.length;
  store.events = store.events.filter((e) => e.id !== req.params['id']);
  if (store.events.length === before) {
    res.status(404).json({ error: 'Acara aksi donor tidak ditemukan.' });
    return;
  }
  appendAuditLog(store, currentUser.id, currentUser.name, 'EVENT_DELETE', `Menghapus aksi donor ${req.params['id']}`);
  saveStore(store);
  res.json({ ok: true });
});

app.post('/api/events/:id/register', requireOriginForMutation, (req, res) => {
  const store = loadStore();
  if (!Array.isArray(store.events)) store.events = [];
  const ev = store.events.find((e) => e.id === req.params['id']);
  if (!ev) {
    res.status(404).json({ error: 'Acara aksi donor tidak ditemukan.' });
    return;
  }
  if (ev.status !== 'open') {
    res.status(400).json({ error: 'Pendaftaran untuk acara ini sudah ditutup.' });
    return;
  }
  if ((ev.registrations || []).length >= ev.quota) {
    res.status(400).json({ error: 'Kuota peserta acara ini sudah penuh.' });
    return;
  }

  const currentUser = getAuthenticatedUser(req);
  const b = (req.body || {}) as {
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
    res.status(400).json({ error: 'Nama peserta (min. 2 huruf) dan nomor HP aktif wajib diisi.' });
    return;
  }

  const regs = Array.isArray(ev.registrations) ? ev.registrations : [];
  const already = regs.find(
    (r) =>
      (currentUser?.id && r.userId === currentUser.id) ||
      (phoneKey && canonicalPhoneKey(r.phone) === phoneKey)
  );
  if (already) {
    res.status(409).json({ error: 'Anda atau nomor HP ini sudah terdaftar pada acara ini.' });
    return;
  }

  const matchedDonor =
    (typeof b.donorId === 'string' && store.donors.find((d) => d.id === b.donorId)) ||
    (currentUser?.linkedDonorId && store.donors.find((d) => d.id === currentUser.linkedDonorId)) ||
    store.donors.find((d) => canonicalPhoneKey(d.phone) === phoneKey);

  const newReg: DonorEventRegistration = {
    id: `REG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userId: currentUser?.id,
    donorId: matchedDonor?.id,
    name,
    phone,
    bloodType,
    status: 'registered',
    registeredAt: new Date().toISOString(),
  };

  ev.registrations = [newReg, ...regs];
  if (currentUser) {
    appendAuditLog(store, currentUser.id, currentUser.name, 'EVENT_REGISTER', `Mendaftar aksi donor ${ev.id}`);
  }
  saveStore(store);
  res.status(201).json({ event: ev, registration: newReg });
});

app.post('/api/events/:id/checkin', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  if (!Array.isArray(store.events)) store.events = [];
  const ev = store.events.find((e) => e.id === req.params['id']);
  if (!ev) {
    res.status(404).json({ error: 'Acara aksi donor tidak ditemukan.' });
    return;
  }

  const b = (req.body || {}) as {
    code?: unknown;
    recordDonation?: unknown;
  };
  const rawCode = typeof b.code === 'string' ? b.code.trim() : '';
  if (!rawCode) {
    res.status(400).json({ error: 'Masukkan payload QR Kartu Digital, ID Pendonor, ID Registrasi, atau nomor HP.' });
    return;
  }

  // Parse NADIDONOR|<donorId>|<name>|<bloodType>|<city> OR plain ID / Phone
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

  const matchedDonor = store.donors.find(
    (d) =>
      (parsedDonorId && d.id.toLowerCase() === parsedDonorId.toLowerCase()) ||
      (reg?.donorId && d.id === reg.donorId) ||
      (codePhoneKey && canonicalPhoneKey(d.phone) === codePhoneKey)
  );

  if (!reg) {
    if (!matchedDonor) {
      res.status(404).json({
        error: 'Peserta atau Kartu Pendonor tidak ditemukan. Periksa kembali kode QR, ID Pendonor, atau nomor HP.',
      });
      return;
    }
    reg = {
      id: `REG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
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
  }

  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'EVENT_CHECKIN',
    `Check-in ${reg.name} (${reg.donorId || reg.phone}) pada ${ev.id}${updatedDonor ? ' + catat 1x donor' : ''}`
  );
  saveStore(store);
  res.json({ event: ev, registration: reg, updatedDonor });
});

// =========================================================================
// 5. ADMIN PANEL ROUTES (STRICT SERVER-SIDE RBAC + D1 MEDIA INSPECTOR)
// =========================================================================

app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
  const store = loadStore();
  let mediaAssets: Awaited<ReturnType<typeof listMediaAssets>> = [];
  try {
    mediaAssets = await listMediaAssets();
  } catch (err) {
    console.error('Failed to list D1 media assets:', err);
  }
  res.json({
    users: store.users.map(toPublicUser),
    auditLogs: store.auditLogs,
    mediaAssets,
    d1Configured: isD1Configured(),
    donorsCount: store.donors.length,
    requestsCount: store.requests.length,
    bookingsCount: store.bookings.length,
    stockData: store.stockData,
  });
});

app.patch('/api/admin/users/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { role?: 'user' | 'admin'; status?: 'active' | 'suspended' };
  const store = loadStore();
  const target = store.users.find((u) => u.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  if (body.role && (body.role === 'user' || body.role === 'admin')) {
    if (target.id === currentUser.id && body.role === 'user') {
      const otherAdmins = store.users.filter((u) => u.role === 'admin' && u.id !== target.id);
      if (otherAdmins.length === 0) {
        res.status(400).json({ error: 'Tidak dapat menurunkan peran Admin terakhir.' });
        return;
      }
    }
    target.role = body.role;
  }

  if (body.status && (body.status === 'active' || body.status === 'suspended')) {
    if (target.id === currentUser.id && body.status === 'suspended') {
      res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }
    target.status = body.status;
  }

  target.updatedAt = new Date().toISOString();
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_USER_UPDATE',
    `Ubah akses ${target.email}: role=${target.role}, status=${target.status}`
  );
  saveStore(store);
  res.json({ user: toPublicUser(target) });
});

app.delete('/api/admin/users/:id', requireOriginForMutation, requireAdmin, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  if (req.params['id'] === currentUser.id) {
    res.status(400).json({ error: 'Tidak dapat menghapus akun Admin yang sedang aktif.' });
    return;
  }
  const store = loadStore();
  const target = store.users.find((u) => u.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  store.users = store.users.filter((u) => u.id !== target.id);
  appendAuditLog(store, currentUser.id, currentUser.name, 'ADMIN_USER_DELETE', `Hapus pengguna ${target.email}`);
  saveStore(store);
  try {
    await deleteUserInD1(target.id);
  } catch (err) {
    console.error('Failed to delete user in D1:', err);
  }
  res.json({ ok: true });
});

app.patch('/api/admin/stock', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { bloodType?: BloodType; delta?: number; bags?: number; target?: number };
  const store = loadStore();
  const item = store.stockData.find((s) => s.type === body.bloodType);
  if (!item) {
    res.status(400).json({ error: 'Golongan darah tidak valid.' });
    return;
  }
  if (typeof body.delta === 'number') {
    item.bags = Math.max(0, item.bags + body.delta);
  }
  if (typeof body.bags === 'number') {
    item.bags = Math.max(0, Math.round(body.bags));
  }
  if (typeof body.target === 'number') {
    item.target = Math.max(1, Math.round(body.target));
  }
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_STOCK_UPDATE',
    `Stok ${item.type}: ${item.bags}/${item.target} kantong`
  );
  saveStore(store);
  res.json({ stockData: store.stockData });
});

app.patch('/api/admin/requests/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { urgency?: UrgencyLevel; bagsFulfilled?: number; bagsNeeded?: number };
  const store = loadStore();
  const target = store.requests.find((r) => r.id === req.params['id']);
  if (!target) {
    res.status(404).json({ error: 'Permintaan tidak ditemukan.' });
    return;
  }
  if (body.urgency && ['cito', 'mendesak', 'terjadwal'].includes(body.urgency)) {
    target.urgency = body.urgency;
  }
  if (typeof body.bagsNeeded === 'number') {
    target.bagsNeeded = Math.max(1, Math.min(20, Math.round(body.bagsNeeded)));
  }
  if (typeof body.bagsFulfilled === 'number') {
    target.bagsFulfilled = Math.max(0, Math.min(target.bagsNeeded, Math.round(body.bagsFulfilled)));
  }
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_REQUEST_MODERATE',
    `Moderasi ${target.id}: ${target.bagsFulfilled}/${target.bagsNeeded} (${target.urgency})`
  );
  saveStore(store);
  res.json({ request: target });
});

app.post('/api/admin/users/:id/record-donation', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const targetUser = store.users.find((u) => u.id === req.params['id']);
  if (!targetUser) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const body = req.body as {
    donationDate?: unknown;
    location?: unknown;
    note?: unknown;
    component?: unknown;
    bags?: unknown;
  };

  const validDate = normalizeDonationDate(body.donationDate);
  if (!validDate) {
    res.status(400).json({ error: 'Tanggal donor tidak valid (format YYYY-MM-DD, maksimal hari ini).' });
    return;
  }

  const location =
    typeof body.location === 'string' && body.location.trim()
      ? body.location.trim().slice(0, 100)
      : 'UTD PMI';
  const note =
    typeof body.note === 'string' && body.note.trim()
      ? body.note.trim().slice(0, 140)
      : `Dicatat oleh Admin (${currentUser.name})`;
  const validComponents: Array<BloodComponent | 'Whole Blood'> = ['Whole Blood', 'PRC', 'WB', 'TC', 'FFP', 'Cryo'];
  const component = validComponents.includes(body.component as BloodComponent | 'Whole Blood')
    ? (body.component as BloodComponent | 'Whole Blood')
    : 'Whole Blood';
  const bags =
    typeof body.bags === 'number' && Number.isFinite(body.bags)
      ? Math.max(1, Math.min(4, Math.round(body.bags)))
      : 1;

  let donor = store.donors.find(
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
    store.donors.unshift(donor);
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

  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_RECORD_DONATION',
    `Catat donor (${validDate}) untuk ${targetUser.name} (${donor.id})`
  );
  saveStore(store);

  res.json({ donor, user: toPublicUser(targetUser) });
});

app.patch('/api/admin/site-settings', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const body = (req.body || {}) as Partial<Record<keyof SiteSettings, unknown>>;
  const { settings, error } = validateAndMergeSiteSettings(store.siteSettings, body);
  if (error || !settings) {
    res.status(400).json({ error: error || 'Pengaturan SEO & situs tidak valid.' });
    return;
  }

  store.siteSettings = settings;
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_SITE_SETTINGS_UPDATE',
    `Memperbarui pengaturan SEO, verifikasi & AdSense (${settings.adsenseEnabled ? 'AdSense Aktif' : 'AdSense Nonaktif'})`
  );
  saveStore(store);
  res.json({ siteSettings: store.siteSettings });
});

// =========================================================================
// DIRECT CHAT & ADMIN WHATSAPP MESSAGE TEMPLATE ROUTES + WEBSOCKET HUB
// =========================================================================

const chatClients = new Map<string, Set<WebSocket>>();
const httpChatPresence = new Map<string, number>();
const CHAT_PRESENCE_TTL_MS = 45 * 1000;

function getOnlineChatUserIds(): string[] {
  const now = Date.now();
  const ids = new Set<string>();
  for (const uid of chatClients.keys()) {
    ids.add(uid);
  }
  for (const [uid, ts] of httpChatPresence.entries()) {
    if (now - ts <= CHAT_PRESENCE_TTL_MS) {
      ids.add(uid);
    } else {
      httpChatPresence.delete(uid);
    }
  }
  return Array.from(ids);
}

function sendChatEventToUsers(userIds: string[], payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  for (const uid of userIds) {
    const sockets = chatClients.get(uid);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        try {
          sock.send(serialized);
        } catch {
          // ignore broken socket
        }
      }
    }
  }
}

function broadcastChatEventToAll(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  for (const sockets of chatClients.values()) {
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        try {
          sock.send(serialized);
        } catch {
          // ignore broken socket
        }
      }
    }
  }
}

function broadcastChatPresence(): void {
  broadcastChatEventToAll({ type: 'chat:presence', onlineUserIds: getOnlineChatUserIds() });
}

function parseRawCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function sanitizeChatText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
}

function buildParticipantSummary(
  user: ServerUser,
  donors: Donor[]
): ChatParticipantSummary {
  const linkedDonor = donors.find(
    (d) => d.id === user.linkedDonorId || d.ownerUserId === user.id
  );
  return {
    id: user.id,
    name: user.name,
    avatarUrl: user.avatarUrl || linkedDonor?.avatarUrl || '',
    bloodType: user.bloodType || linkedDonor?.bloodType,
    city: user.city || linkedDonor?.city,
    role: user.role,
    donorId: linkedDonor?.id || user.linkedDonorId,
  };
}

function serializeConversationForUser(
  conv: ChatConversation,
  viewerUserId: string,
  users: ServerUser[],
  donors: Donor[]
): ChatConversation {
  const participants: Record<string, ChatParticipantSummary> = {};
  for (const pid of conv.participantIds) {
    const u = users.find((x) => x.id === pid);
    if (u) {
      participants[pid] = buildParticipantSummary(u, donors);
    } else if (conv.participants?.[pid]) {
      participants[pid] = conv.participants[pid];
    } else {
      participants[pid] = { id: pid, name: 'Pengguna NadiDonor' };
    }
  }
  const lastRead = conv.lastReadAt?.[viewerUserId] || '';
  const unreadCount = (conv.messages || []).filter(
    (m) => m.senderUserId !== viewerUserId && (!lastRead || m.createdAt > lastRead)
  ).length;
  return {
    ...conv,
    participants,
    messages: Array.isArray(conv.messages) ? conv.messages : [],
    lastReadAt: conv.lastReadAt || {},
    unreadCount,
  };
}

function collectReferencedChatMediaIds(conversations: ChatConversation[]): Set<string> {
  const ids = new Set<string>();
  for (const conv of conversations) {
    for (const m of conv.messages || []) {
      if (m.imageMediaId) {
        ids.add(m.imageMediaId);
      } else if (typeof m.imageUrl === 'string' && m.imageUrl.startsWith('/api/media/')) {
        const derived = m.imageUrl.slice('/api/media/'.length).trim();
        if (derived) ids.add(derived);
      }
    }
  }
  return ids;
}

async function enforceChatRetentionAndCleanup(
  store: NadiDonorStore,
  options: { pruneOrphans?: boolean } = {}
): Promise<{ prunedMessagesCount: number; deletedMediaCount: number }> {
  const defaultHours =
    parseChatAutoDeleteHours(store.chatSettings?.defaultAutoDeleteHours) ??
    DEFAULT_CHAT_SETTINGS.defaultAutoDeleteHours ??
    168;
  const pruned = pruneExpiredChatConversations(store.conversations || [], defaultHours);
  let deletedMediaCount = 0;
  if (pruned.changed) {
    store.conversations = pruned.conversations;
    saveStore(store);
    if (pruned.expiredMediaIds.length > 0) {
      deletedMediaCount += await deleteMediaAssetsByIds(pruned.expiredMediaIds).catch((err) => {
        console.error('Failed to delete expired chat media:', err);
        return 0;
      });
    }
  }
  if (options.pruneOrphans || pruned.changed) {
    const referenced = collectReferencedChatMediaIds(store.conversations || []);
    deletedMediaCount += await pruneOrphanChatPhotos(referenced).catch((err) => {
      console.error('Failed to prune orphan chat photos:', err);
      return 0;
    });
  }
  return {
    prunedMessagesCount: pruned.prunedMessagesCount,
    deletedMediaCount,
  };
}

app.get('/api/chat/settings', (_req, res) => {
  const store = loadStore();
  res.json({ chatSettings: { ...DEFAULT_CHAT_SETTINGS, ...(store.chatSettings || {}) } });
});

app.patch('/api/admin/chat-settings', requireOriginForMutation, requireAdmin, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const body = (req.body || {}) as Partial<Record<keyof ChatSettings, unknown>>;
  const { settings, error } = validateAndMergeChatSettings(store.chatSettings, body);
  if (error || !settings) {
    res.status(400).json({ error: error || 'Pengaturan obrolan & template WhatsApp tidak valid.' });
    return;
  }

  store.chatSettings = settings;
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_CHAT_SETTINGS_UPDATE',
    `Memperbarui pengaturan obrolan & template WA (URL akhir: ${settings.chatFooterUrl}, auto-hapus default: ${settings.defaultAutoDeleteHours ?? 168} jam)`
  );
  saveStore(store);
  const cleanup = await enforceChatRetentionAndCleanup(store, { pruneOrphans: true });
  res.json({ chatSettings: store.chatSettings, cleanup });
});

app.post('/api/admin/chat/prune-now', requireOriginForMutation, requireAdmin, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const cleanup = await enforceChatRetentionAndCleanup(store, { pruneOrphans: true });
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_CHAT_PRUNE_EXPIRED',
    `Membersihkan pesan & foto obrolan kedaluwarsa (${cleanup.prunedMessagesCount} pesan, ${cleanup.deletedMediaCount} foto media)`
  );
  saveStore(store);
  res.json({ ok: true, ...cleanup });
});

app.post('/api/admin/chat/clear-all', requireOriginForMutation, requireAdmin, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const existingConversations = Array.isArray(store.conversations) ? store.conversations : [];
  const deletedConversationsCount = existingConversations.length;
  const deletedMessagesCount = existingConversations.reduce(
    (sum, conv) => sum + (Array.isArray(conv.messages) ? conv.messages.length : 0),
    0
  );
  const referencedIds = Array.from(collectReferencedChatMediaIds(existingConversations));

  store.conversations = [];
  saveStore(store);

  let deletedMediaCount = await deleteAllChatPhotos().catch((err) => {
    console.error('Failed to delete all chat photos:', err);
    return 0;
  });
  if (referencedIds.length > 0) {
    // Also clean up any referenced chat media IDs just in case
    const extraDeleted = await deleteMediaAssetsByIds(referencedIds).catch(() => 0);
    if (deletedMediaCount === 0 && extraDeleted > 0) {
      deletedMediaCount = extraDeleted;
    }
  }

  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_CHAT_CLEAR_ALL',
    `Menghapus permanen seluruh obrolan (${deletedConversationsCount} percakapan, ${deletedMessagesCount} pesan, ${deletedMediaCount} media foto D1)`
  );
  saveStore(store);

  broadcastChatEventToAll({ type: 'chat:cleared' });

  res.json({
    ok: true,
    deletedConversationsCount,
    deletedMessagesCount,
    deletedMediaCount,
  });
});

app.post('/api/chat/presence', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const offline = Boolean((req.body as { offline?: unknown } | undefined)?.offline);
  if (offline) {
    httpChatPresence.delete(currentUser.id);
  } else {
    httpChatPresence.set(currentUser.id, Date.now());
  }
  broadcastChatPresence();
  res.json({ ok: true, onlineUserIds: getOnlineChatUserIds() });
});

app.get('/api/chat/conversations', requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  httpChatPresence.set(currentUser.id, Date.now());
  const store = loadStore();
  await enforceChatRetentionAndCleanup(store);
  const list = (store.conversations || [])
    .filter((c) => Array.isArray(c.participantIds) && c.participantIds.includes(currentUser.id))
    .map((c) => serializeConversationForUser(c, currentUser.id, store.users, store.donors))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  res.json({
    conversations: list,
    onlineUserIds: getOnlineChatUserIds(),
    chatSettings: { ...DEFAULT_CHAT_SETTINGS, ...(store.chatSettings || {}) },
  });
});

app.post('/api/chat/conversations', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  await enforceChatRetentionAndCleanup(store);
  const chatSettings = { ...DEFAULT_CHAT_SETTINGS, ...(store.chatSettings || {}) };
  if (chatSettings.inAppChatEnabled === false) {
    res.status(403).json({ error: 'Fitur obrolan langsung sedang dinonaktifkan oleh Administrator.' });
    return;
  }

  const b = (req.body || {}) as {
    targetUserId?: string;
    donorId?: string;
    requestId?: string;
    contextLabel?: string;
    initialMessage?: string;
  };

  let resolvedTargetUserId = String(b.targetUserId || '').trim();
  let resolvedContextLabel = String(b.contextLabel || '').trim().slice(0, 120);
  const resolvedDonorId = String(b.donorId || '').trim() || undefined;
  const resolvedRequestId = String(b.requestId || '').trim() || undefined;

  if (!resolvedTargetUserId && resolvedDonorId) {
    const donor = store.donors.find((d) => d.id === resolvedDonorId);
    if (!donor) {
      res.status(404).json({ error: 'Data pendonor tidak ditemukan.' });
      return;
    }
    const owner = store.users.find((u) => u.id === donor.ownerUserId || u.linkedDonorId === donor.id);
    if (!owner) {
      res.status(400).json({
        error:
          'Pendonor ini didaftarkan hanya dengan nomor HP dan belum memiliki akun terdaftar. Silakan hubungi melalui WhatsApp.',
      });
      return;
    }
    resolvedTargetUserId = owner.id;
    if (!resolvedContextLabel) {
      resolvedContextLabel = `Pendonor ${donor.bloodType} · ${donor.city}`;
    }
  }

  if (!resolvedTargetUserId && resolvedRequestId) {
    const reqItem = store.requests.find((r) => r.id === resolvedRequestId);
    if (!reqItem) {
      res.status(404).json({ error: 'Data permintaan darah tidak ditemukan.' });
      return;
    }
    if (!reqItem.createdByUserId) {
      res.status(400).json({
        error:
          'Pencari donor ini belum memiliki akun terdaftar. Silakan hubungi melalui WhatsApp.',
      });
      return;
    }
    resolvedTargetUserId = reqItem.createdByUserId;
    if (!resolvedContextLabel) {
      resolvedContextLabel = `Permintaan ${reqItem.bloodType} · ${reqItem.patientName}`;
    }
  }

  if (!resolvedTargetUserId) {
    res.status(400).json({ error: 'Akun tujuan obrolan tidak valid.' });
    return;
  }

  if (resolvedTargetUserId === currentUser.id) {
    res.status(400).json({ error: 'Anda tidak dapat memulai obrolan dengan akun Anda sendiri.' });
    return;
  }

  const targetUser = store.users.find(
    (u) => u.id === resolvedTargetUserId && u.status !== 'suspended'
  );
  if (!targetUser) {
    res.status(404).json({
      error: 'Akun tujuan tidak ditemukan atau belum terdaftar aktif. Silakan hubungi melalui WhatsApp.',
    });
    return;
  }

  if (!Array.isArray(store.conversations)) {
    store.conversations = [];
  }

  let conv = store.conversations.find(
    (c) =>
      Array.isArray(c.participantIds) &&
      c.participantIds.includes(currentUser.id) &&
      c.participantIds.includes(targetUser.id)
  );

  const now = new Date().toISOString();
  const defaultHours =
    parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ?? 168;
  let created = false;
  if (!conv) {
    conv = {
      id: `CHAT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      participantIds: [currentUser.id, targetUser.id],
      participants: {
        [currentUser.id]: buildParticipantSummary(currentUser, store.donors),
        [targetUser.id]: buildParticipantSummary(targetUser, store.donors),
      },
      contextLabel: resolvedContextLabel || undefined,
      donorId: resolvedDonorId,
      requestId: resolvedRequestId,
      autoDeleteHours: defaultHours,
      messages: [],
      lastReadAt: {
        [currentUser.id]: now,
      },
      createdAt: now,
      updatedAt: now,
    };
    store.conversations.unshift(conv);
    created = true;
  } else {
    if (resolvedContextLabel) conv.contextLabel = resolvedContextLabel;
    if (resolvedDonorId) conv.donorId = resolvedDonorId;
    if (resolvedRequestId) conv.requestId = resolvedRequestId;
    if (conv.autoDeleteHours === undefined) conv.autoDeleteHours = defaultHours;
    conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
  }

  const initialText = sanitizeChatText(b.initialMessage);
  let sentMessage: ChatMessage | undefined;
  if (initialText) {
    if (initialText.length > 1000) {
      res.status(400).json({ error: 'Pesan maksimal 1000 karakter.' });
      return;
    }
    sentMessage = {
      id: `MSG-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      conversationId: conv.id,
      senderUserId: currentUser.id,
      senderName: currentUser.name,
      senderAvatarUrl: currentUser.avatarUrl || '',
      text: initialText,
      createdAt: now,
      expiresAt: computeMessageExpiresAt(now, conv.autoDeleteHours),
    };
    conv.messages = [...(conv.messages || []), sentMessage].slice(-300);
    conv.updatedAt = now;
    conv.lastReadAt[currentUser.id] = now;
  }

  saveStore(store);

  const serializedForSender = serializeConversationForUser(
    conv,
    currentUser.id,
    store.users,
    store.donors
  );
  const serializedForTarget = serializeConversationForUser(
    conv,
    targetUser.id,
    store.users,
    store.donors
  );

  if (sentMessage) {
    sendChatEventToUsers([currentUser.id], {
      type: 'chat:message',
      conversationId: conv.id,
      message: sentMessage,
      conversation: serializedForSender,
    });
    sendChatEventToUsers([targetUser.id], {
      type: 'chat:message',
      conversationId: conv.id,
      message: sentMessage,
      conversation: serializedForTarget,
    });
  } else if (created) {
    sendChatEventToUsers([targetUser.id], {
      type: 'chat:conversation',
      conversation: serializedForTarget,
    });
  }

  res.status(created ? 201 : 200).json({
    conversation: serializedForSender,
    created,
  });
});

app.post('/api/chat/conversations/:id/messages', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  await enforceChatRetentionAndCleanup(store);
  const chatSettings = { ...DEFAULT_CHAT_SETTINGS, ...(store.chatSettings || {}) };
  if (chatSettings.inAppChatEnabled === false) {
    res.status(403).json({ error: 'Fitur obrolan langsung sedang dinonaktifkan oleh Administrator.' });
    return;
  }

  const convId = String(req.params['id'] || '');
  const conv = (store.conversations || []).find((c) => c.id === convId);
  if (!conv) {
    res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
    return;
  }
  if (!conv.participantIds.includes(currentUser.id)) {
    res.status(403).json({ error: 'Anda tidak memiliki akses ke percakapan ini.' });
    return;
  }

  const body = (req.body || {}) as {
    text?: unknown;
    imageMediaId?: unknown;
    imageSource?: unknown;
  };
  const text = sanitizeChatText(body.text);
  const rawMediaId = typeof body.imageMediaId === 'string' ? body.imageMediaId.trim() : '';

  if (!text && !rawMediaId) {
    res.status(400).json({ error: 'Tulis pesan atau lampirkan foto terlebih dahulu.' });
    return;
  }
  if (text.length > 1000) {
    res.status(400).json({ error: 'Pesan maksimal 1000 karakter.' });
    return;
  }

  let verifiedMediaId: string | undefined;
  let verifiedImageUrl: string | undefined;
  let imageSource: 'camera' | 'gallery' | undefined;
  if (rawMediaId) {
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(rawMediaId)) {
      res.status(400).json({ error: 'ID media foto tidak valid.' });
      return;
    }
    const asset = await getMediaAsset(rawMediaId);
    if (!asset || asset.ownerUserId !== currentUser.id) {
      res.status(403).json({ error: 'Foto tidak ditemukan atau bukan milik akun Anda.' });
      return;
    }
    if (asset.purpose !== 'chat_photo') {
      res.status(400).json({ error: 'Media yang dilampirkan bukan foto obrolan yang valid.' });
      return;
    }
    verifiedMediaId = asset.id;
    verifiedImageUrl = `/api/media/${asset.id}`;
    imageSource = body.imageSource === 'camera' ? 'camera' : 'gallery';
  }

  const now = new Date().toISOString();
  const effectiveHours =
    conv.autoDeleteHours !== undefined
      ? (parseChatAutoDeleteHours(conv.autoDeleteHours) ?? 168)
      : (parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ?? 168);
  if (conv.autoDeleteHours === undefined) {
    conv.autoDeleteHours = effectiveHours;
  }

  const msg: ChatMessage = {
    id: `MSG-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    conversationId: conv.id,
    senderUserId: currentUser.id,
    senderName: currentUser.name,
    senderAvatarUrl: currentUser.avatarUrl || '',
    text,
    imageUrl: verifiedImageUrl,
    imageMediaId: verifiedMediaId,
    imageSource,
    createdAt: now,
    expiresAt: computeMessageExpiresAt(now, effectiveHours),
  };

  const combined = [...(conv.messages || []), msg];
  const overflowCount = Math.max(0, combined.length - 300);
  if (overflowCount > 0) {
    const droppedMediaIds = combined
      .slice(0, overflowCount)
      .map((m) => m.imageMediaId)
      .filter((id): id is string => Boolean(id));
    if (droppedMediaIds.length > 0) {
      await deleteMediaAssetsByIds(droppedMediaIds).catch(() => {});
    }
  }
  conv.messages = combined.slice(-300);
  conv.updatedAt = now;
  conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
  saveStore(store);

  const otherUserId = conv.participantIds.find((pid) => pid !== currentUser.id);
  const serializedForSender = serializeConversationForUser(
    conv,
    currentUser.id,
    store.users,
    store.donors
  );
  sendChatEventToUsers([currentUser.id], {
    type: 'chat:message',
    conversationId: conv.id,
    message: msg,
    conversation: serializedForSender,
  });
  if (otherUserId) {
    const serializedForOther = serializeConversationForUser(
      conv,
      otherUserId,
      store.users,
      store.donors
    );
    sendChatEventToUsers([otherUserId], {
      type: 'chat:message',
      conversationId: conv.id,
      message: msg,
      conversation: serializedForOther,
    });
  }

  res.status(201).json({
    message: msg,
    conversation: serializedForSender,
  });
});

app.patch('/api/chat/conversations/:id/retention', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const convId = String(req.params['id'] || '');
  const conv = (store.conversations || []).find((c) => c.id === convId);
  if (!conv) {
    res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
    return;
  }
  if (!conv.participantIds.includes(currentUser.id)) {
    res.status(403).json({ error: 'Anda tidak memiliki akses ke percakapan ini.' });
    return;
  }

  const parsedHours = parseChatAutoDeleteHours((req.body as { autoDeleteHours?: unknown })?.autoDeleteHours);
  if (parsedHours === null) {
    res.status(400).json({
      error: 'Pilihan hapus otomatis tidak valid. Pilih: 24 Jam, 3 Hari, 7 Hari, 14 Hari, 30 Hari, atau Nonaktif.',
    });
    return;
  }

  const now = new Date().toISOString();
  conv.autoDeleteHours = parsedHours;
  conv.autoDeleteUpdatedBy = currentUser.name;
  conv.autoDeleteUpdatedAt = now;

  // Recompute expiresAt for existing messages in this conversation so shorter windows prune DB immediately
  conv.messages = (conv.messages || []).map((m) => ({
    ...m,
    expiresAt: computeMessageExpiresAt(m.createdAt, parsedHours),
  }));

  saveStore(store);
  const cleanup = await enforceChatRetentionAndCleanup(store, { pruneOrphans: true });

  const survivingConv = (store.conversations || []).find((c) => c.id === convId) || conv;
  const serializedForSender = serializeConversationForUser(
    survivingConv,
    currentUser.id,
    store.users,
    store.donors
  );
  const otherUserId = survivingConv.participantIds.find((pid) => pid !== currentUser.id);
  sendChatEventToUsers([currentUser.id], {
    type: 'chat:conversation',
    conversation: serializedForSender,
  });
  if (otherUserId) {
    const serializedForOther = serializeConversationForUser(
      survivingConv,
      otherUserId,
      store.users,
      store.donors
    );
    sendChatEventToUsers([otherUserId], {
      type: 'chat:conversation',
      conversation: serializedForOther,
    });
  }

  res.json({
    conversation: serializedForSender,
    autoDeleteHours: parsedHours,
    prunedMessagesCount: cleanup.prunedMessagesCount,
    deletedMediaCount: cleanup.deletedMediaCount,
  });
});

app.patch('/api/chat/conversations/:id/read', requireOriginForMutation, requireAuth, async (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  await enforceChatRetentionAndCleanup(store);
  const convId = String(req.params['id'] || '');
  const conv = (store.conversations || []).find((c) => c.id === convId);
  if (!conv) {
    res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
    return;
  }
  if (!conv.participantIds.includes(currentUser.id)) {
    res.status(403).json({ error: 'Anda tidak memiliki akses ke percakapan ini.' });
    return;
  }

  const now = new Date().toISOString();
  conv.lastReadAt = { ...(conv.lastReadAt || {}), [currentUser.id]: now };
  saveStore(store);

  sendChatEventToUsers(conv.participantIds, {
    type: 'chat:read',
    conversationId: conv.id,
    userId: currentUser.id,
    readAt: now,
  });

  res.json({ ok: true, readAt: now });
});

app.get('/api/donations', (_req, res) => {
  const store = loadStore();
  const donationSettings = store.donationSettings || DEFAULT_DONATION_SETTINGS;
  const comments = Array.isArray(store.donationComments) ? store.donationComments : [];
  const totalAmount = comments.reduce((sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0), 0);
  res.json({
    donationSettings,
    totalComments: comments.length,
    totalAmount,
  });
});

app.get('/api/donations/comments', (req, res) => {
  const store = loadStore();
  const settings = store.donationSettings || DEFAULT_DONATION_SETTINGS;
  const comments = Array.isArray(store.donationComments) ? store.donationComments : [];
  const defaultLimit = Math.max(1, Math.min(50, Number(settings.commentsPerPage) || 5));
  const rawOffset = Number(req.query['offset'] ?? 0);
  const rawLimit = Number(req.query['limit'] ?? defaultLimit);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, Math.floor(rawLimit)) : defaultLimit;
  const slice = comments.slice(offset, offset + limit).map(maskPublicDonationComment);
  const totalAmount = comments.reduce((sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0), 0);
  res.json({
    comments: slice,
    total: comments.length,
    hasMore: offset + slice.length < comments.length,
    pageSize: defaultLimit,
    totalAmount,
  });
});

app.post('/api/donations/comments', requireOriginForMutation, (req, res) => {
  const store = loadStore();
  const settings = store.donationSettings || DEFAULT_DONATION_SETTINGS;
  if (!settings.enabled) {
    res.status(403).json({ error: 'Halaman donasi sedang dinonaktifkan oleh Administrator.' });
    return;
  }
  if (!settings.commentsEnabled) {
    res.status(403).json({ error: 'Kolom komentar donasi sedang dinonaktifkan oleh Administrator.' });
    return;
  }
  const currentUser = getAuthenticatedUser(req);
  if (settings.requireLoginToComment && !currentUser) {
    res.status(401).json({ error: 'Silakan masuk akun terlebih dahulu untuk menulis komentar donasi.' });
    return;
  }

  const body = (req.body || {}) as {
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
    res.status(400).json({ error: 'Nama pengirim minimal 2 karakter atau centang sembunyikan nama.' });
    return;
  }

  const rawMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 600) : '';
  if (rawMessage.length < 2) {
    res.status(400).json({ error: 'Komentar atau doa dukungan minimal 2 karakter.' });
    return;
  }

  let numericAmount = 0;
  if (settings.showAmountField && body.amount !== undefined && body.amount !== null && body.amount !== '') {
    const amountStr = String(body.amount).trim();
    if (!/^\d+$/.test(amountStr)) {
      res.status(400).json({ error: 'Jumlah donasi hanya boleh berisi angka tanpa huruf atau simbol.' });
      return;
    }
    numericAmount = Math.min(1_000_000_000_000, Number(amountStr));
  }

  const comment: DonationComment = {
    id: `DCM-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    authorName: rawAuthor || 'Anonim',
    displayName: wantsHideName ? 'Hamba Allah (Anonim)' : rawAuthor,
    hideName: wantsHideName,
    amount: numericAmount,
    message: rawMessage,
    userId: currentUser?.id,
    createdAt: new Date().toISOString(),
  };

  store.donationComments = [comment, ...(store.donationComments || [])].slice(0, 1000);
  appendAuditLog(
    store,
    currentUser?.id || 'GUEST',
    currentUser?.name || comment.displayName,
    'DONATION_COMMENT_CREATE',
    `Komentar donasi baru (${comment.hideName ? 'Anonim' : comment.displayName}${numericAmount > 0 ? ` · Rp ${numericAmount.toLocaleString('id-ID')}` : ''})`
  );
  saveStore(store);

  const totalAmount = store.donationComments.reduce(
    (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
    0
  );
  res.status(201).json({
    comment: maskPublicDonationComment(comment),
    total: store.donationComments.length,
    totalAmount,
  });
});

app.patch('/api/admin/donation-settings', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const body = (req.body || {}) as Partial<Record<keyof DonationSettings, unknown>>;
  const { settings, error } = validateAndMergeDonationSettings(store.donationSettings, body);
  if (error || !settings) {
    res.status(400).json({ error: error || 'Pengaturan donasi tidak valid.' });
    return;
  }
  store.donationSettings = settings;
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_DONATION_SETTINGS_UPDATE',
    `Memperbarui pengaturan donasi (${settings.accounts.length} rekening, ${settings.commentsPerPage} komentar/muat, komentar ${settings.commentsEnabled ? 'aktif' : 'nonaktif'})`
  );
  saveStore(store);
  res.json({ donationSettings: store.donationSettings });
});

app.get('/api/admin/donations/comments', requireAdmin, (_req, res) => {
  const store = loadStore();
  const comments = Array.isArray(store.donationComments) ? store.donationComments : [];
  const totalAmount = comments.reduce((sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0), 0);
  res.json({
    comments,
    total: comments.length,
    totalAmount,
  });
});

app.delete('/api/admin/donations/comments/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const commentId = req.params['id'];
  const store = loadStore();
  const before = (store.donationComments || []).length;
  store.donationComments = (store.donationComments || []).filter((c) => c.id !== commentId);
  if (store.donationComments.length === before) {
    res.status(404).json({ error: 'Komentar tidak ditemukan.' });
    return;
  }
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_DONATION_COMMENT_DELETE',
    `Menghapus komentar donasi ${commentId}`
  );
  saveStore(store);
  const totalAmount = store.donationComments.reduce(
    (sum, c) => sum + (Number(c.amount) > 0 ? Math.floor(Number(c.amount)) : 0),
    0
  );
  res.json({ ok: true, total: store.donationComments.length, totalAmount });
});

app.post('/api/admin/clear-demo-requests', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const mode = (req.body as { mode?: string } | undefined)?.mode === 'all' ? 'all' : 'demo_only';
  const store = loadStore();
  const beforeCount = store.requests.length;
  if (mode === 'all') {
    store.requests = [];
  } else {
    const demoIds = new Set(DEFAULT_REQUESTS.map((r) => r.id));
    store.requests = store.requests.filter((r) => !demoIds.has(r.id));
  }
  const removedCount = beforeCount - store.requests.length;
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    mode === 'all' ? 'ADMIN_CLEAR_ALL_REQUESTS' : 'ADMIN_CLEAR_DEMO_REQUESTS',
    mode === 'all'
      ? `Mengosongkan seluruh permintaan darah (${removedCount} item)`
      : `Menghapus permintaan darah demo (${removedCount} item)`
  );
  saveStore(store);
  res.json({ ok: true, removedCount, requests: store.requests });
});

app.get('/api/admin/export-backup', requireAdmin, (_req, res) => {
  const store = loadStore();
  res.json({
    exportedAt: new Date().toISOString(),
    app: 'NadiDonor',
    donors: store.donors,
    requests: store.requests,
    bookings: store.bookings,
    events: store.events || [],
    stockData: store.stockData,
    siteSettings: store.siteSettings,
    donationSettings: store.donationSettings,
    donationComments: store.donationComments,
  });
});

app.post('/api/admin/restore-backup', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = (req.body || {}) as {
    donors?: Donor[];
    requests?: BloodRequest[];
    bookings?: BookingTicket[];
    events?: DonorEvent[];
    stockData?: BloodStockItem[];
    siteSettings?: Partial<SiteSettings>;
    donationSettings?: Partial<DonationSettings>;
    donationComments?: DonationComment[];
  };
  const store = loadStore();
  const restored: string[] = [];
  if (Array.isArray(body.donors)) {
    store.donors = body.donors;
    restored.push(`pendonor (${body.donors.length})`);
  }
  if (Array.isArray(body.requests)) {
    store.requests = body.requests;
    restored.push(`permintaan (${body.requests.length})`);
  }
  if (Array.isArray(body.bookings)) {
    store.bookings = body.bookings;
    restored.push(`booking (${body.bookings.length})`);
  }
  if (Array.isArray(body.events)) {
    store.events = body.events;
    restored.push(`aksi donor (${body.events.length})`);
  }
  if (Array.isArray(body.stockData) && body.stockData.length > 0) {
    store.stockData = body.stockData;
    restored.push(`stok (${body.stockData.length})`);
  }
  if (body.siteSettings && typeof body.siteSettings === 'object') {
    const validated = validateAndMergeSiteSettings(store.siteSettings, body.siteSettings);
    if (validated.settings) {
      store.siteSettings = validated.settings;
      restored.push('pengaturan situs');
    }
  }
  if (body.donationSettings && typeof body.donationSettings === 'object') {
    const validated = validateAndMergeDonationSettings(store.donationSettings, body.donationSettings);
    if (validated.settings) {
      store.donationSettings = validated.settings;
      restored.push('pengaturan donasi');
    }
  }
  if (Array.isArray(body.donationComments)) {
    store.donationComments = body.donationComments;
    restored.push(`komentar donasi (${body.donationComments.length})`);
  }
  if (restored.length === 0) {
    res.status(400).json({ error: 'Tidak ada data cadangan yang valid di dalam file JSON.' });
    return;
  }
  appendAuditLog(
    store,
    currentUser.id,
    currentUser.name,
    'ADMIN_RESTORE_BACKUP',
    `Memulihkan cadangan ke database: ${restored.join(', ')}`
  );
  saveStore(store);
  res.json({ ok: true, restored });
});

app.post('/api/admin/reset-demo', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  store.donors = structuredClone(DEFAULT_DONORS);
  store.requests = structuredClone(DEFAULT_REQUESTS);
  store.bookings = [];
  store.events = structuredClone(DEFAULT_EVENTS);
  store.stockData = structuredClone(DEFAULT_STOCK_DATA);
  appendAuditLog(store, currentUser.id, currentUser.name, 'ADMIN_RESET_DEMO', 'Reset data Bursa/UTD ke awal');
  saveStore(store);
  res.json({
    donors: store.donors,
    requests: store.requests,
    bookings: store.bookings,
    events: store.events,
    stockData: store.stockData,
  });
});

// =========================================================================
// 6. VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD) ON PORT 3000
// =========================================================================

async function startServer() {
  const hydration = await hydrateStoreFromD1();
  console.log(
    `NadiDonor storage mode: ${hydration.d1Active ? 'Cloudflare D1 (Connected)' : 'Local JSON Fallback'}`
  );

  const port = Number(process.env['PORT'] || 3000);
  // Dynamic ads.txt served from saved Admin Panel SiteSettings (auto-synced with AdSense Publisher ID)
  app.get('/ads.txt', (_req, res) => {
    const store = loadStore();
    const content = resolveAdsTxtContent(store.siteSettings || DEFAULT_SITE_SETTINGS);
    res
      .status(200)
      .setHeader('Content-Type', 'text/plain; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .send(content);
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // In Vite middleware mode with HMR/WS disabled, @vite/client still exports
    // updateStyle/removeStyle/createHotContext for CSS & modules, so keep it
    // intact while skipping the unused HMR WebSocket connection attempt.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.status(200).type('application/javascript; charset=utf-8').send(patched);
      } catch (err) {
        next(err);
      }
    });
    // Server-side inject AdSense meta tag into HTML documents in dev mode as well
    app.use(async (req, res, next) => {
      const accept = String(req.headers.accept || '');
      const isHtmlRoute =
        req.method === 'GET' &&
        accept.includes('text/html') &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        !req.path.includes('.');
      if (!isHtmlRoute) {
        next();
        return;
      }
      try {
        const rawHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const store = loadStore();
        const finalHtml = injectAdsenseIntoHtml(
          transformed,
          store.siteSettings || DEFAULT_SITE_SETTINGS
        );
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(finalHtml);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath, { index: false }));
    app.get(/.*/, (_req, res) => {
      try {
        const rawHtml = fs.readFileSync(path.join(distPath, 'index.html'), 'utf8');
        const store = loadStore();
        const finalHtml = injectAdsenseIntoHtml(
          rawHtml,
          store.siteSettings || DEFAULT_SITE_SETTINGS
        );
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(finalHtml);
      } catch {
        res.sendFile(path.join(distPath, 'index.html'));
      }
    });
  }

  const httpServer = http.createServer(app);
  const chatWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsedUrl = new URL(req.url || '/', 'http://localhost');
      if (parsedUrl.pathname !== '/ws/chat') {
        socket.destroy();
        return;
      }

      if (!isAllowedRequestOrigin(req as unknown as Request)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const cookies = parseRawCookieHeader(req.headers.cookie);
      const session = getSession(cookies[SESSION_COOKIE_NAME]);
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const store = loadStore();
      const user = store.users.find((u) => u.id === session.userId && u.status !== 'suspended');
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      chatWss.handleUpgrade(req, socket, head, (ws) => {
        let userSockets = chatClients.get(user.id);
        if (!userSockets) {
          userSockets = new Set();
          chatClients.set(user.id, userSockets);
        }
        userSockets.add(ws);

        ws.send(
          JSON.stringify({
            type: 'chat:connected',
            userId: user.id,
            onlineUserIds: getOnlineChatUserIds(),
          })
        );
        broadcastChatPresence();

        ws.on('message', (rawData) => {
          try {
            const parsed = JSON.parse(String(rawData)) as {
              type?: string;
              conversationId?: string;
            };
            if (parsed.type === 'chat:ping') {
              ws.send(JSON.stringify({ type: 'chat:pong', ts: Date.now() }));
              return;
            }
            if (parsed.type === 'chat:typing' && parsed.conversationId) {
              const latestStore = loadStore();
              const conv = (latestStore.conversations || []).find(
                (c) => c.id === parsed.conversationId && c.participantIds.includes(user.id)
              );
              if (conv) {
                const peerId = conv.participantIds.find((pid) => pid !== user.id);
                if (peerId) {
                  sendChatEventToUsers([peerId], {
                    type: 'chat:typing',
                    conversationId: conv.id,
                    userId: user.id,
                    userName: user.name,
                  });
                }
              }
            }
          } catch {
            // ignore malformed WS frames
          }
        });

        ws.on('close', () => {
          const set = chatClients.get(user.id);
          if (set) {
            set.delete(ws);
            if (set.size === 0) {
              chatClients.delete(user.id);
            }
          }
          broadcastChatPresence();
        });
      });
    } catch {
      socket.destroy();
    }
  });

  // Periodic background sweep to prune expired chat messages and delete expired chat photos from DB
  const retentionTimer = setInterval(() => {
    const latestStore = loadStore();
    void enforceChatRetentionAndCleanup(latestStore, { pruneOrphans: true });
  }, 5 * 60 * 1000);
  retentionTimer.unref?.();

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`NadiDonor full-stack server listening on http://0.0.0.0:${port}`);
    // Run an initial retention cleanup pass on startup
    const initialStore = loadStore();
    void enforceChatRetentionAndCleanup(initialStore, { pruneOrphans: true });
  });
}

startServer();
