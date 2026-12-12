export type ThemeMode = 'glass' | 'neon' | 'neumorph';
export type CardSkin = 'sync' | 'crimson' | 'obsidian' | 'platinum' | 'emerald' | 'sapphire' | 'gold';
export type TabId = 'bursa' | 'daftar' | 'request' | 'kartu' | 'utd' | 'acara' | 'obrolan' | 'donasi' | 'akun' | 'admin';

export type AuthProvider = 'google' | 'email';
export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';

export interface AuthUser {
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
  donorAvailable?: boolean;
  donorUnavailableReason?: string;
  hideOnLeaderboard?: boolean;
  googleLinked?: boolean;
  hasPassword?: boolean;
  turnstileVerified?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

export interface AuthConfig {
  googleConfigured: boolean;
  d1Configured: boolean;
  qrConfigured: boolean;
  turnstileSiteKey: string;
  turnstileEnforced: boolean;
  hasAdmin: boolean;
  inboundVerifyEmail?: string;
}

export interface MediaAssetSummary {
  id: string;
  ownerUserId: string;
  purpose: 'avatar' | 'request_doc' | 'chat_photo' | 'general';
  filename: string;
  mimeType: string;
  byteSize: number;
  url: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  detail: string;
}

export type BloodType = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
export type AboGroup = 'A' | 'B' | 'AB' | 'O';
export type RhFactor = '+' | '-';
export type BloodComponent = 'PRC' | 'WB' | 'TC' | 'FFP' | 'Cryo';
export type UrgencyLevel = 'cito' | 'mendesak' | 'terjadwal';

export interface DonationRecord {
  id: string;
  date: string;
  location: string;
  component: BloodComponent | 'Whole Blood';
  bags: number;
  note?: string;
}

export interface Donor {
  id: string;
  name: string;
  nik: string;
  dob: string;
  gender: 'Laki-laki' | 'Perempuan';
  weight: number;
  bloodType: BloodType;
  phone: string;
  city: string;
  lastDonorDate: string;
  donationCount: number;
  registeredAt: string;
  avatarUrl?: string;
  ownerUserId?: string;
  createdByUserId?: string;
  createdByUserName?: string;
  phoneOnlyRegistration?: boolean;
  donorAvailable?: boolean;
  donorUnavailableReason?: string;
  hideOnLeaderboard?: boolean;
  cardSkin?: CardSkin;
  donations?: DonationRecord[];
}

export interface DonorPledge {
  id: string;
  donorName: string;
  donorBlood: BloodType;
  donorPhone: string;
  createdAt: string;
}

export interface BloodRequest {
  id: string;
  patientName: string;
  patientAge: number;
  diagnosis: string;
  hospital: string;
  ward: string;
  city: string;
  mrn: string;
  doctor: string;
  bloodType: BloodType;
  component: BloodComponent;
  bagsNeeded: number;
  bagsFulfilled: number;
  urgency: UrgencyLevel;
  contactName: string;
  contactPhone: string;
  notes: string;
  attachmentUrl?: string;
  timeLabel: string;
  createdAt?: string;
  createdByUserId?: string;
  createdByUserName?: string;
  pledges?: DonorPledge[];
}

export interface BloodStockItem {
  type: BloodType;
  bags: number;
  target: number;
}

export interface UtdLocation {
  id: string;
  name: string;
  city: string;
  address: string;
  hours: string;
  distance: string;
  queue: string;
  status: 'ok' | 'warn';
  phone: string;
  services: string[];
}

export interface BookingTicket {
  code: string;
  utdId: string;
  utdName: string;
  donorId: string;
  donorName: string;
  donorBlood: BloodType;
  date: string;
  slot: string;
  type: string;
  status?: 'Terjadwal' | 'Dibatalkan';
}

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  isError?: boolean;
}

export type AdsensePlacementKey =
  | 'topBanner'
  | 'bursaFeed'
  | 'daftarPage'
  | 'kartuPage'
  | 'utdPage'
  | 'donasiPage'
  | 'footerBanner';

export type AdsensePlacementConfig = Record<AdsensePlacementKey, boolean>;
export type AdsenseSlotsConfig = Record<AdsensePlacementKey, string>;

export interface SiteSettings {
  siteTitle: string;
  siteDescription: string;
  siteKeywords: string;
  organizationName: string;
  canonicalUrl: string;
  robots: 'index, follow' | 'noindex, nofollow' | 'index, nofollow';
  faviconUrl: string;
  ogImageUrl: string;
  googleSiteVerification: string;
  bingSiteVerification: string;
  yandexVerification: string;
  googleAnalyticsId: string;
  adsensePublisherId: string;
  adsenseEnabled: boolean;
  adsenseDemoMode?: boolean;
  adsensePlacements?: Partial<AdsensePlacementConfig>;
  adsenseSlots?: Partial<AdsenseSlotsConfig>;
  adsTxtContent?: string;
  inboundVerifyEmail?: string;
  showStockMonitor?: boolean;
  updatedAt?: string;
}

export type DonationAccountType = 'bank' | 'ewallet' | 'qris' | 'other';

export interface DonationAccount {
  id: string;
  type: DonationAccountType;
  provider: string;
  accountNumber: string;
  accountName: string;
  note?: string;
}

export interface DonationSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  description: string;
  targetAmount: number;
  qrisImageUrl: string;
  contactWhatsapp: string;
  contactNote: string;
  accounts: DonationAccount[];
  commentsEnabled: boolean;
  commentsPerPage: number;
  allowAnonymousName: boolean;
  showAmountField: boolean;
  requireLoginToComment: boolean;
  updatedAt?: string;
}

export interface DonationComment {
  id: string;
  authorName: string;
  displayName: string;
  hideName: boolean;
  amount: number;
  message: string;
  userId?: string;
  createdAt: string;
}

export interface UserDonorPreference {
  donorAvailable: boolean;
  donorUnavailableReason?: string;
  hideOnLeaderboard?: boolean;
}

export type DonorEventStatus = 'open' | 'closed' | 'full' | 'completed' | 'cancelled';

export interface DonorEventRegistration {
  id: string;
  userId?: string;
  donorId?: string;
  name: string;
  phone: string;
  bloodType: BloodType;
  registeredAt: string;
  checkedInAt?: string;
  checkedInBy?: string;
  donationRecorded?: boolean;
  status: 'registered' | 'checked_in' | 'cancelled';
}

export interface DonorEvent {
  id: string;
  title: string;
  organizer: string;
  date: string;
  startTime: string;
  endTime: string;
  locationName: string;
  address: string;
  city: string;
  quota: number;
  description: string;
  contactPhone?: string;
  contactWhatsapp?: string;
  status: DonorEventStatus;
  registrations: DonorEventRegistration[];
  createdByUserId?: string;
  createdAt: string;
  updatedAt?: string;
}

export type ChatAutoDeleteHours = 0 | 24 | 72 | 168 | 336 | 720;

export interface ChatSettings {
  inAppChatEnabled: boolean;
  waDonorTemplate: string;
  waRequestInviteTemplate: string;
  waSeekerTemplate: string;
  chatFooterUrl: string;
  defaultAutoDeleteHours?: ChatAutoDeleteHours;
  updatedAt?: string;
}

export interface ChatParticipantSummary {
  id: string;
  name: string;
  avatarUrl?: string;
  bloodType?: BloodType;
  city?: string;
  role?: UserRole;
  donorId?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderUserId: string;
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  imageUrl?: string;
  imageMediaId?: string;
  imageSource?: 'camera' | 'gallery';
  createdAt: string;
  expiresAt?: string;
}

export interface ChatConversation {
  id: string;
  participantIds: [string, string];
  participants: Record<string, ChatParticipantSummary>;
  contextLabel?: string;
  requestId?: string;
  donorId?: string;
  autoDeleteHours?: ChatAutoDeleteHours;
  autoDeleteUpdatedBy?: string;
  autoDeleteUpdatedAt?: string;
  messages: ChatMessage[];
  lastReadAt: Record<string, string>;
  unreadCount?: number;
  createdAt: string;
  updatedAt: string;
}

