import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthUser,
  ChatAutoDeleteHours,
  ChatConversation,
  ChatMessage,
} from '../types/nadidonor';
import { getChatAutoDeleteLabel } from '../utils/chatRetention';

export interface StartChatPayload {
  targetUserId?: string;
  donorId?: string;
  requestId?: string;
  contextLabel?: string;
  initialMessage?: string;
}

export interface SendChatMessagePayload {
  text?: string;
  imageMediaId?: string;
  imageSource?: 'camera' | 'gallery';
}

interface WsIncomingEvent {
  type?: string;
  userId?: string;
  userName?: string;
  conversationId?: string;
  message?: ChatMessage;
  conversation?: ChatConversation;
  onlineUserIds?: string[];
  readAt?: string;
}

export function useDirectChat(
  currentUser: AuthUser | null,
  onNotify?: (title: string, message: string, isError?: boolean) => void
) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [typingByConv, setTypingByConv] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const activeConvIdRef = useRef<string | null>(null);
  const currentUserRef = useRef<AuthUser | null>(currentUser);

  activeConvIdRef.current = activeConversationId;
  currentUserRef.current = currentUser;

  const mergeConversation = useCallback(
    (incoming: ChatConversation, options?: { replaceMessages?: boolean }) => {
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === incoming.id);
        const incomingMessages = [...(incoming.messages || [])].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        if (idx < 0) {
          return [{ ...incoming, messages: incomingMessages }, ...prev].sort((a, b) =>
            (b.updatedAt || '').localeCompare(a.updatedAt || '')
          );
        }
        const existing = prev[idx];
        let nextMessages: ChatMessage[];
        if (options?.replaceMessages) {
          nextMessages = incomingMessages;
        } else {
          const msgMap = new Map<string, ChatMessage>();
          for (const m of existing.messages || []) msgMap.set(m.id, m);
          for (const m of incomingMessages) msgMap.set(m.id, m);
          nextMessages = Array.from(msgMap.values()).sort((a, b) =>
            a.createdAt.localeCompare(b.createdAt)
          );
        }
        const nextConv: ChatConversation = {
          ...existing,
          ...incoming,
          messages: nextMessages,
        };
        const copy = [...prev];
        copy[idx] = nextConv;
        return copy.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      });
    },
    []
  );

  const refreshConversations = useCallback(async () => {
    if (!currentUserRef.current) {
      setConversations([]);
      setOnlineUserIds([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/chat/conversations', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        conversations?: ChatConversation[];
        onlineUserIds?: string[];
      };
      if (Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
      if (Array.isArray(data.onlineUserIds)) {
        setOnlineUserIds(data.onlineUserIds);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  const markRead = useCallback(async (conversationId: string) => {
    if (!currentUserRef.current || !conversationId) return;
    const now = new Date().toISOString();
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              unreadCount: 0,
              lastReadAt: { ...(c.lastReadAt || {}), [currentUserRef.current!.id]: now },
            }
          : c
      )
    );
    try {
      await fetch(`/api/chat/conversations/${encodeURIComponent(conversationId)}/read`, {
        method: 'PATCH',
        credentials: 'same-origin',
      });
    } catch {
      // ignore
    }
  }, []);

  const startConversation = useCallback(
    async (payload: StartChatPayload): Promise<ChatConversation | null> => {
      if (!currentUserRef.current) {
        onNotify?.('Perlu Masuk', 'Silakan masuk terlebih dahulu untuk mengirim pesan langsung.', true);
        return null;
      }
      try {
        const res = await fetch('/api/chat/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: ChatConversation;
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          onNotify?.('Tidak Dapat Membuka Obrolan', data.error || 'Gagal memulai obrolan.', true);
          return null;
        }
        mergeConversation(data.conversation, { replaceMessages: true });
        setActiveConversationId(data.conversation.id);
        return data.conversation;
      } catch {
        onNotify?.('Gagal Terhubung', 'Terjadi kesalahan jaringan saat memulai obrolan.', true);
        return null;
      }
    },
    [mergeConversation, onNotify]
  );

  const sendMessage = useCallback(
    async (
      conversationId: string,
      payload: string | SendChatMessagePayload
    ): Promise<boolean> => {
      if (!currentUserRef.current) return false;
      const normalized: SendChatMessagePayload =
        typeof payload === 'string' ? { text: payload } : payload;
      const cleanText = (normalized.text || '').trim();
      const imageMediaId = (normalized.imageMediaId || '').trim() || undefined;
      const imageSource = normalized.imageSource;
      if (!cleanText && !imageMediaId) return false;

      setSending(true);
      try {
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              text: cleanText,
              ...(imageMediaId ? { imageMediaId, imageSource } : {}),
            }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: ChatConversation;
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          onNotify?.('Pesan Gagal Terkirim', data.error || 'Tidak dapat mengirim pesan.', true);
          return false;
        }
        mergeConversation(data.conversation, { replaceMessages: true });
        return true;
      } catch {
        onNotify?.('Gagal Terhubung', 'Terjadi kesalahan jaringan saat mengirim pesan.', true);
        return false;
      } finally {
        setSending(false);
      }
    },
    [mergeConversation, onNotify]
  );

  const updateConversationRetention = useCallback(
    async (
      conversationId: string,
      autoDeleteHours: ChatAutoDeleteHours
    ): Promise<boolean> => {
      if (!currentUserRef.current || !conversationId) return false;
      try {
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(conversationId)}/retention`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ autoDeleteHours }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: ChatConversation;
          prunedMessagesCount?: number;
          deletedMediaCount?: number;
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          onNotify?.(
            'Gagal Mengubah Jadwal Hapus',
            data.error || 'Tidak dapat memperbarui jadwal hapus otomatis.',
            true
          );
          return false;
        }
        mergeConversation(data.conversation, { replaceMessages: true });
        const label = getChatAutoDeleteLabel(autoDeleteHours);
        const prunedMsg = data.prunedMessagesCount || 0;
        const prunedMedia = data.deletedMediaCount || 0;
        const cleanupDetail =
          prunedMsg > 0 || prunedMedia > 0
            ? ` (${prunedMsg} pesan & ${prunedMedia} foto kedaluwarsa langsung dibersihkan dari database.)`
            : '';
        onNotify?.(
          'Jadwal Hapus Otomatis Diperbarui',
          autoDeleteHours === 0
            ? 'Hapus otomatis dinonaktifkan untuk percakapan ini.'
            : `Pesan & foto di percakapan ini akan terhapus otomatis dari database setelah ${label}.${cleanupDetail}`
        );
        return true;
      } catch {
        onNotify?.(
          'Gagal Terhubung',
          'Terjadi kesalahan jaringan saat memperbarui jadwal hapus otomatis.',
          true
        );
        return false;
      }
    },
    [mergeConversation, onNotify]
  );

  const sendTyping = useCallback((conversationId: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'chat:typing', conversationId }));
      } catch {
        // ignore
      }
    }
  }, []);

  // Load initial conversations & establish real-time WebSocket when authenticated
  useEffect(() => {
    if (!currentUser) {
      setConversations([]);
      setActiveConversationId(null);
      setOnlineUserIds([]);
      setWsConnected(false);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      return;
    }

    refreshConversations();

    let cancelled = false;
    const connectWs = () => {
      if (cancelled || typeof window === 'undefined') return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/chat`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        reconnectAttemptRef.current = 0;
        setWsConnected(true);
        // Re-sync state upon reconnect
        refreshConversations();
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const data = JSON.parse(String(event.data)) as WsIncomingEvent;
          if (data.type === 'chat:connected' || data.type === 'chat:presence') {
            if (Array.isArray(data.onlineUserIds)) {
              setOnlineUserIds(data.onlineUserIds);
            }
          } else if (data.type === 'chat:conversation' && data.conversation) {
            mergeConversation(data.conversation, { replaceMessages: true });
          } else if (data.type === 'chat:message' && data.conversation) {
            mergeConversation(data.conversation, { replaceMessages: true });
            const msg = data.message;
            if (
              msg &&
              currentUserRef.current &&
              msg.senderUserId !== currentUserRef.current.id
            ) {
              if (activeConvIdRef.current === data.conversation.id) {
                markRead(data.conversation.id);
              } else {
                const previewText = msg.text
                  ? msg.text.length > 72
                    ? `${msg.text.slice(0, 72)}...`
                    : msg.text
                  : msg.imageUrl
                    ? 'Mengirim foto dengan watermark'
                    : 'Pesan baru';
                onNotify?.(`Pesan baru dari ${msg.senderName}`, previewText);
              }
            }
          } else if (data.type === 'chat:read' && data.conversationId && data.userId && data.readAt) {
            setConversations((prev) =>
              prev.map((c) => {
                if (c.id !== data.conversationId) return c;
                const nextRead = { ...(c.lastReadAt || {}), [data.userId!]: data.readAt! };
                const isSelf = data.userId === currentUserRef.current?.id;
                return {
                  ...c,
                  lastReadAt: nextRead,
                  unreadCount: isSelf ? 0 : c.unreadCount,
                };
              })
            );
          } else if (data.type === 'chat:typing' && data.conversationId && data.userName) {
            const cid = data.conversationId;
            setTypingByConv((prev) => ({ ...prev, [cid]: data.userName! }));
            const existingTimer = typingTimersRef.current.get(cid);
            if (existingTimer) window.clearTimeout(existingTimer);
            const timer = window.setTimeout(() => {
              setTypingByConv((prev) => {
                const next = { ...prev };
                delete next[cid];
                return next;
              });
              typingTimersRef.current.delete(cid);
            }, 2600);
            typingTimersRef.current.set(cid, timer);
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsConnected(false);
        wsRef.current = null;
        // Exponential backoff capped at 30s
        const attempt = Math.min(reconnectAttemptRef.current + 1, 5);
        reconnectAttemptRef.current = attempt;
        const delayMs = Math.min(30000, 1500 * Math.pow(2, attempt - 1));
        reconnectTimerRef.current = window.setTimeout(() => {
          connectWs();
        }, delayMs);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    };

    connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      for (const t of typingTimersRef.current.values()) {
        window.clearTimeout(t);
      }
      typingTimersRef.current.clear();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [currentUser?.id, markRead, mergeConversation, onNotify, refreshConversations]);

  const unreadTotal = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  return {
    conversations,
    activeConversationId,
    setActiveConversationId,
    onlineUserIds,
    typingByConv,
    unreadTotal,
    loading,
    sending,
    wsConnected,
    refreshConversations,
    startConversation,
    sendMessage,
    updateConversationRetention,
    markRead,
    sendTyping,
  };
}
