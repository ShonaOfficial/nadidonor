import type {
  BloodComponent,
  BloodRequest,
  BloodStockItem,
  BloodType,
  ChatSettings,
  DonationSettings,
  Donor,
  DonorEvent,
  SiteSettings,
  UtdLocation,
} from '../types/nadidonor';

import {
  DEFAULT_ADSENSE_PLACEMENTS,
  DEFAULT_ADSENSE_SLOTS,
} from '../utils/adsense';

export const DEFAULT_DONATION_SETTINGS: DonationSettings = {
  enabled: true,
  title: 'Dukung Operasional NadiDonor',
  subtitle: 'Bersama menjaga jaringan donor darah darurat tetap aktif, gratis, dan cepat diakses 24 jam.',
  description:
    'Setiap kontribusi digunakan untuk biaya server, pemeliharaan layanan, notifikasi darurat, serta kegiatan sosial donor darah komunitas.',
  targetAmount: 0,
  qrisImageUrl: '',
  contactWhatsapp: '',
  contactNote: 'Setelah transfer, Anda dapat meninggalkan doa, ucapan dukungan, atau catatan nominal pada kolom komentar di bawah.',
  accounts: [],
  commentsEnabled: true,
  commentsPerPage: 5,
  allowAnonymousName: true,
  showAmountField: true,
  requireLoginToComment: false,
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteTitle: 'NadiDonor - Platform Donor Darah & Kartu Digital Responsif',
  siteDescription:
    'Platform jaringan donor darah sukarela, bursa kebutuhan darah darurat, dan kartu pendonor digital interaktif terverifikasi.',
  siteKeywords:
    'donor darah, nadidonor, pmi, stok darah, bursa darah darurat, kartu donor digital, utd pmi',
  organizationName: 'NadiDonor Indonesia',
  canonicalUrl: 'https://nadidonor.my.id',
  robots: 'index, follow',
  faviconUrl: '/favicon.svg',
  ogImageUrl: '',
  googleSiteVerification: '',
  bingSiteVerification: '',
  yandexVerification: '',
  googleAnalyticsId: '',
  adsensePublisherId: '',
  adsenseEnabled: false,
  adsenseDemoMode: true,
  adsensePlacements: { ...DEFAULT_ADSENSE_PLACEMENTS },
  adsenseSlots: { ...DEFAULT_ADSENSE_SLOTS },
  adsTxtContent: '',
  inboundVerifyEmail: 'verifikasi@nadidonor.my.id',
  showStockMonitor: true,
};

export const STORAGE_KEYS = {
  THEME: 'nadidonor_v3_theme',
  DONORS: 'nadidonor_v3_donors',
  REQUESTS: 'nadidonor_v3_requests',
  BOOKINGS: 'nadidonor_v3_bookings',
  SELECTED_DONOR: 'nadidonor_v3_selected_donor',
  CARD_SKIN: 'nadidonor_v3_card_skin',
  STOCK: 'nadidonor_v3_stock',
  EVENTS: 'nadidonor_v3_events',
};

export const BLOOD_TYPES: BloodType[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export interface TransfusionRule {
  rbcFrom: BloodType[];
  rbcTo: BloodType[];
  plasmaFrom: BloodType[];
  desc: string;
}

export const TRANSFUSION_RULES: Record<BloodType, TransfusionRule> = {
  'O-': {
    rbcFrom: ['O-'],
    rbcTo: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
    plasmaFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
    desc: 'Donor Universal sel darah merah (PRC). Pasien O- hanya dapat menerima sel darah merah dari O-.',
  },
  'O+': {
    rbcFrom: ['O-', 'O+'],
    rbcTo: ['O+', 'A+', 'B+', 'AB+'],
    plasmaFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
    desc: 'Dapat mendonorkan PRC ke seluruh golongan Rhesus positif (+), serta menerima PRC dari O+ dan O-.',
  },
  'A-': {
    rbcFrom: ['O-', 'A-'],
    rbcTo: ['A-', 'A+', 'AB-', 'AB+'],
    plasmaFrom: ['A-', 'A+', 'AB-', 'AB+'],
    desc: 'Dapat mendonorkan sel darah merah ke golongan A dan AB baik Rhesus negatif maupun positif.',
  },
  'A+': {
    rbcFrom: ['O-', 'O+', 'A-', 'A+'],
    rbcTo: ['A+', 'AB+'],
    plasmaFrom: ['A-', 'A+', 'AB-', 'AB+'],
    desc: 'Pasien A+ dapat menerima sel darah merah dari golongan A+, A-, O+, dan O-.',
  },
  'B-': {
    rbcFrom: ['O-', 'B-'],
    rbcTo: ['B-', 'B+', 'AB-', 'AB+'],
    plasmaFrom: ['B-', 'B+', 'AB-', 'AB+'],
    desc: 'Dapat mendonorkan sel darah merah ke golongan B dan AB baik Rhesus negatif maupun positif.',
  },
  'B+': {
    rbcFrom: ['O-', 'O+', 'B-', 'B+'],
    rbcTo: ['B+', 'AB+'],
    plasmaFrom: ['B-', 'B+', 'AB-', 'AB+'],
    desc: 'Pasien B+ dapat menerima sel darah merah dari golongan B+, B-, O+, dan O-.',
  },
  'AB-': {
    rbcFrom: ['O-', 'A-', 'B-', 'AB-'],
    rbcTo: ['AB-', 'AB+'],
    plasmaFrom: ['AB-', 'AB+'],
    desc: 'Donor plasma universal untuk Rhesus negatif; sel darah merahnya cocok untuk AB- dan AB+.',
  },
  'AB+': {
    rbcFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
    rbcTo: ['AB+'],
    plasmaFrom: ['AB-', 'AB+'],
    desc: 'Resipien Universal untuk sel darah merah (PRC), dapat menerima darah dari semua golongan.',
  },
};

export const COMPONENT_NAMES: Record<BloodComponent, string> = {
  PRC: 'Packed Red Cells (PRC)',
  WB: 'Whole Blood (WB)',
  TC: 'Thrombocyte Concentrate (TC)',
  FFP: 'Fresh Frozen Plasma (FFP)',
  Cryo: 'Cryoprecipitate (Cryo)',
};

export const DEFAULT_STOCK_DATA: BloodStockItem[] = [
  { type: 'A+', bags: 34, target: 40 },
  { type: 'A-', bags: 3, target: 8 },
  { type: 'B+', bags: 22, target: 35 },
  { type: 'B-', bags: 4, target: 8 },
  { type: 'AB+', bags: 16, target: 20 },
  { type: 'AB-', bags: 2, target: 6 },
  { type: 'O+', bags: 48, target: 50 },
  { type: 'O-', bags: 4, target: 10 },
];

export const UTD_LIST: UtdLocation[] = [
  {
    id: 'UTD-01',
    name: 'UTD PMI Kabupaten Landak',
    city: 'Kab. Landak',
    address: 'Jl. Raya Ngabang - Pontianak Km. 3, Ngabang',
    hours: '24 Jam Darurat · Donor: 08:00 - 20:00 WIB',
    distance: '4.2 km',
    queue: 'Lancar (< 10 mnt)',
    status: 'ok',
    phone: '0563-21455',
    services: ['Whole Blood', 'Donor Pengganti', 'Crossmatch 24 Jam'],
  },
  {
    id: 'UTD-02',
    name: 'Bank Darah RSUD Landak',
    city: 'Kab. Landak',
    address: 'Kompleks RSUD Landak, Hilir Kantor, Ngabang',
    hours: '24 Jam Non-Stop',
    distance: '5.1 km',
    queue: 'Moderat (3 Antrean)',
    status: 'warn',
    phone: '0563-21890',
    services: ['Bank Darah RS', 'Donor Pengganti', 'Skrining IMLTD'],
  },
  {
    id: 'UTD-03',
    name: 'UTD PMI Kota Pontianak',
    city: 'Kota Pontianak',
    address: 'Jl. Ahmad Yani No. 22, Pontianak Selatan',
    hours: '24 Jam (Whole Blood & Apheresis)',
    distance: '142 km',
    queue: 'Lancar (6 Kursi Kosong)',
    status: 'ok',
    phone: '0561-732888',
    services: ['Whole Blood', 'Apheresis TC/Plasma', 'Rujukan Regional'],
  },
];

export const DEFAULT_DONORS: Donor[] = [
  {
    id: 'ND-2026-8841',
    name: 'Rizky Pratama Putra',
    nik: '6108011405960002',
    dob: '1996-05-14',
    gender: 'Laki-laki',
    weight: 68,
    bloodType: 'O+',
    phone: '081256789012',
    city: 'Kab. Landak',
    lastDonorDate: '2026-09-12',
    donationCount: 4,
    registeredAt: '2026-01-15',
    donations: [
      {
        id: 'DON-404',
        date: '2026-09-12',
        location: 'UTD PMI Kabupaten Landak',
        component: 'Whole Blood',
        bags: 1,
        note: 'Donor sukarela rutin triwulan',
      },
      {
        id: 'DON-303',
        date: '2026-06-18',
        location: 'UTD PMI Kabupaten Landak',
        component: 'PRC',
        bags: 1,
        note: 'Bantuan pasien IGD RSUD Landak',
      },
      {
        id: 'DON-202',
        date: '2026-03-22',
        location: 'Bank Darah RSUD Landak',
        component: 'Whole Blood',
        bags: 1,
        note: 'Donor pengganti keluarga',
      },
    ],
  },
  {
    id: 'ND-2026-4190',
    name: 'Maria Fransiska Sinta',
    nik: '6171032208990005',
    dob: '1999-08-22',
    gender: 'Perempuan',
    weight: 54,
    bloodType: 'O-',
    phone: '085245112233',
    city: 'Kota Pontianak',
    lastDonorDate: '2026-08-20',
    donationCount: 6,
    registeredAt: '2025-11-10',
    donations: [
      {
        id: 'DON-611',
        date: '2026-08-20',
        location: 'UTD PMI Kota Pontianak',
        component: 'PRC',
        bags: 1,
        note: 'Donor Rhesus Negatif Terjadwal',
      },
      {
        id: 'DON-509',
        date: '2026-05-14',
        location: 'UTD PMI Kota Pontianak',
        component: 'Whole Blood',
        bags: 1,
        note: 'Donor sukarela',
      },
    ],
  },
];

export const DEFAULT_REQUESTS: BloodRequest[] = [
  {
    id: 'REQ-901',
    patientName: 'Tn. Yohanes Paulus',
    patientAge: 54,
    diagnosis: 'Perdarahan saluran cerna akut (Melena)',
    hospital: 'RSUD Landak, Ngabang',
    ward: 'IGD / Bed 02',
    city: 'Kab. Landak',
    mrn: 'RM-2026-88120',
    doctor: 'dr. Andreas Kurniawan, Sp.PD',
    bloodType: 'O+',
    component: 'PRC',
    bagsNeeded: 4,
    bagsFulfilled: 2,
    urgency: 'cito',
    contactName: 'Ibu Marta (Istri)',
    contactPhone: '081345990121',
    notes: 'Sampel darah pasien sudah di Bank Darah RSUD Landak.',
    timeLabel: '18 menit lalu',
    pledges: [
      {
        id: 'PLG-101',
        donorName: 'Agus Setiawan',
        donorBlood: 'O+',
        donorPhone: '081244551290',
        createdAt: '35 menit lalu',
      },
      {
        id: 'PLG-102',
        donorName: 'Rizky Pratama Putra',
        donorBlood: 'O+',
        donorPhone: '081256789012',
        createdAt: '20 menit lalu',
      },
    ],
  },
  {
    id: 'REQ-902',
    patientName: 'An. Rafa Alfarizi',
    patientAge: 8,
    diagnosis: 'Demam Berdarah Dengue (Trombosit 18.000/uL)',
    hospital: 'RSUD dr. Soedarso',
    ward: 'PICU Lt. 3 / Bed 05',
    city: 'Kota Pontianak',
    mrn: 'RM-2026-77419',
    doctor: 'dr. Melati Putri, Sp.A',
    bloodType: 'B+',
    component: 'TC',
    bagsNeeded: 3,
    bagsFulfilled: 1,
    urgency: 'mendesak',
    contactName: 'Bpk. Dedi Kurniawan',
    contactPhone: '081257883410',
    notes: 'Dibutuhkan pendonor langsung di UTD PMI Kota Pontianak.',
    timeLabel: '1 jam lalu',
    pledges: [
      {
        id: 'PLG-103',
        donorName: 'Hendra Gunawan',
        donorBlood: 'B+',
        donorPhone: '085611229800',
        createdAt: '48 menit lalu',
      },
    ],
  },
  {
    id: 'REQ-903',
    patientName: 'Ny. Marlina Sari',
    patientAge: 31,
    diagnosis: 'Persiapan Sectio Caesarea dengan anemia',
    hospital: 'RS Santo Antonius',
    ward: 'Kebidanan / Kamar 204',
    city: 'Kota Pontianak',
    mrn: 'RM-2026-66201',
    doctor: 'dr. Hendra Wijaya, Sp.OG',
    bloodType: 'A+',
    component: 'PRC',
    bagsNeeded: 2,
    bagsFulfilled: 2,
    urgency: 'terjadwal',
    contactName: 'Bpk. Hendra',
    contactPhone: '082155091122',
    notes: 'Kebutuhan terpenuhi, terima kasih kepada para pendonor.',
    timeLabel: '3 jam lalu',
    pledges: [
      {
        id: 'PLG-104',
        donorName: 'Siti Rahma',
        donorBlood: 'A+',
        donorPhone: '081345123490',
        createdAt: '2 jam lalu',
      },
      {
        id: 'PLG-105',
        donorName: 'Dwi Cahyo',
        donorBlood: 'O+',
        donorPhone: '081290887711',
        createdAt: '1 jam lalu',
      },
    ],
  },
  {
    id: 'REQ-904',
    patientName: 'Tn. Bambang Sutrisno',
    patientAge: 61,
    diagnosis: 'Gagal ginjal kronis & anemia berat',
    hospital: 'RSUD Ade Muhammad Djoen',
    ward: 'Penyakit Dalam / Melati 3',
    city: 'Kab. Sintang',
    mrn: 'RM-2026-51092',
    doctor: 'dr. Ratna Sari, Sp.PD',
    bloodType: 'AB+',
    component: 'WB',
    bagsNeeded: 2,
    bagsFulfilled: 0,
    urgency: 'mendesak',
    contactName: 'Sdr. Wahyu',
    contactPhone: '085389012345',
    notes: 'Keluarga menunggu di depan ruang laboratorium UTD RS.',
    timeLabel: '4 jam lalu',
    pledges: [],
  },
];

export const DEFAULT_EVENTS: DonorEvent[] = [
  {
    id: 'EVT-2026-01',
    title: 'Aksi Donor Darah Rutin & Mobil Unit PMI Ngabang',
    organizer: 'UTD PMI Kabupaten Landak & Komunitas NadiDonor',
    date: '2026-12-20',
    startTime: '08:30',
    endTime: '14:00',
    locationName: 'Aula Kantor Bupati Landak / Halaman Parkir Utama',
    address: 'Jl. Raya Ngabang - Pontianak Km. 3, Ngabang',
    city: 'Kab. Landak',
    quota: 80,
    description:
      'Kegiatan donor darah massal sukarela untuk menjaga stok darah libur akhir tahun. Tersedia layanan pemeriksaan hemoglobin, tensi darah gratis, serta konsumsi pemulihan pendonor.',
    contactPhone: '0563-21455',
    status: 'open',
    createdAt: '2026-12-01T08:00:00.000Z',
    registrations: [
      {
        id: 'REG-EVT-101',
        donorId: 'ND-2026-8841',
        name: 'Rizky Pratama Putra',
        phone: '081256789012',
        bloodType: 'O+',
        status: 'registered',
        registeredAt: '2026-12-05T10:15:00.000Z',
      },
    ],
  },
  {
    id: 'EVT-2026-02',
    title: 'Gerakan Donor Darah Peduli Sesama Pontianak',
    organizer: 'UTD PMI Kota Pontianak',
    date: '2026-12-27',
    startTime: '09:00',
    endTime: '15:00',
    locationName: 'UTD PMI Kota Pontianak (Ruang Donor Utama)',
    address: 'Jl. Ahmad Yani No. 22, Pontianak Selatan',
    city: 'Kota Pontianak',
    quota: 100,
    description:
      'Donor darah sukarela dan edukasi donor apheresis bersama relawan medis PMI Kota Pontianak. Bawa Kartu Digital NadiDonor Anda untuk proses check-in QR lebih cepat.',
    contactPhone: '0561-732888',
    status: 'open',
    createdAt: '2026-12-02T09:00:00.000Z',
    registrations: [
      {
        id: 'REG-EVT-102',
        donorId: 'ND-2026-4190',
        name: 'Maria Fransiska Sinta',
        phone: '085245112233',
        bloodType: 'O-',
        status: 'registered',
        registeredAt: '2026-12-06T11:30:00.000Z',
      },
    ],
  },
];

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  inAppChatEnabled: true,
  waDonorTemplate:
    'Halo {{donorName}} (Gol. Darah {{bloodType}}, {{city}}), perkenalkan saya pencari donor darah melalui NadiDonor. Apakah Anda berkenan dan sedang dalam kondisi sehat untuk membantu donor darah sukarela? Terima kasih banyak atas kepedulian Anda.',
  waRequestInviteTemplate:
    'Halo {{donorName}} (Gol. Darah {{bloodType}}), mohon bantuannya. Pasien {{patientName}} membutuhkan darah {{requestBloodType}} ({{component}}) di {{hospital}} ({{ward}}). Jika Anda berkenan membantu donor sukarela, mohon kabari kami. Kontak keluarga: {{contactName}} ({{contactPhone}}). Terima kasih banyak.',
  waSeekerTemplate:
    'Halo {{contactName}}, saya melihat permintaan donor darah {{requestBloodType}} ({{component}}) untuk pasien {{patientName}} di {{hospital}} melalui NadiDonor. Saya ingin menanyakan informasi lebih lanjut dan kesediaan untuk membantu donor sukarela.',
  chatFooterUrl: 'https://nadidonor.my.id',
  defaultAutoDeleteHours: 168,
};


