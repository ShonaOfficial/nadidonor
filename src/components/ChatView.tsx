import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthUser,
  ChatConversation,
  ChatSettings,
  Donor,
  SiteSettings,
} from '../types/nadidonor';
import type { StartChatPayload } from '../hooks/useDirectChat';
import {
  buildDonorWaLink,
  ensureMessageEndsWithUrl,
  resolveChatFooterUrl,
  sanitizeHttpUrl,
} from '../utils/whatsappChat';

interface ChatViewProps {
  currentUser: AuthUser | null;
  donors: Donor[];
  conversations: ChatConversation[];
  activeConversationId: string | null;
  onlineUserIds: string[];
  typingByConv: Record<string, string>;
  loading: boolean;
  sending: boolean;
  chatSettings: ChatSettings;
  siteSettings: SiteSettings;
  onSelectConversation: (convId: string) => void;
  onStartConversation: (payload: StartChatPayload) => Promise<ChatConversation | null>;
  onSendMessage: (conversationId: string, text: string) => Promise<boolean>;
  onMarkRead: (conversationId: string) => void;
  onSendTyping: (conversationId: string) => void;
  onRefresh: () => void;
  onOpenAuthModal: () => void;
}

/**
 * Safely render text with clickable http/https links using pure React nodes (no raw HTML injection).
 */
function renderSafeMessageText(text: string): React.ReactNode {
  const urlPattern = /(https?:\/\/[^\s]+)/gi;
  const parts = text.split(urlPattern);
  return parts.map((part, idx) => {
    if (/^https?:\/\/[^\s]+$/i.test(part)) {
      const cleaned = sanitizeHttpUrl(part.replace(/[.,!?;:)]+$/, ''));
      if (cleaned) {
        return (
          <a
            key={idx}
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            className="underline break-all font-semibold hover:opacity-80"
          >
            {part}
          </a>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatChatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatChatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return formatChatTime(iso);
    }
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  donors,
  conversations,
  activeConversationId,
  onlineUserIds,
  typingByConv,
  loading,
  sending,
  chatSettings,
  siteSettings,
  onSelectConversation,
  onStartConversation,
  onSendMessage,
  onMarkRead,
  onSendTyping,
  onRefresh,
  onOpenAuthModal,
}) => {
  const [draft, setDraft] = useState('');
  const [includeFooterUrl, setIncludeFooterUrl] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentRef = useRef<number>(0);

  const footerUrl = useMemo(
    () => resolveChatFooterUrl(chatSettings, siteSettings),
    [chatSettings, siteSettings]
  );

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || conversations[0] || null,
    [conversations, activeConversationId]
  );

  useEffect(() => {
    if (activeConv && currentUser) {
      if (activeConv.id !== activeConversationId) {
        onSelectConversation(activeConv.id);
      }
      if ((activeConv.unreadCount || 0) > 0) {
        onMarkRead(activeConv.id);
      }
    }
  }, [activeConv?.id, activeConv?.unreadCount, activeConversationId, currentUser, onMarkRead, onSelectConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.id, activeConv?.messages.length]);

  useEffect(() => {
    if (activeConversationId) {
      setMobileShowThread(true);
    }
  }, [activeConversationId]);

  const registeredDonors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return donors.filter((d) => {
      if (!d.ownerUserId) return false;
      if (currentUser && d.ownerUserId === currentUser.id) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.bloodType.toLowerCase().includes(q) ||
        d.city.toLowerCase().includes(q)
      );
    });
  }, [donors, currentUser, searchQuery]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const peerId = c.participantIds.find((pid) => pid !== currentUser?.id);
      const peer = peerId ? c.participants[peerId] : undefined;
      return (
        (peer?.name || '').toLowerCase().includes(q) ||
        (peer?.bloodType || '').toLowerCase().includes(q) ||
        (c.contextLabel || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, currentUser?.id, searchQuery]);

  const activePeer = useMemo(() => {
    if (!activeConv || !currentUser) return null;
    const peerId = activeConv.participantIds.find((pid) => pid !== currentUser.id);
    return peerId ? activeConv.participants[peerId] || { id: peerId, name: 'Pengguna NadiDonor' } : null;
  }, [activeConv, currentUser]);

  const activePeerDonor = useMemo(() => {
    if (!activePeer) return null;
    return (
      donors.find(
        (d) =>
          (activePeer.donorId && d.id === activePeer.donorId) ||
          d.ownerUserId === activePeer.id
      ) || null
    );
  }, [activePeer, donors]);

  const activePeerWaUrl = useMemo(() => {
    if (!activePeerDonor) return null;
    return buildDonorWaLink(activePeerDonor, chatSettings, siteSettings);
  }, [activePeerDonor, chatSettings, siteSettings]);

  const isPeerOnline = Boolean(activePeer && onlineUserIds.includes(activePeer.id));

  const handleSubmitMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    const finalMessage = includeFooterUrl
      ? ensureMessageEndsWithUrl(draft.trim(), footerUrl)
      : draft.trim();
    const ok = await onSendMessage(activeConv.id, finalMessage);
    if (ok) {
      setDraft('');
    }
  };

  const handleInputChange = (val: string) => {
    setDraft(val);
    if (activeConv && Date.now() - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = Date.now();
      onSendTyping(activeConv.id);
    }
  };

  if (!currentUser) {
    return (
      <section className="space-y-4">
        <div className="surface-card rounded-3xl p-6 sm:p-8 text-center max-w-2xl mx-auto">
          <div
            className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-4"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
              />
            </svg>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold">Obrolan Langsung NadiDonor</h2>
          <p className="text-xs sm:text-sm mt-2 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Hubungi pendonor sukarela atau pencari donor yang sudah memiliki akun terdaftar secara langsung di dalam aplikasi.
            Untuk nomor pendonor yang didaftarkan tanpa akun, tersedia tombol langsung ke WhatsApp di Direktori Pendonor.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold btn-cta"
            >
              Masuk / Daftar untuk Mulai Obrolan
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (chatSettings.inAppChatEnabled === false) {
    return (
      <section className="surface-card rounded-3xl p-6 sm:p-8 text-center max-w-2xl mx-auto">
        <h2 className="text-lg font-extrabold">Obrolan Langsung Sedang Dinonaktifkan</h2>
        <p className="text-xs sm:text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
          Administrator sementara menonaktifkan obrolan dalam aplikasi. Anda tetap dapat menghubungi pendonor maupun pencari donor melalui WhatsApp.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
            <span>Obrolan Langsung</span>
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Pesan langsung antar akun terdaftar (pencari donor & pendonor sukarela). Nomor tanpa akun tetap dapat dihubungi via WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile self-start sm:self-auto"
        >
          {loading ? 'Menyegarkan...' : 'Segarkan Obrolan'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
        {/* SIDEBAR: CONVERSATIONS + REGISTERED DONORS */}
        <aside
          className={`lg:col-span-4 surface-card rounded-3xl p-4 flex flex-col gap-3 ${
            mobileShowThread && activeConv ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, gol. darah, kota..."
              className="w-full px-3.5 py-2.5 rounded-xl text-xs field-control"
            />
          </div>

          <div className="space-y-1.5 flex-1 overflow-y-auto max-h-[340px] pr-0.5">
            <p
              className="text-[11px] font-extrabold uppercase tracking-wider px-1"
              style={{ color: 'var(--text-muted)' }}
            >
              Percakapan Anda ({filteredConversations.length})
            </p>
            {filteredConversations.length === 0 ? (
              <div className="surface-inset rounded-2xl p-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Belum ada percakapan. Pilih pendonor terdaftar di bawah atau klik tombol Chat Langsung di Direktori.
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const peerId = conv.participantIds.find((pid) => pid !== currentUser.id);
                const peer = peerId ? conv.participants[peerId] : undefined;
                const lastMsg = conv.messages[conv.messages.length - 1];
                const isSelected = activeConv?.id === conv.id;
                const peerOnline = Boolean(peerId && onlineUserIds.includes(peerId));

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      setMobileShowThread(true);
                      if ((conv.unreadCount || 0) > 0) onMarkRead(conv.id);
                    }}
                    className={`w-full text-left p-3 rounded-2xl transition flex items-start gap-3 ${
                      isSelected ? 'btn-cta' : 'surface-inset hover:opacity-95'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-xs overflow-hidden"
                        style={{
                          background: isSelected ? 'rgba(255,255,255,0.22)' : 'var(--accent-soft)',
                          color: isSelected ? '#ffffff' : 'var(--accent)',
                        }}
                      >
                        {peer?.avatarUrl ? (
                          <img
                            src={peer.avatarUrl}
                            alt={peer.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          (peer?.name || 'ND').slice(0, 2).toUpperCase()
                        )}
                      </div>
                      {peerOnline && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white bg-emerald-500"
                          title="Online"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold truncate">{peer?.name || 'Pengguna'}</p>
                        <span className="text-[10px] opacity-75 shrink-0">
                          {formatChatDateShort(lastMsg?.createdAt || conv.updatedAt)}
                        </span>
                      </div>
                      {peer?.bloodType && (
                        <p className="text-[10px] font-bold opacity-85 truncate">
                          Gol. {peer.bloodType}
                          {peer.city ? ` · ${peer.city}` : ''}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[11px] opacity-80 truncate">
                          {typingByConv[conv.id]
                            ? 'Sedang mengetik...'
                            : lastMsg?.text || conv.contextLabel || 'Mulai percakapan...'}
                        </p>
                        {(conv.unreadCount || 0) > 0 && !isSelected && (
                          <span
                            className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold text-white shrink-0"
                            style={{ background: 'var(--accent)' }}
                          >
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* QUICK START WITH REGISTERED DONORS */}
          <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-control)' }}>
            <p
              className="text-[11px] font-extrabold uppercase tracking-wider px-1"
              style={{ color: 'var(--text-muted)' }}
            >
              Pendonor Terdaftar ({registeredDonors.length})
            </p>
            <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-0.5">
              {registeredDonors.length === 0 ? (
                <p className="text-[11px] px-1" style={{ color: 'var(--text-muted)' }}>
                  Belum ada pendonor lain dengan akun terdaftar yang cocok.
                </p>
              ) : (
                registeredDonors.slice(0, 12).map((d) => (
                  <div
                    key={d.id}
                    className="surface-inset rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{d.name}</p>
                      <p className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        Gol. {d.bloodType} · {d.city}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const conv = await onStartConversation({
                          donorId: d.id,
                          targetUserId: d.ownerUserId,
                          contextLabel: `Pendonor ${d.bloodType} · ${d.city}`,
                        });
                        if (conv) setMobileShowThread(true);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold btn-tactile shrink-0 min-h-0"
                    >
                      Chat
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

        {/* ACTIVE CONVERSATION THREAD */}
        <div
          className={`lg:col-span-8 surface-card rounded-3xl p-4 sm:p-5 flex flex-col min-h-[500px] ${
            !mobileShowThread && activeConv ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {!activeConv || !activePeer ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
              <h3 className="text-base font-extrabold">Pilih Percakapan</h3>
              <p className="text-xs mt-1 max-w-sm" style={{ color: 'var(--text-secondary)' }}>
                Pilih percakapan di daftar sebelah kiri atau klik <strong>Chat Langsung</strong> pada profil pendonor atau permintaan darah yang memiliki akun terdaftar.
              </p>
            </div>
          ) : (
            <>
              {/* THREAD HEADER */}
              <div
                className="pb-3 border-b flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-control)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden p-2 rounded-xl btn-tactile min-h-0"
                    aria-label="Kembali ke daftar obrolan"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <div className="relative shrink-0">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-xs overflow-hidden"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {activePeer.avatarUrl ? (
                        <img
                          src={activePeer.avatarUrl}
                          alt={activePeer.name}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        activePeer.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    {isPeerOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white bg-emerald-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-extrabold truncate">{activePeer.name}</h3>
                      {activePeer.bloodType && (
                        <span
                          className="px-2 py-0.5 rounded-md text-[10px] font-extrabold text-white"
                          style={{ background: 'var(--accent)' }}
                        >
                          {activePeer.bloodType}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                      {typingByConv[activeConv.id]
                        ? 'Sedang mengetik...'
                        : isPeerOnline
                          ? 'Online sekarang'
                          : activeConv.contextLabel || activePeer.city || 'Akun Terdaftar NadiDonor'}
                    </p>
                  </div>
                </div>

                {activePeerWaUrl && (
                  <a
                    href={activePeerWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl text-[11px] font-extrabold btn-tactile flex items-center gap-1.5"
                    style={{ color: '#059669' }}
                  >
                    <span>Lanjut via WA</span>
                  </a>
                )}
              </div>

              {/* MESSAGE LIST */}
              <div className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[380px] pr-1">
                {activeConv.messages.length === 0 ? (
                  <div className="surface-inset rounded-2xl p-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    Belum ada pesan. Sapa {activePeer.name} dengan sopan untuk berkoordinasi donor darah sukarela.
                  </div>
                ) : (
                  activeConv.messages.map((msg) => {
                    const isMine = msg.senderUserId === currentUser.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isMine ? 'btn-cta' : 'surface-inset'
                          }`}
                        >
                          {renderSafeMessageText(msg.text)}
                        </div>
                        <span
                          className="text-[10px] mt-1 px-1"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {isMine ? 'Anda' : msg.senderName} · {formatChatTime(msg.createdAt)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* COMPOSER */}
              <form
                onSubmit={handleSubmitMessage}
                className="pt-3 border-t space-y-2"
                style={{ borderColor: 'var(--border-control)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeFooterUrl}
                      onChange={(e) => setIncludeFooterUrl(e.target.checked)}
                      className="rounded"
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Sertakan URL di akhir pesan:{' '}
                      <strong className="font-mono">{footerUrl}</strong>
                    </span>
                  </label>
                  <span style={{ color: 'var(--text-muted)' }}>{draft.length}/1000</span>
                </div>

                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    maxLength={900}
                    value={draft}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmitMessage(e);
                      }
                    }}
                    placeholder={`Tulis pesan untuk ${activePeer.name}... (Enter untuk kirim)`}
                    className="flex-1 px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm field-control resize-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="px-4 py-3 rounded-2xl text-xs font-extrabold btn-cta disabled:opacity-50 shrink-0"
                  >
                    {sending ? 'Mengirim...' : 'Kirim'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
