import type { ChatAutoDeleteHours, ChatConversation, ChatMessage } from '../types/nadidonor';

export const CHAT_AUTO_DELETE_OPTIONS: Array<{
  hours: ChatAutoDeleteHours;
  label: string;
  shortLabel: string;
}> = [
  { hours: 24, label: '24 Jam', shortLabel: '24 Jam' },
  { hours: 72, label: '3 Hari', shortLabel: '3 Hari' },
  { hours: 168, label: '7 Hari', shortLabel: '7 Hari' },
  { hours: 336, label: '14 Hari', shortLabel: '14 Hari' },
  { hours: 720, label: '30 Hari', shortLabel: '30 Hari' },
  { hours: 0, label: 'Nonaktif (Simpan Manual)', shortLabel: 'Mati' },
];

export const VALID_CHAT_AUTO_DELETE_HOURS: readonly ChatAutoDeleteHours[] = [
  0, 24, 72, 168, 336, 720,
];

export function parseChatAutoDeleteHours(raw: unknown): ChatAutoDeleteHours | null {
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  if ((VALID_CHAT_AUTO_DELETE_HOURS as readonly number[]).includes(intVal)) {
    return intVal as ChatAutoDeleteHours;
  }
  return null;
}

export function getChatAutoDeleteLabel(hours?: number): string {
  const found = CHAT_AUTO_DELETE_OPTIONS.find((o) => o.hours === hours);
  return found ? found.label : '7 Hari';
}

export function getChatAutoDeleteShortLabel(hours?: number): string {
  const found = CHAT_AUTO_DELETE_OPTIONS.find((o) => o.hours === hours);
  return found ? found.shortLabel : '7 Hari';
}

export function computeMessageExpiresAt(
  createdAtIso: string,
  autoDeleteHours?: ChatAutoDeleteHours
): string | undefined {
  if (!autoDeleteHours || autoDeleteHours <= 0) return undefined;
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) return undefined;
  return new Date(createdMs + autoDeleteHours * 3600 * 1000).toISOString();
}

export function isChatMessageExpired(
  msg: ChatMessage,
  convAutoDeleteHours: ChatAutoDeleteHours | undefined,
  nowMs: number = Date.now()
): boolean {
  if (msg.expiresAt) {
    const expMs = Date.parse(msg.expiresAt);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return true;
    }
  }
  if (convAutoDeleteHours && convAutoDeleteHours > 0) {
    const createdMs = Date.parse(msg.createdAt);
    if (!Number.isNaN(createdMs) && createdMs + convAutoDeleteHours * 3600 * 1000 <= nowMs) {
      return true;
    }
  }
  return false;
}

/**
 * Prune expired messages (and stale empty conversations) according to each conversation's
 * configured autoDeleteHours or message expiresAt timestamp, returning the surviving
 * conversations plus the list of expired media IDs to permanently delete from storage/DB.
 */
export function pruneExpiredChatConversations(
  conversations: ChatConversation[],
  defaultAutoDeleteHours: ChatAutoDeleteHours = 168,
  nowMs: number = Date.now()
): {
  conversations: ChatConversation[];
  changed: boolean;
  expiredMediaIds: string[];
  prunedMessagesCount: number;
  prunedConversationsCount: number;
} {
  if (!Array.isArray(conversations) || conversations.length === 0) {
    return {
      conversations: [],
      changed: false,
      expiredMediaIds: [],
      prunedMessagesCount: 0,
      prunedConversationsCount: 0,
    };
  }

  let changed = false;
  let prunedMessagesCount = 0;
  let prunedConversationsCount = 0;
  const expiredMediaIdSet = new Set<string>();
  const keptConversations: ChatConversation[] = [];

  for (const conv of conversations) {
    const effectiveHours: ChatAutoDeleteHours =
      conv.autoDeleteHours !== undefined
        ? (parseChatAutoDeleteHours(conv.autoDeleteHours) ?? defaultAutoDeleteHours)
        : defaultAutoDeleteHours;

    const origMessages = Array.isArray(conv.messages) ? conv.messages : [];
    const survivingMessages: ChatMessage[] = [];

    for (const msg of origMessages) {
      if (isChatMessageExpired(msg, effectiveHours, nowMs)) {
        prunedMessagesCount += 1;
        changed = true;
        if (msg.imageMediaId) {
          expiredMediaIdSet.add(msg.imageMediaId);
        } else if (typeof msg.imageUrl === 'string' && msg.imageUrl.startsWith('/api/media/')) {
          const derived = msg.imageUrl.slice('/api/media/'.length).trim();
          if (derived) expiredMediaIdSet.add(derived);
        }
      } else {
        survivingMessages.push(msg);
      }
    }

    // If all messages expired and the conversation itself has been inactive past its retention window,
    // prune the empty conversation from the database too.
    if (effectiveHours > 0 && survivingMessages.length === 0) {
      const lastActivityMs = Date.parse(conv.updatedAt || conv.createdAt || '');
      if (!Number.isNaN(lastActivityMs) && lastActivityMs + effectiveHours * 3600 * 1000 <= nowMs) {
        prunedConversationsCount += 1;
        changed = true;
        continue;
      }
    }

    if (survivingMessages.length !== origMessages.length) {
      keptConversations.push({
        ...conv,
        messages: survivingMessages,
      });
    } else {
      keptConversations.push(conv);
    }
  }

  return {
    conversations: keptConversations,
    changed,
    expiredMediaIds: Array.from(expiredMediaIdSet),
    prunedMessagesCount,
    prunedConversationsCount,
  };
}

export function formatRemainingRetention(expiresAt?: string): string {
  if (!expiresAt) return '';
  const diffMs = Date.parse(expiresAt) - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'Segera terhapus';
  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes < 60) return `Hapus ±${totalMinutes} mnt`;
  const totalHours = Math.ceil(diffMs / 3600000);
  if (totalHours < 24) return `Hapus ±${totalHours} jam`;
  const totalDays = Math.ceil(diffMs / (24 * 3600000));
  return `Hapus ±${totalDays} hari`;
}
