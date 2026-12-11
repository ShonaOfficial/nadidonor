import { DEFAULT_DONATION_SETTINGS } from '../constants/nadidonor';
import type {
  DonationAccount,
  DonationAccountType,
  DonationComment,
  DonationSettings,
} from '../types/nadidonor';

const ALLOWED_ACCOUNT_TYPES: DonationAccountType[] = ['bank', 'ewallet', 'qris', 'other'];

export function sanitizeDigitsOnly(raw: string, maxLength = 12): string {
  return raw.replace(/\D/g, '').slice(0, maxLength);
}

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export function sanitizeDonationMediaUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 500) return null;
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function validateAndMergeDonationSettings(
  current: DonationSettings | undefined,
  input: Partial<Record<keyof DonationSettings, unknown>>
): { settings?: DonationSettings; error?: string } {
  const base: DonationSettings = {
    ...DEFAULT_DONATION_SETTINGS,
    ...(current || {}),
    accounts: Array.isArray(current?.accounts) ? current.accounts : [],
  };

  const next: DonationSettings = {
    ...base,
    updatedAt: new Date().toISOString(),
  };

  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  if (input.title !== undefined) {
    const val = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '';
    if (val.length < 3) return { error: 'Judul halaman donasi minimal 3 karakter.' };
    next.title = val;
  }
  if (input.subtitle !== undefined) {
    next.subtitle = typeof input.subtitle === 'string' ? input.subtitle.trim().slice(0, 240) : '';
  }
  if (input.description !== undefined) {
    next.description =
      typeof input.description === 'string' ? input.description.trim().slice(0, 800) : '';
  }
  if (input.targetAmount !== undefined) {
    const str = String(input.targetAmount ?? '').trim();
    if (str === '') {
      next.targetAmount = 0;
    } else if (!/^\d+$/.test(str)) {
      return { error: 'Target donasi hanya boleh berisi angka.' };
    } else {
      next.targetAmount = Math.min(1_000_000_000_000, Number(str));
    }
  }
  if (input.qrisImageUrl !== undefined) {
    const clean = sanitizeDonationMediaUrl(input.qrisImageUrl);
    if (clean === null) {
      return { error: 'URL gambar QRIS harus berupa unggahan media atau tautan https:// yang valid.' };
    }
    next.qrisImageUrl = clean;
  }
  if (input.contactWhatsapp !== undefined) {
    next.contactWhatsapp =
      typeof input.contactWhatsapp === 'string' ? input.contactWhatsapp.trim().slice(0, 32) : '';
  }
  if (input.contactNote !== undefined) {
    next.contactNote =
      typeof input.contactNote === 'string' ? input.contactNote.trim().slice(0, 400) : '';
  }

  if (input.accounts !== undefined) {
    if (!Array.isArray(input.accounts)) {
      return { error: 'Daftar rekening donasi tidak valid.' };
    }
    const cleaned: DonationAccount[] = [];
    for (let i = 0; i < Math.min(input.accounts.length, 25); i++) {
      const raw = input.accounts[i] as Partial<DonationAccount> | null | undefined;
      if (!raw || typeof raw !== 'object') continue;
      const provider = typeof raw.provider === 'string' ? raw.provider.trim().slice(0, 80) : '';
      const accountNumber =
        typeof raw.accountNumber === 'string' ? raw.accountNumber.trim().slice(0, 64) : '';
      const accountName =
        typeof raw.accountName === 'string' ? raw.accountName.trim().slice(0, 100) : '';
      if (!provider || !accountNumber) continue;
      const rawType = raw.type as DonationAccountType;
      const type: DonationAccountType = ALLOWED_ACCOUNT_TYPES.includes(rawType) ? rawType : 'bank';
      const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim().slice(0, 40)
          : `ACC-${Date.now()}-${i}`;
      cleaned.push({
        id,
        type,
        provider,
        accountNumber,
        accountName: accountName || 'NadiDonor',
        note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 140) : '',
      });
    }
    next.accounts = cleaned;
  }

  if (input.commentsEnabled !== undefined) next.commentsEnabled = Boolean(input.commentsEnabled);
  if (input.commentsPerPage !== undefined) {
    const parsed = Number(input.commentsPerPage);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      return { error: 'Jumlah komentar per muatan harus bilangan bulat antara 1 sampai 50.' };
    }
    next.commentsPerPage = parsed;
  }
  if (input.allowAnonymousName !== undefined) {
    next.allowAnonymousName = Boolean(input.allowAnonymousName);
  }
  if (input.showAmountField !== undefined) {
    next.showAmountField = Boolean(input.showAmountField);
  }
  if (input.requireLoginToComment !== undefined) {
    next.requireLoginToComment = Boolean(input.requireLoginToComment);
  }

  return { settings: next };
}

export function maskPublicDonationComment(comment: DonationComment): DonationComment {
  const hidden = Boolean(comment.hideName);
  return {
    id: comment.id,
    authorName: hidden ? '' : comment.authorName,
    displayName: hidden ? 'Hamba Allah (Anonim)' : comment.displayName || comment.authorName || 'Donatur',
    hideName: hidden,
    amount: Number.isFinite(comment.amount) && comment.amount > 0 ? Math.floor(comment.amount) : 0,
    message: comment.message,
    createdAt: comment.createdAt,
  };
}
