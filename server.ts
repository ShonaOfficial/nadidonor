import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { isD1Configured } from './server/d1Client.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getSession,
  hashPassword,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  sanitizeAvatarUrl,
  saveSession,
  timingSafeStringEqual,
  verifyPassword,
} from './server/oauthHelpers.ts';
import {
  appendAuditLog,
  deleteMediaAsset,
  deleteUserInD1,
  getMediaAsset,
  hydrateStoreFromD1,
  listMediaAssets,
  loadStore,
  saveMediaAsset,
  saveStore,
  toPublicUser,
  type AuthProvider,
  type MediaPurpose,
  type ServerUser,
} from './server/store.ts';
import {
  BLOOD_TYPES,
  DEFAULT_DONORS,
  DEFAULT_REQUESTS,
  DEFAULT_STOCK_DATA,
  UTD_LIST,
} from './src/constants/nadidonor.ts';
import type { BloodType, UrgencyLevel } from './src/types/nadidonor.ts';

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
    if (!user.avatarUrl && params.avatarUrl) {
      user.avatarUrl = sanitizeAvatarUrl(params.avatarUrl) || '';
    }
    if (shouldBeAdminByEnv) {
      user.role = 'admin';
    }
    user.lastLoginAt = now;
    user.updatedAt = now;
    appendAuditLog(store, user.id, user.name, 'OAUTH_LOGIN', `Masuk via ${params.provider}`);
    saveStore(store);
    return user;
  }

  const isFirstUser = store.users.length === 0 && !process.env['ADMIN_PASSCODE'];
  user = {
    id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name: params.name.trim() || normalizedEmail.split('@')[0],
    email: normalizedEmail,
    avatarUrl: sanitizeAvatarUrl(params.avatarUrl) || '',
    role: shouldBeAdminByEnv || isFirstUser ? 'admin' : 'user',
    status: 'active',
    provider: params.provider,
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

app.get('/api/auth/config', (_req, res) => {
  const store = loadStore();
  res.json({
    googleConfigured: Boolean(process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']),
    d1Configured: isD1Configured(),
    qrConfigured: Boolean(process.env['GARISKODE_API_KEY']),
    turnstileSiteKey: process.env['VITE_CLOUDFLARE_TURNSTILE_SITE_KEY'] || '',
    turnstileEnforced: Boolean(process.env['CLOUDFLARE_TURNSTILE_SECRET_KEY']),
    hasAdmin: store.users.some((u) => u.role === 'admin'),
    adminPasscodeEnvConfigured: Boolean(process.env['ADMIN_PASSCODE']),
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

// Google OAuth URL
app.get('/api/auth/google/url', (req, res) => {
  const clientId = process.env['GOOGLE_CLIENT_ID'];
  if (!clientId || !process.env['GOOGLE_CLIENT_SECRET']) {
    res.status(500).json({
      error: 'GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET belum dikonfigurasi di Settings > Secrets.',
    });
    return;
  }

  const redirectUri = getRedirectUri('/auth/callback/google', req);
  const { state, nonce } = createOAuthState('google', redirectUri);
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
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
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

    const user = upsertOAuthUser({
      email: profile.email,
      name: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture || '',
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
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Gagal memproses login Google.'));
  }
});

// Register with Email + Password
app.post('/api/auth/register', requireOriginForMutation, async (req, res) => {
  const body = req.body as {
    name?: unknown;
    email?: unknown;
    password?: unknown;
    bloodType?: unknown;
    city?: unknown;
    phone?: unknown;
    turnstileToken?: unknown;
  };

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;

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
    res.status(400).json({ error: 'Verifikasi Cloudflare Turnstile gagal atau belum diselesaikan.' });
    return;
  }

  const store = loadStore();
  if (store.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
    return;
  }

  const now = new Date().toISOString();
  const bloodType =
    typeof body.bloodType === 'string' && BLOOD_TYPES.includes(body.bloodType as BloodType)
      ? (body.bloodType as BloodType)
      : 'O+';

  const isFirstUser = store.users.length === 0 && !process.env['ADMIN_PASSCODE'];
  const newUser: ServerUser = {
    id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name,
    email,
    avatarUrl: '',
    role: isFirstUser ? 'admin' : 'user',
    status: 'active',
    provider: 'email',
    passwordHash: hashPassword(password),
    bloodType,
    city: typeof body.city === 'string' ? body.city.trim().slice(0, 80) : 'Kab. Landak',
    phone: typeof body.phone === 'string' ? body.phone.trim().slice(0, 24) : '',
    turnstileVerified: Boolean(process.env['CLOUDFLARE_TURNSTILE_SECRET_KEY']),
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };

  store.users.unshift(newUser);
  appendAuditLog(
    store,
    newUser.id,
    newUser.name,
    'USER_REGISTER',
    `Pendaftaran akun baru via Email (${newUser.role})`
  );
  saveStore(store);

  const sessionId = saveSession(newUser.id, 'email');
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.status(201).json({ user: toPublicUser(newUser) });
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
    res.status(400).json({ error: 'Verifikasi Cloudflare Turnstile gagal atau belum diselesaikan.' });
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
    body.purpose === 'request_doc' || body.purpose === 'general' ? body.purpose : 'avatar';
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
    console.error('Failed to store media in D1:', err);
    res.status(500).json({ error: 'Gagal menyimpan media ke Cloudflare D1.' });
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

  user.updatedAt = new Date().toISOString();
  appendAuditLog(store, user.id, user.name, 'PROFILE_UPDATE', 'Memperbarui nama/foto/profil pengguna');
  saveStore(store);
  res.json({ user: toPublicUser(user) });
});

app.post('/api/admin/claim', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const body = req.body as { passcode?: unknown };
  const passcode = typeof body.passcode === 'string' ? body.passcode : '';

  const store = loadStore();
  const user = store.users.find((u) => u.id === currentUser.id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const envPasscode = process.env['ADMIN_PASSCODE'];
  if (envPasscode && envPasscode.length > 0) {
    if (!passcode || !timingSafeStringEqual(passcode, envPasscode)) {
      res.status(403).json({ error: 'Kode sandi Admin tidak sesuai.' });
      return;
    }
    user.role = 'admin';
    user.updatedAt = new Date().toISOString();
    appendAuditLog(store, user.id, user.name, 'ADMIN_CLAIM', 'Klaim Admin terverifikasi via ADMIN_PASSCODE');
    saveStore(store);
    res.json({ user: toPublicUser(user) });
    return;
  }

  const adminExists = store.users.some((u) => u.role === 'admin');
  if (adminExists || store.adminPasscodeHash) {
    if (store.adminPasscodeHash && passcode && verifyPassword(passcode, store.adminPasscodeHash)) {
      user.role = 'admin';
      user.updatedAt = new Date().toISOString();
      appendAuditLog(store, user.id, user.name, 'ADMIN_CLAIM', 'Klaim Admin terverifikasi');
      saveStore(store);
      res.json({ user: toPublicUser(user) });
      return;
    }
    res.status(403).json({ error: 'Admin sudah terdaftar. Minta Admin saat ini untuk memberi akses.' });
    return;
  }

  if (passcode.length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Buat kata sandi Admin minimal 6 karakter.' });
    return;
  }

  store.adminPasscodeHash = hashPassword(passcode);
  user.role = 'admin';
  user.updatedAt = new Date().toISOString();
  appendAuditLog(store, user.id, user.name, 'ADMIN_BOOTSTRAP', 'Klaim Admin pertama berhasil');
  saveStore(store);
  res.json({ user: toPublicUser(user) });
});

// =========================================================================
// 4. PLATFORM DATA API (BURSA, DONORS, REQUESTS, BOOKINGS, STOCK)
// =========================================================================

app.get('/api/data', (req, res) => {
  const store = loadStore();
  const currentUser = getAuthenticatedUser(req);
  const isAdmin = currentUser?.role === 'admin';

  const safeDonors = store.donors.map((d) => ({
    ...d,
    nik: isAdmin ? d.nik : `${d.nik.slice(0, 6)}000000${d.nik.slice(-4)}`,
  }));

  res.json({
    donors: safeDonors,
    requests: store.requests,
    bookings: store.bookings,
    stockData: store.stockData,
  });
});

app.post('/api/donors', requireOriginForMutation, (req, res) => {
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
  }>;

  if (!b.name || !b.nik || !/^\d{16}$/.test(b.nik) || !b.dob || !b.weight || b.weight < 45) {
    res.status(400).json({ error: 'Data pendaftaran pendonor tidak valid.' });
    return;
  }

  const store = loadStore();
  const todayStr = new Date().toISOString().split('T')[0];
  const donorId = `ND-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const newDonor = {
    id: donorId,
    name: b.name.trim().slice(0, 100),
    nik: b.nik,
    dob: b.dob,
    gender: b.gender === 'Perempuan' ? ('Perempuan' as const) : ('Laki-laki' as const),
    weight: Number(b.weight),
    bloodType: BLOOD_TYPES.includes(b.bloodType as BloodType) ? (b.bloodType as BloodType) : 'O+',
    phone: (b.phone || '').trim().slice(0, 24),
    city: (b.city || 'Kab. Landak').trim().slice(0, 80),
    lastDonorDate: b.lastDonorDate || '',
    donationCount: b.lastDonorDate ? 1 : 0,
    registeredAt: todayStr,
    donations: b.lastDonorDate
      ? [
          {
            id: `DON-${Date.now()}`,
            date: b.lastDonorDate,
            location: (b.city || 'Kab. Landak').trim(),
            component: 'Whole Blood' as const,
            bags: 1,
            note: 'Riwayat donasi sebelum registrasi digital',
          },
        ]
      : [],
  };

  store.donors.unshift(newDonor);
  const currentUser = getAuthenticatedUser(req);
  if (currentUser) {
    const user = store.users.find((u) => u.id === currentUser.id);
    if (user) {
      user.linkedDonorId = newDonor.id;
      user.bloodType = newDonor.bloodType;
    }
    appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_REGISTER', `Mendaftarkan pendonor ${newDonor.id}`);
  }
  saveStore(store);
  res.status(201).json({ donor: newDonor });
});

app.patch('/api/donors/:id', requireOriginForMutation, requireAuth, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  const donor = store.donors.find((d) => d.id === req.params['id']);
  if (!donor) {
    res.status(404).json({ error: 'Pendonor tidak ditemukan.' });
    return;
  }
  if (currentUser.role !== 'admin' && currentUser.linkedDonorId !== donor.id) {
    res.status(403).json({ error: 'Hanya pemilik kartu atau Admin yang dapat mengubah data ini.' });
    return;
  }

  const b = req.body as Partial<{
    name: string;
    weight: number;
    phone: string;
    city: string;
    lastDonorDate: string;
    bloodType: BloodType;
    recordDonationToday: boolean;
    location: string;
    note: string;
  }>;

  if (b.recordDonationToday) {
    const todayStr = new Date().toISOString().split('T')[0];
    donor.lastDonorDate = todayStr;
    donor.donationCount = (donor.donationCount || 0) + 1;
    donor.donations = [
      {
        id: `DON-${Date.now()}`,
        date: todayStr,
        location: (b.location || 'UTD PMI').slice(0, 100),
        component: 'Whole Blood',
        bags: 1,
        note: (b.note || 'Donor sukarela').slice(0, 140),
      },
      ...(donor.donations || []),
    ];
  } else {
    if (typeof b.name === 'string' && b.name.trim()) donor.name = b.name.trim().slice(0, 100);
    if (typeof b.weight === 'number' && b.weight >= 45) donor.weight = b.weight;
    if (typeof b.phone === 'string') donor.phone = b.phone.trim().slice(0, 24);
    if (typeof b.city === 'string' && b.city.trim()) donor.city = b.city.trim().slice(0, 80);
    if (typeof b.lastDonorDate === 'string') donor.lastDonorDate = b.lastDonorDate;
    if (b.bloodType && BLOOD_TYPES.includes(b.bloodType)) donor.bloodType = b.bloodType;
  }

  appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_UPDATE', `Memperbarui pendonor ${donor.id}`);
  saveStore(store);
  res.json({ donor });
});

app.delete('/api/donors/:id', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  if (store.donors.length <= 1) {
    res.status(400).json({ error: 'Minimal harus ada 1 pendonor aktif.' });
    return;
  }
  store.donors = store.donors.filter((d) => d.id !== req.params['id']);
  appendAuditLog(store, currentUser.id, currentUser.name, 'DONOR_DELETE', `Menghapus pendonor ${req.params['id']}`);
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
  const newReq = {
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
    pledges: [],
  };

  store.requests.unshift(newReq);
  const currentUser = getAuthenticatedUser(req);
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

app.post('/api/admin/reset-demo', requireOriginForMutation, requireAdmin, (req, res) => {
  const currentUser = (req as Request & { currentUser: ServerUser }).currentUser;
  const store = loadStore();
  store.donors = structuredClone(DEFAULT_DONORS);
  store.requests = structuredClone(DEFAULT_REQUESTS);
  store.bookings = [];
  store.stockData = structuredClone(DEFAULT_STOCK_DATA);
  appendAuditLog(store, currentUser.id, currentUser.name, 'ADMIN_RESET_DEMO', 'Reset data Bursa/UTD ke awal');
  saveStore(store);
  res.json({
    donors: store.donors,
    requests: store.requests,
    bookings: store.bookings,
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
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`NadiDonor full-stack server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
