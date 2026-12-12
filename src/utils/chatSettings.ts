import { DEFAULT_CHAT_SETTINGS } from '../constants/nadidonor';
import type { ChatSettings } from '../types/nadidonor';
import { parseChatAutoDeleteHours } from './chatRetention';
import { sanitizeHttpUrl } from './whatsappChat';

export function validateAndMergeChatSettings(
  current: ChatSettings | undefined,
  patch: Partial<Record<keyof ChatSettings, unknown>>
): { settings?: ChatSettings; error?: string } {
  const base: ChatSettings = {
    ...DEFAULT_CHAT_SETTINGS,
    ...(current || {}),
  };

  const next: ChatSettings = { ...base };

  if (patch.inAppChatEnabled !== undefined) {
    next.inAppChatEnabled = Boolean(patch.inAppChatEnabled);
  }

  if (patch.defaultAutoDeleteHours !== undefined) {
    const parsed = parseChatAutoDeleteHours(patch.defaultAutoDeleteHours);
    if (parsed === null) {
      return {
        error: 'Jadwal hapus otomatis harus salah satu dari: Nonaktif, 24 Jam, 3 Hari, 7 Hari, 14 Hari, atau 30 Hari.',
      };
    }
    next.defaultAutoDeleteHours = parsed;
  }

  if (patch.waDonorTemplate !== undefined) {
    const val = String(patch.waDonorTemplate ?? '').trim();
    if (!val) {
      return { error: 'Template pesan WA untuk pendonor tidak boleh kosong.' };
    }
    if (val.length > 1000) {
      return { error: 'Template pesan WA pendonor maksimal 1000 karakter.' };
    }
    next.waDonorTemplate = val;
  }

  if (patch.waRequestInviteTemplate !== undefined) {
    const val = String(patch.waRequestInviteTemplate ?? '').trim();
    if (!val) {
      return { error: 'Template pesan WA undangan permintaan darah tidak boleh kosong.' };
    }
    if (val.length > 1000) {
      return { error: 'Template pesan WA undangan maksimal 1000 karakter.' };
    }
    next.waRequestInviteTemplate = val;
  }

  if (patch.waSeekerTemplate !== undefined) {
    const val = String(patch.waSeekerTemplate ?? '').trim();
    if (!val) {
      return { error: 'Template pesan WA untuk pencari donor tidak boleh kosong.' };
    }
    if (val.length > 1000) {
      return { error: 'Template pesan WA pencari donor maksimal 1000 karakter.' };
    }
    next.waSeekerTemplate = val;
  }

  if (patch.chatFooterUrl !== undefined) {
    const rawUrl = String(patch.chatFooterUrl ?? '').trim();
    if (!rawUrl) {
      return { error: 'URL di akhir pesan wajib diisi (contoh: https://nadidonor.my.id).' };
    }
    const cleanUrl = sanitizeHttpUrl(rawUrl);
    if (!cleanUrl) {
      return { error: 'URL di akhir pesan harus berupa tautan http:// atau https:// yang valid.' };
    }
    if (cleanUrl.length > 260) {
      return { error: 'URL di akhir pesan maksimal 260 karakter.' };
    }
    next.chatFooterUrl = cleanUrl;
  }

  next.updatedAt = new Date().toISOString();
  return { settings: next };
}
