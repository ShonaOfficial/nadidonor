import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DONORS,
  DEFAULT_REQUESTS,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_STOCK_DATA,
} from '../src/constants/nadidonor.ts';
import type {
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
  Donor,
  SiteSettings,
} from '../src/types/nadidonor.ts';
import { ensureD1Schema, enqueueD1Task, isD1Configured, queryD1 } from './d1Client.ts';

export type AuthProvider = 'google' | 'email';
export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';
export type MediaPurpose = 'avatar' | 'request_doc' | 'general';

export interface ServerUser {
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
  googleLinked?: boolean;
  turnstileVerified?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  role: UserRole;
  status: UserStatus;
  provider: AuthProvider;
  bloodType?: BloodType;
  phone?: string;
  city?: string;
  linkedDonorId?: string;
  googleLinked?: boolean;
  hasPassword?: boolean;
  turnstileVerified?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  detail: string;
}

export interface MediaAsset {
  id: string;
  ownerUserId: string;
  purpose: MediaPurpose;
  filename: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  byteSize: number;
  dataBase64: string;
  createdAt: string;
}

export interface MediaAssetSummary {
  id: string;
  ownerUserId: string;
  purpose: MediaPurpose;
  filename: string;
  mimeType: string;
  byteSize: number;
  url: string;
  createdAt: string;
}

export interface NadiDonorStore {
  users: ServerUser[];
  adminPasscodeHash: string | null;
  donors: Donor[];
  requests: BloodRequest[];
  bookings: BookingTicket[];
  stockData: BloodStockItem[];
  siteSettings: SiteSettings;
  auditLogs: AuditLogEntry[];
}

const DATA_DIR = path.resolve('data');
const STORE_PATH = path.resolve(DATA_DIR, 'nadidonor-store.json');
const MEDIA_FALLBACK_PATH = path.resolve(DATA_DIR, 'nadidonor-media.json');

function createInitialStore(): NadiDonorStore {
  return {
    users: [],
    adminPasscodeHash: null,
    donors: structuredClone(DEFAULT_DONORS),
    requests: structuredClone(DEFAULT_REQUESTS),
    bookings: [],
    stockData: structuredClone(DEFAULT_STOCK_DATA),
    siteSettings: structuredClone(DEFAULT_SITE_SETTINGS),
    auditLogs: [],
  };
}

const globalRef = globalThis as typeof globalThis & {
  __nadidonorStore?: NadiDonorStore;
  __nadidonorMediaFallback?: Map<string, MediaAsset>;
};

function loadLocalMediaMap(): Map<string, MediaAsset> {
  if (globalRef.__nadidonorMediaFallback) {
    return globalRef.__nadidonorMediaFallback;
  }
  const map = new Map<string, MediaAsset>();
  try {
    if (fs.existsSync(MEDIA_FALLBACK_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(MEDIA_FALLBACK_PATH, 'utf8')) as MediaAsset[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.id) map.set(item.id, item);
        }
      }
    }
  } catch (err) {
    console.error('Failed to read local media fallback:', err);
  }
  globalRef.__nadidonorMediaFallback = map;
  return map;
}

function saveLocalMediaMap(map: Map<string, MediaAsset>): void {
  globalRef.__nadidonorMediaFallback = map;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = path.resolve(DATA_DIR, `nadidonor-media.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(Array.from(map.values())), 'utf8');
    fs.renameSync(tmp, MEDIA_FALLBACK_PATH);
  } catch (err) {
    console.error('Failed to persist local media fallback:', err);
  }
}

export function loadStore(): NadiDonorStore {
  if (globalRef.__nadidonorStore) {
    return globalRef.__nadidonorStore;
  }

  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<NadiDonorStore>;
      const initial = createInitialStore();
      globalRef.__nadidonorStore = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
        donors: Array.isArray(parsed.donors) && parsed.donors.length > 0 ? parsed.donors : initial.donors,
        requests: Array.isArray(parsed.requests) ? parsed.requests : initial.requests,
        bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
        stockData: Array.isArray(parsed.stockData) && parsed.stockData.length > 0 ? parsed.stockData : initial.stockData,
        siteSettings:
          parsed.siteSettings && typeof parsed.siteSettings === 'object'
            ? { ...initial.siteSettings, ...parsed.siteSettings }
            : initial.siteSettings,
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
      return globalRef.__nadidonorStore;
    }
  } catch (err) {
    console.error('Failed to read store, initializing fresh store:', err);
  }

  globalRef.__nadidonorStore = createInitialStore();
  saveStore(globalRef.__nadidonorStore);
  return globalRef.__nadidonorStore;
}

async function persistFullStoreToD1(store: NadiDonorStore): Promise<void> {
  if (!isD1Configured()) return;
  await ensureD1Schema();
  const now = new Date().toISOString();

  // Upsert collections
  const collections: Array<[string, unknown]> = [
    ['donors', store.donors],
    ['requests', store.requests],
    ['bookings', store.bookings],
    ['stockData', store.stockData],
    ['siteSettings', store.siteSettings],
    ['adminPasscodeHash', store.adminPasscodeHash],
  ];

  for (const [key, value] of collections) {
    await queryD1(
      `INSERT INTO app_collections (collection_key, json_data, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(collection_key) DO UPDATE SET
         json_data = excluded.json_data,
         updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now]
    );
  }

  // Upsert users and remove deleted users
  for (const u of store.users) {
    await queryD1(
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
        u.id,
        u.name,
        u.email,
        u.avatarUrl || '',
        u.role,
        u.status,
        u.provider,
        u.passwordHash || null,
        u.bloodType || null,
        u.phone || null,
        u.city || null,
        u.linkedDonorId || null,
        u.createdAt,
        u.updatedAt,
        u.lastLoginAt,
      ]
    );
  }
}

export async function deleteUserInD1(userId: string): Promise<void> {
  if (!isD1Configured()) return;
  await ensureD1Schema();
  await queryD1('DELETE FROM users WHERE id = ?', [userId]);
}

export async function hydrateStoreFromD1(): Promise<{ d1Active: boolean }> {
  const local = loadStore();
  if (!isD1Configured()) {
    return { d1Active: false };
  }

  try {
    await ensureD1Schema();

    const userRows = await queryD1<{
      id: string;
      name: string;
      email: string;
      avatar_url: string;
      role: UserRole;
      status: UserStatus;
      provider: string;
      password_hash: string | null;
      blood_type: BloodType | null;
      phone: string | null;
      city: string | null;
      linked_donor_id: string | null;
      created_at: string;
      updated_at: string;
      last_login_at: string;
    }>('SELECT * FROM users ORDER BY created_at DESC');

    const collectionRows = await queryD1<{
      collection_key: string;
      json_data: string;
    }>('SELECT collection_key, json_data FROM app_collections');

    const auditRows = await queryD1<AuditLogEntry & { actor_id: string; actor_name: string }>(
      'SELECT id, timestamp, actor_id, actor_name, action, detail FROM audit_logs ORDER BY timestamp DESC LIMIT 120'
    );

    if (collectionRows.length === 0 && userRows.length === 0) {
      // Seed empty D1 database with initial data
      await persistFullStoreToD1(local);
      return { d1Active: true };
    }

    if (userRows.length > 0) {
      local.users = userRows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        avatarUrl: r.avatar_url || '',
        role: r.role === 'admin' ? 'admin' : 'user',
        status: r.status === 'suspended' ? 'suspended' : 'active',
        provider: r.provider === 'google' ? 'google' : 'email',
        passwordHash: r.password_hash || undefined,
        bloodType: r.blood_type || undefined,
        phone: r.phone || undefined,
        city: r.city || undefined,
        linkedDonorId: r.linked_donor_id || undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        lastLoginAt: r.last_login_at,
      }));
    }

    for (const row of collectionRows) {
      try {
        const parsed = JSON.parse(row.json_data);
        if (row.collection_key === 'donors' && Array.isArray(parsed) && parsed.length > 0) {
          local.donors = parsed;
        } else if (row.collection_key === 'requests' && Array.isArray(parsed)) {
          local.requests = parsed;
        } else if (row.collection_key === 'bookings' && Array.isArray(parsed)) {
          local.bookings = parsed;
        } else if (row.collection_key === 'stockData' && Array.isArray(parsed) && parsed.length > 0) {
          local.stockData = parsed;
        } else if (row.collection_key === 'siteSettings' && parsed && typeof parsed === 'object') {
          local.siteSettings = { ...DEFAULT_SITE_SETTINGS, ...parsed };
        } else if (row.collection_key === 'adminPasscodeHash') {
          local.adminPasscodeHash = typeof parsed === 'string' ? parsed : null;
        }
      } catch {
        // ignore invalid collection JSON
      }
    }

    if (auditRows.length > 0) {
      local.auditLogs = auditRows.map((a) => ({
        id: a.id,
        timestamp: a.timestamp,
        actorId: a.actor_id,
        actorName: a.actor_name,
        action: a.action,
        detail: a.detail,
      }));
    }

    globalRef.__nadidonorStore = local;
    return { d1Active: true };
  } catch (err) {
    console.error('Failed to hydrate from Cloudflare D1, using local fallback:', err);
    return { d1Active: false };
  }
}

export function saveStore(store: NadiDonorStore): void {
  globalRef.__nadidonorStore = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = path.resolve(DATA_DIR, `nadidonor-store.${process.pid}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store locally:', err);
  }

  if (isD1Configured()) {
    const snapshot = structuredClone(store);
    enqueueD1Task(async () => {
      await persistFullStoreToD1(snapshot);
    });
  }
}

export function toPublicUser(user: ServerUser): PublicUser {
  const { passwordHash, ...safe } = user;
  return {
    ...safe,
    googleLinked: Boolean(user.googleLinked || user.provider === 'google'),
    hasPassword: Boolean(passwordHash),
  };
}

export function appendAuditLog(
  store: NadiDonorStore,
  actorId: string,
  actorName: string,
  action: string,
  detail: string
): void {
  const entry: AuditLogEntry = {
    id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actorId,
    actorName,
    action,
    detail,
  };
  store.auditLogs = [entry, ...store.auditLogs].slice(0, 120);

  if (isD1Configured()) {
    enqueueD1Task(async () => {
      await ensureD1Schema();
      await queryD1(
        `INSERT OR IGNORE INTO audit_logs (id, timestamp, actor_id, actor_name, action, detail)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [entry.id, entry.timestamp, entry.actorId, entry.actorName, entry.action, entry.detail]
      );
    });
  }
}

// =========================================================================
// CLOUDFLARE D1 MEDIA ASSETS (PHOTOS & SUPPORTING IMAGES)
// =========================================================================

export async function saveMediaAsset(asset: MediaAsset): Promise<{ storage: 'cloudflare-d1' | 'local-fallback' }> {
  if (isD1Configured()) {
    await ensureD1Schema();
    await queryD1(
      `INSERT INTO media_assets (id, owner_user_id, purpose, filename, mime_type, byte_size, data_base64, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        asset.id,
        asset.ownerUserId,
        asset.purpose,
        asset.filename,
        asset.mimeType,
        asset.byteSize,
        asset.dataBase64,
        asset.createdAt,
      ]
    );
    return { storage: 'cloudflare-d1' };
  }

  const map = loadLocalMediaMap();
  map.set(asset.id, asset);
  saveLocalMediaMap(map);
  return { storage: 'local-fallback' };
}

export async function getMediaAsset(id: string): Promise<MediaAsset | null> {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) return null;

  if (isD1Configured()) {
    await ensureD1Schema();
    const rows = await queryD1<{
      id: string;
      owner_user_id: string;
      purpose: MediaPurpose;
      filename: string;
      mime_type: MediaAsset['mimeType'];
      byte_size: number;
      data_base64: string;
      created_at: string;
    }>('SELECT * FROM media_assets WHERE id = ? LIMIT 1', [id]);

    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      ownerUserId: r.owner_user_id,
      purpose: r.purpose,
      filename: r.filename,
      mimeType: r.mime_type,
      byteSize: Number(r.byte_size),
      dataBase64: r.data_base64,
      createdAt: r.created_at,
    };
  }

  return loadLocalMediaMap().get(id) || null;
}

export async function listMediaAssets(): Promise<MediaAssetSummary[]> {
  if (isD1Configured()) {
    await ensureD1Schema();
    const rows = await queryD1<{
      id: string;
      owner_user_id: string;
      purpose: MediaPurpose;
      filename: string;
      mime_type: string;
      byte_size: number;
      created_at: string;
    }>(
      'SELECT id, owner_user_id, purpose, filename, mime_type, byte_size, created_at FROM media_assets ORDER BY created_at DESC LIMIT 100'
    );
    return rows.map((r) => ({
      id: r.id,
      ownerUserId: r.owner_user_id,
      purpose: r.purpose,
      filename: r.filename,
      mimeType: r.mime_type,
      byteSize: Number(r.byte_size),
      url: `/api/media/${r.id}`,
      createdAt: r.created_at,
    }));
  }

  return Array.from(loadLocalMediaMap().values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((a) => ({
      id: a.id,
      ownerUserId: a.ownerUserId,
      purpose: a.purpose,
      filename: a.filename,
      mimeType: a.mimeType,
      byteSize: a.byteSize,
      url: `/api/media/${a.id}`,
      createdAt: a.createdAt,
    }));
}

export async function deleteMediaAsset(id: string): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) return false;

  if (isD1Configured()) {
    await ensureD1Schema();
    await queryD1('DELETE FROM media_assets WHERE id = ?', [id]);
    return true;
  }

  const map = loadLocalMediaMap();
  const existed = map.delete(id);
  if (existed) saveLocalMediaMap(map);
  return existed;
}
