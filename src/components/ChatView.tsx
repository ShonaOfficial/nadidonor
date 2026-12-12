import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthUser,
  ChatAutoDeleteHours,
  ChatConversation,
  ChatSettings,
  Donor,
  SiteSettings,
} from '../types/nadidonor';
import type { SendChatMessagePayload, StartChatPayload } from '../hooks/useDirectChat';
import {
  buildDonorWaLink,
  ensureMessageEndsWithUrl,
  resolveChatFooterUrl,
  sanitizeHttpUrl,
} from '../utils/whatsappChat';
import {
  CHAT_AUTO_DELETE_OPTIONS,
  formatRemainingRetention,
  getChatAutoDeleteLabel,
  getChatAutoDeleteShortLabel,
  parseChatAutoDeleteHours,
} from '../utils/chatRetention';
import {
  renderWatermarkedDataUrl,
  uploadChatPhotoDataUrl,
  watermarkImageFile,
} from '../utils/chatWatermark';

interface ChatViewProps {
  currentUser: AuthUser | null;
  isAuthLoading?: boolean;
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
  onSendMessage: (
    conversationId: string,
    payload: string | SendChatMessagePayload
  ) => Promise<boolean>;
  onUpdateRetention: (
    conversationId: string,
    autoDeleteHours: ChatAutoDeleteHours
  ) => Promise<boolean>;
  onMarkRead: (conversationId: string) => void;
  onSendTyping: (conversationId: string) => void;
  onRefresh: () => void;
  onClose?: () => void;
  onOpenAuthModal: () => void;
  onShowToast?: (title: string, message: string, isError?: boolean) => void;
}

interface PendingPhotoAttachment {
  dataUrl: string;
  filename: string;
  source: 'camera' | 'gallery';
}

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function isSafeChatMediaUrl(url?: string): url is string {
  return typeof url === 'string' && /^\/api\/media\/[A-Za-z0-9_-]{8,80}$/.test(url);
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
  isAuthLoading = false,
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
  onUpdateRetention,
  onMarkRead,
  onSendTyping,
  onRefresh,
  onClose,
  onOpenAuthModal,
  onShowToast,
}) => {
  const [draft, setDraft] = useState('');
  const [includeFooterUrl, setIncludeFooterUrl] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const [pendingPhoto, setPendingPhoto] = useState<PendingPhotoAttachment | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [updatingRetention, setUpdatingRetention] = useState(false);
  const [failedImageIds, setFailedImageIds] = useState<Record<string, boolean>>({});
  const [downloadingPhotoSrc, setDownloadingPhotoSrc] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption?: string;
    filename?: string;
  } | null>(null);

  const handleDownloadChatPhoto = useCallback(
    async (src: string, suggestedName?: string) => {
      if (!src || downloadingPhotoSrc) return;
      setDownloadingPhotoSrc(src);
      try {
        let blob: Blob;
        if (src.startsWith('data:image/')) {
          const resp = await fetch(src);
          blob = await resp.blob();
        } else {
          const resp = await fetch(src, { credentials: 'include' });
          if (!resp.ok) {
            throw new Error('Foto tidak dapat diunduh atau sudah terhapus.');
          }
          blob = await resp.blob();
        }

        const ext =
          blob.type === 'image/png'
            ? 'png'
            : blob.type === 'image/webp'
              ? 'webp'
              : 'jpg';
        const safeBase = (suggestedName || `NadiDonor-Chat-${Date.now()}`)
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64);
        const finalFilename = safeBase.toLowerCase().endsWith(`.${ext}`)
          ? safeBase
          : `${safeBase || 'NadiDonor-Chat'}.${ext}`;

        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = finalFilename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        onShowToast?.('Foto Diunduh', `Foto obrolan berhasil disimpan (${finalFilename}).`);
      } catch (err) {
        onShowToast?.(
          'Gagal Mengunduh Foto',
          err instanceof Error ? err.message : 'Coba lagi beberapa saat.',
          true
        );
      } finally {
        setDownloadingPhotoSrc(null);
      }
    },
    [downloadingPhotoSrc, onShowToast]
  );

  // Live in-app camera capture modal state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const footerUrl = useMemo(
    () => resolveChatFooterUrl(chatSettings, siteSettings),
    [chatSettings, siteSettings]
  );

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || conversations[0] || null,
    [conversations, activeConversationId]
  );

  const activeRetentionHours: ChatAutoDeleteHours = useMemo(() => {
    if (activeConv && activeConv.autoDeleteHours !== undefined) {
      return parseChatAutoDeleteHours(activeConv.autoDeleteHours) ?? 168;
    }
    return parseChatAutoDeleteHours(chatSettings.defaultAutoDeleteHours) ?? 168;
  }, [activeConv, chatSettings.defaultAutoDeleteHours]);

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const closeCameraModal = useCallback(() => {
    stopCameraStream();
    setCameraModalOpen(false);
    setCameraError(null);
  }, [stopCameraStream]);

  useEffect(() => {
    if (!cameraModalOpen) return;
    let cancelled = false;

    const startCamera = async () => {
      stopCameraStream();
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Browser tidak mendukung kamera langsung. Gunakan tombol Ambil dari Perangkat.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: cameraFacing },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'Akses kamera ditolak atau kamera tidak tersedia. Anda dapat memilih foto dari perangkat.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [cameraModalOpen, cameraFacing, stopCameraStream]);

  useEffect(() => {
    if (activeConv && currentUser) {
      if (activeConv.id !== activeConversationId) {
        onSelectConversation(activeConv.id);
      }
      if ((activeConv.unreadCount || 0) > 0) {
        onMarkRead(activeConv.id);
      }
    }
  }, [
    activeConv?.id,
    activeConv?.unreadCount,
    activeConversationId,
    currentUser,
    onMarkRead,
    onSelectConversation,
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.id, activeConv?.messages.length]);

  useEffect(() => {
    if (activeConversationId) {
      setMobileShowThread(true);
    }
  }, [activeConversationId]);

  // Clear pending photo when switching conversations
  useEffect(() => {
    setPendingPhoto(null);
  }, [activeConv?.id]);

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
    return peerId
      ? activeConv.participants[peerId] || { id: peerId, name: 'Pengguna NadiDonor' }
      : null;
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

  const processPhotoFile = async (file: File, source: 'camera' | 'gallery') => {
    if (!currentUser) return;
    setProcessingPhoto(true);
    try {
      const watermarkedDataUrl = await watermarkImageFile(file, {
        userName: currentUser.name,
        siteUrl: footerUrl,
        timestamp: new Date(),
      });
      const safeBase = (file.name || `chat-${source}`).replace(/\.[^.]+$/, '').slice(0, 40);
      setPendingPhoto({
        dataUrl: watermarkedDataUrl,
        filename: `${safeBase || `chat-${source}`}-wm.jpg`,
        source,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses foto.';
      onShowToast?.('Foto Tidak Dapat Diproses', msg, true);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleFileInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    source: 'camera' | 'gallery'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void processPhotoFile(file, source);
  };

  const handleOpenCamera = () => {
    if (isMobileBrowser()) {
      cameraInputRef.current?.click();
      return;
    }
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function'
    ) {
      setCameraModalOpen(true);
    } else {
      cameraInputRef.current?.click();
    }
  };

  const handleCaptureFromLiveCamera = () => {
    if (!videoRef.current || !currentUser || !cameraReady) return;
    setProcessingPhoto(true);
    try {
      const watermarkedDataUrl = renderWatermarkedDataUrl(videoRef.current, {
        userName: currentUser.name,
        siteUrl: footerUrl,
        timestamp: new Date(),
      });
      setPendingPhoto({
        dataUrl: watermarkedDataUrl,
        filename: `kamera-${Date.now()}-wm.jpg`,
        source: 'camera',
      });
      closeCameraModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengambil gambar dari kamera.';
      onShowToast?.('Gagal Mengambil Foto', msg, true);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleRetentionChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!activeConv || updatingRetention) return;
    const parsed = parseChatAutoDeleteHours(e.target.value);
    if (parsed === null || parsed === activeRetentionHours) return;
    setUpdatingRetention(true);
    try {
      await onUpdateRetention(activeConv.id, parsed);
    } finally {
      setUpdatingRetention(false);
    }
  };

  const handleSubmitMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || sending || uploadingPhoto || processingPhoto) return;
    const trimmedDraft = draft.trim();
    if (!trimmedDraft && !pendingPhoto) return;

    let imageMediaId: string | undefined;
    let imageSource: 'camera' | 'gallery' | undefined;

    if (pendingPhoto) {
      setUploadingPhoto(true);
      try {
        const uploaded = await uploadChatPhotoDataUrl(
          pendingPhoto.dataUrl,
          pendingPhoto.filename
        );
        imageMediaId = uploaded.id;
        imageSource = pendingPhoto.source;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengunggah foto ke server.';
        onShowToast?.('Unggah Foto Gagal', msg, true);
        setUploadingPhoto(false);
        return;
      } finally {
        setUploadingPhoto(false);
      }
    }

    const finalMessage = trimmedDraft
      ? includeFooterUrl
        ? ensureMessageEndsWithUrl(trimmedDraft, footerUrl)
        : trimmedDraft
      : '';

    const ok = await onSendMessage(activeConv.id, {
      text: finalMessage,
      imageMediaId,
      imageSource,
    });
    if (ok) {
      setDraft('');
      setPendingPhoto(null);
    }
  };

  const handleInputChange = (val: string) => {
    setDraft(val);
    if (activeConv && Date.now() - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = Date.now();
      onSendTyping(activeConv.id);
    }
  };

  if (isAuthLoading) {
    return (
      <section
        className="space-y-4"
        role="status"
        aria-busy="true"
        aria-label="Memuat obrolan langsung"
      >
        <div className="surface-card rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
          <aside
            className="lg:col-span-4 border-b lg:border-b-0 lg:border-r p-4 space-y-3.5"
            style={{ borderColor: 'var(--border-control)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="h-5 w-32 rounded-lg auth-skeleton" />
              <div className="h-8 w-8 rounded-xl auth-skeleton" />
            </div>
            <div className="h-10 w-full rounded-xl auth-skeleton" />
            <div className="space-y-2.5 pt-1">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="surface-inset rounded-2xl p-3 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl auth-skeleton shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-28 rounded-md auth-skeleton" />
                    <div className="h-3 w-40 rounded-md auth-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          </aside>
          <div className="lg:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div
              className="flex items-center justify-between pb-3.5 border-b"
              style={{ borderColor: 'var(--border-control)' }}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl auth-skeleton" />
                <div className="space-y-2">
                  <div className="h-4 w-36 rounded-md auth-skeleton" />
                  <div className="h-3 w-24 rounded-md auth-skeleton" />
                </div>
              </div>
              <div className="h-8 w-24 rounded-xl auth-skeleton" />
            </div>
            <div className="flex-1 space-y-3 py-2">
              <div className="h-14 w-3/5 rounded-2xl auth-skeleton" />
              <div className="h-12 w-2/5 rounded-2xl auth-skeleton ml-auto" />
              <div className="h-16 w-1/2 rounded-2xl auth-skeleton" />
            </div>
            <div className="flex items-center gap-2 pt-2">
              <div className="h-11 flex-1 rounded-2xl auth-skeleton" />
              <div className="h-11 w-24 rounded-2xl auth-skeleton" />
            </div>
          </div>
        </div>
      </section>
    );
  }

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
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold btn-tactile"
              >
                Tutup
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (chatSettings.inAppChatEnabled === false) {
    return (
      <section className="surface-card rounded-3xl p-6 sm:p-8 text-center max-w-2xl mx-auto space-y-4">
        <div>
          <h2 className="text-lg font-extrabold">Obrolan Langsung Sedang Dinonaktifkan</h2>
          <p className="text-xs sm:text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
            Administrator sementara menonaktifkan obrolan dalam aplikasi. Anda tetap dapat menghubungi pendonor maupun pencari donor melalui WhatsApp.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-extrabold btn-tactile"
          >
            Tutup Obrolan
          </button>
        )}
      </section>
    );
  }

  const isBusySending = sending || uploadingPhoto || processingPhoto;

  return (
    <section className="space-y-4">
      {/* HIDDEN MEDIA INPUTS (GALLERY + MOBILE NATIVE CAMERA) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'gallery')}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'camera')}
      />

      <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
            <span>Obrolan Langsung</span>
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Pesan &amp; foto ber-watermark otomatis antar akun terdaftar. Jadwal hapus otomatis menghapus pesan dan foto permanen dari database.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile whitespace-nowrap"
          >
            {loading ? 'Menyegarkan...' : 'Segarkan'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Obrolan"
              title="Tutup Obrolan"
              className="px-3 py-2 rounded-xl text-xs font-extrabold btn-tactile flex items-center gap-1.5 whitespace-nowrap"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M6 18L18 6M6 6l12 12" />
              </svg>
              <span>Tutup</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[560px]">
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
              <div
                className="surface-inset rounded-2xl p-4 text-center text-xs"
                style={{ color: 'var(--text-muted)' }}
              >
                Belum ada percakapan. Pilih pendonor terdaftar di bawah atau klik tombol Chat Langsung di Direktori.
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const peerId = conv.participantIds.find((pid) => pid !== currentUser.id);
                const peer = peerId ? conv.participants[peerId] : undefined;
                const lastMsg = conv.messages[conv.messages.length - 1];
                const isSelected = activeConv?.id === conv.id;
                const peerOnline = Boolean(peerId && onlineUserIds.includes(peerId));
                const convHours =
                  conv.autoDeleteHours !== undefined
                    ? conv.autoDeleteHours
                    : chatSettings.defaultAutoDeleteHours ?? 168;

                const previewLine = typingByConv[conv.id]
                  ? 'Sedang mengetik...'
                  : lastMsg
                    ? lastMsg.imageUrl
                      ? lastMsg.text
                        ? `Foto · ${lastMsg.text}`
                        : 'Foto terlampir'
                      : lastMsg.text
                    : conv.contextLabel || 'Mulai percakapan...';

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
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center ${
                          peerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                        title={peerOnline ? 'Pengguna sedang Online' : 'Pengguna sedang Offline'}
                        aria-label={peerOnline ? 'Online' : 'Offline'}
                      >
                        {peerOnline && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white/90 animate-pulse" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold truncate">{peer?.name || 'Pengguna'}</p>
                        <span className="text-[10px] opacity-75 shrink-0">
                          {formatChatDateShort(lastMsg?.createdAt || conv.updatedAt)}
                        </span>
                      </div>
                      <p className="text-[10px] font-semibold opacity-85 truncate flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 font-extrabold shrink-0 ${
                            isSelected
                              ? 'text-white'
                              : peerOnline
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'opacity-70'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              peerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {peerOnline ? 'Online' : 'Offline'}
                        </span>
                        <span className="opacity-60">·</span>
                        <span className="truncate">
                          {peer?.bloodType ? `Gol. ${peer.bloodType}` : 'Akun Terdaftar'}
                          {peer?.city ? ` · ${peer.city}` : ''}
                          {convHours > 0 ? ` · Hapus ${getChatAutoDeleteShortLabel(convHours)}` : ''}
                        </span>
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[11px] opacity-80 truncate">{previewLine}</p>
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
                registeredDonors.slice(0, 12).map((d) => {
                  const donorOnline = Boolean(d.ownerUserId && onlineUserIds.includes(d.ownerUserId));
                  return (
                    <div
                      key={d.id}
                      className="surface-inset rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            donorOnline ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-slate-400'
                          }`}
                          title={donorOnline ? 'Online' : 'Offline'}
                          aria-label={donorOnline ? 'Online' : 'Offline'}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-extrabold truncate">{d.name}</p>
                            <span
                              className={`text-[9px] font-extrabold shrink-0 ${
                                donorOnline ? 'text-emerald-600 dark:text-emerald-400' : 'opacity-65'
                              }`}
                            >
                              {donorOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                          <p className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                            Gol. {d.bloodType} · {d.city}
                          </p>
                        </div>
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
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* ACTIVE CONVERSATION THREAD */}
        <div
          className={`lg:col-span-8 surface-card rounded-3xl p-4 sm:p-5 flex flex-col min-h-[520px] ${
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
                className="pb-3 border-b flex flex-wrap items-center justify-between gap-2.5"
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
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center ${
                        isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                      title={isPeerOnline ? 'Online' : 'Offline'}
                      aria-label={isPeerOnline ? 'Online' : 'Offline'}
                    >
                      {isPeerOnline && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white/90 animate-pulse" />
                      )}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-extrabold truncate">{activePeer.name}</h3>
                      {activePeer.bloodType && (
                        <span
                          className="px-2 py-0.5 rounded-md text-[10px] font-extrabold text-white shrink-0"
                          style={{ background: 'var(--accent)' }}
                        >
                          {activePeer.bloodType}
                        </span>
                      )}
                    </div>
                    <p
                      className="text-[11px] truncate flex items-center gap-1.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span
                        className={`inline-flex items-center gap-1 font-extrabold shrink-0 ${
                          typingByConv[activeConv.id]
                            ? 'text-rose-500'
                            : isPeerOnline
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'opacity-75'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {typingByConv[activeConv.id]
                          ? 'Sedang mengetik...'
                          : isPeerOnline
                            ? 'Online'
                            : 'Offline'}
                      </span>
                      {(activeConv.contextLabel || activePeer.city) && (
                        <>
                          <span className="opacity-50">·</span>
                          <span className="truncate">
                            {activeConv.contextLabel || activePeer.city}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* RETENTION SELECTOR + WA LINK */}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                    <svg
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent)' }}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    <span className="hidden sm:inline" style={{ color: 'var(--text-secondary)' }}>
                      Hapus otomatis:
                    </span>
                    <select
                      aria-label="Jadwal hapus otomatis obrolan"
                      value={activeRetentionHours}
                      disabled={updatingRetention}
                      onChange={handleRetentionChange}
                      className="field-control rounded-xl px-2.5 py-1.5 text-[11px] font-bold"
                    >
                      {CHAT_AUTO_DELETE_OPTIONS.map((opt) => (
                        <option key={opt.hours} value={opt.hours}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {activePeerWaUrl && (
                    <a
                      href={activePeerWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile flex items-center gap-1.5 whitespace-nowrap"
                      style={{ color: '#059669' }}
                    >
                      <span>Lanjut via WA</span>
                    </a>
                  )}
                </div>
              </div>

              {/* ACTIVE AUTO-DELETE INFO BAR */}
              <div
                className="py-2 px-3 mt-2 rounded-xl surface-inset flex flex-wrap items-center justify-between gap-2 text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>
                  {activeRetentionHours > 0 ? (
                    <>
                      Pesan &amp; foto otomatis dihapus permanen dari database setelah{' '}
                      <strong>{getChatAutoDeleteLabel(activeRetentionHours)}</strong>.
                    </>
                  ) : (
                    <>Hapus otomatis sedang nonaktif untuk percakapan ini.</>
                  )}
                </span>
                {activeConv.autoDeleteUpdatedBy && (
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Diatur oleh {activeConv.autoDeleteUpdatedBy}
                  </span>
                )}
              </div>

              {/* MESSAGE LIST */}
              <div className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[380px] pr-1">
                {activeConv.messages.length === 0 ? (
                  <div
                    className="surface-inset rounded-2xl p-4 text-center text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Belum ada pesan aktif. Sapa {activePeer.name} atau kirim foto langsung (otomatis diberi watermark nama, jam, tanggal &amp; URL).
                  </div>
                ) : (
                  activeConv.messages.map((msg) => {
                    const isMine = msg.senderUserId === currentUser.id;
                    const hasValidImage = isSafeChatMediaUrl(msg.imageUrl);
                    const imageFailed = Boolean(failedImageIds[msg.id]);
                    const remainingLabel = msg.expiresAt
                      ? formatRemainingRetention(msg.expiresAt)
                      : '';

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words space-y-2 ${
                            isMine ? 'btn-cta' : 'surface-inset'
                          }`}
                        >
                          {hasValidImage && (
                            <div>
                              {imageFailed ? (
                                <div className="rounded-xl px-3 py-4 text-[11px] text-center bg-black/15">
                                  Foto tidak lagi tersedia atau sudah terhapus otomatis dari database.
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        src: msg.imageUrl!,
                                        caption: `${msg.senderName} · ${formatChatTime(msg.createdAt)}`,
                                        filename: `NadiDonor-Chat-${msg.senderName}-${msg.id.slice(-6)}`,
                                      })
                                    }
                                    className="block w-full text-left overflow-hidden rounded-xl border border-white/15 focus:outline-none"
                                  >
                                    <img
                                      src={msg.imageUrl}
                                      alt={`Foto obrolan dari ${msg.senderName}`}
                                      loading="lazy"
                                      onError={() =>
                                        setFailedImageIds((prev) => ({ ...prev, [msg.id]: true }))
                                      }
                                      className="max-h-64 w-full max-w-[280px] object-cover cursor-zoom-in block"
                                    />
                                  </button>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDownloadChatPhoto(
                                          msg.imageUrl!,
                                          `NadiDonor-Chat-${msg.senderName}-${msg.id.slice(-6)}`
                                        )
                                      }
                                      disabled={downloadingPhotoSrc === msg.imageUrl}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition ${
                                        isMine
                                          ? 'bg-white/20 hover:bg-white/30 text-white'
                                          : 'btn-tactile min-h-0'
                                      }`}
                                      title="Unduh foto ini ke perangkat"
                                    >
                                      <svg
                                        className="w-3.5 h-3.5 shrink-0"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          strokeWidth="2.2"
                                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                                        />
                                      </svg>
                                      <span>
                                        {downloadingPhotoSrc === msg.imageUrl
                                          ? 'Mengunduh...'
                                          : 'Unduh Foto'}
                                      </span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {msg.text && <div>{renderSafeMessageText(msg.text)}</div>}
                        </div>
                        <span
                          className="text-[10px] mt-1 px-1"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {isMine ? 'Anda' : msg.senderName} · {formatChatTime(msg.createdAt)}
                          {remainingLabel ? ` · ${remainingLabel}` : ''}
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
                className="pt-3 border-t space-y-2.5"
                style={{ borderColor: 'var(--border-control)' }}
              >
                {/* WATERMARKED PHOTO PREVIEW BEFORE SEND */}
                {pendingPhoto && (
                  <div className="surface-inset rounded-2xl p-2.5 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: pendingPhoto.dataUrl,
                          caption: 'Pratinjau foto ber-watermark sebelum dikirim',
                        })
                      }
                      className="shrink-0 rounded-xl overflow-hidden border"
                      style={{ borderColor: 'var(--border-control)' }}
                    >
                      <img
                        src={pendingPhoto.dataUrl}
                        alt="Pratinjau foto ber-watermark"
                        className="w-16 h-16 object-cover cursor-zoom-in block"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold truncate">
                        Foto siap dikirim ({pendingPhoto.source === 'camera' ? 'Kamera' : 'Galeri'})
                      </p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        Watermark otomatis terpasang: {currentUser.name} · Jam &amp; Tanggal · {footerUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingPhoto(null)}
                      disabled={isBusySending}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile shrink-0 min-h-0"
                    >
                      Hapus
                    </button>
                  </div>
                )}

                {/* MEDIA BUTTONS + FOOTER URL TOGGLE */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenCamera}
                      disabled={isBusySending}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile inline-flex items-center gap-1.5 min-h-0 disabled:opacity-50"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                        />
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
                        />
                      </svg>
                      <span>Kamera</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      disabled={isBusySending}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold btn-tactile inline-flex items-center gap-1.5 min-h-0 disabled:opacity-50"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                      <span>Galeri Foto</span>
                    </button>

                    {processingPhoto && (
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                        Memasang watermark...
                      </span>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeFooterUrl}
                      onChange={(e) => setIncludeFooterUrl(e.target.checked)}
                      className="rounded"
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>
                      URL akhir pesan: <strong className="font-mono">{footerUrl}</strong>
                    </span>
                  </label>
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
                        void handleSubmitMessage(e);
                      }
                    }}
                    placeholder={
                      pendingPhoto
                        ? 'Tambahkan keterangan foto (opsional)...'
                        : `Tulis pesan untuk ${activePeer.name}... (Enter untuk kirim)`
                    }
                    className="flex-1 px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm field-control resize-none"
                  />
                  <button
                    type="submit"
                    disabled={isBusySending || (!draft.trim() && !pendingPhoto)}
                    className="px-4 py-3 rounded-2xl text-xs font-extrabold btn-cta disabled:opacity-50 shrink-0"
                  >
                    {uploadingPhoto
                      ? 'Mengunggah...'
                      : sending
                        ? 'Mengirim...'
                        : 'Kirim'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      {/* LIVE CAMERA CAPTURE MODAL (DESKTOP / IN-APP CAMERA) */}
      {cameraModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Kamera Obrolan NadiDonor"
        >
          <div className="surface-card rounded-3xl p-4 sm:p-5 w-full max-w-lg space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold">Ambil Foto dari Kamera</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Watermark otomatis ({currentUser.name} · Jam &amp; Tanggal · {footerUrl}) langsung ditambahkan saat foto diambil.
                </p>
              </div>
              <button
                type="button"
                onClick={closeCameraModal}
                className="px-3 py-1.5 rounded-xl text-xs font-extrabold btn-tactile min-h-0"
              >
                Tutup
              </button>
            </div>

            {cameraError ? (
              <div className="surface-inset rounded-2xl p-5 text-center space-y-3">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {cameraError}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeCameraModal();
                    cameraInputRef.current?.click();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-extrabold btn-cta"
                >
                  Pilih / Ambil dari Perangkat
                </button>
              </div>
            ) : (
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {!cameraReady && (
                  <span className="absolute text-xs font-bold text-white/80">
                    Menghubungkan kamera...
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                disabled={Boolean(cameraError)}
                className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile disabled:opacity-50"
              >
                Ganti Kamera ({cameraFacing === 'environment' ? 'Belakang' : 'Depan'})
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    closeCameraModal();
                    cameraInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-extrabold btn-tactile"
                >
                  Kamera HP / File
                </button>
                <button
                  type="button"
                  onClick={handleCaptureFromLiveCamera}
                  disabled={!cameraReady || processingPhoto}
                  className="px-4 py-2 rounded-xl text-xs font-extrabold btn-cta disabled:opacity-50"
                >
                  {processingPhoto ? 'Memproses...' : 'Ambil Foto'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHOTO LIGHTBOX MODAL */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-3xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || 'Foto obrolan'}
              className="max-h-[80vh] w-auto max-w-full rounded-2xl shadow-2xl object-contain"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 w-full max-w-lg text-white text-xs">
              <span className="truncate opacity-85">{lightboxImage.caption}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadChatPhoto(
                      lightboxImage.src,
                      lightboxImage.filename || 'NadiDonor-Chat-Foto'
                    )
                  }
                  disabled={downloadingPhotoSrc === lightboxImage.src}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.2"
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                    />
                  </svg>
                  <span>
                    {downloadingPhotoSrc === lightboxImage.src ? 'Mengunduh...' : 'Unduh Foto'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 font-extrabold shrink-0"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
