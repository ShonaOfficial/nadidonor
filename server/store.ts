import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DONORS,
  DEFAULT_REQUESTS,
  DEFAULT_STOCK_DATA,
} from '../src/data/constants.ts';
import type {
  BloodRequest,
  BloodStockItem,
  BloodType,
  BookingTicket,
  Donor,
} from '../src/types/nadidonor.ts';

export type AuthProvider = 'google' | 'cloudflare' | 'email';
export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';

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

export interface NadiDonorStore {
  users: ServerUser[];
  adminPasscodeHash: string | null;
  donors: Donor[];
  requests: BloodRequest[];
  bookings: BookingTicket[];
  stockData: BloodStockItem[];
  auditLogs: AuditLogEntry[];
}

const DATA_DIR = path.resolve('data');
const STORE_PATH = path.resolve(DATA_DIR, 'nadidonor-store.json');

function createInitialStore(): NadiDonorStore {
  return {
    users: [],
    adminPasscodeHash: null,
    donors: structuredClone(DEFAULT_DONORS),
    requests: structuredClone(DEFAULT_REQUESTS),
    bookings: [],
    stockData: structuredClone(DEFAULT_STOCK_DATA),
    auditLogs: [],
  };
}

const globalRef = globalThis as typeof globalThis & {
  __nadidonorStore?: NadiDonorStore;
};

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
    console.error('Failed to persist store:', err);
  }
}

export function toPublicUser(user: ServerUser): PublicUser {
  const { passwordHash: _omitted, ...safe } = user;
  return safe;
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
}
