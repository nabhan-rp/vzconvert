import type { Language } from '../types/converter';

export const APP_VERSION = 'v0.2.0-dev';

export const ECOSYSTEM_LINKS = [
  { label: 'vz.gay', desc: { id: 'Portal Utama', en: 'Main Portal' }, url: 'https://vz.gay' },
  { label: 'desk.vz.gay', desc: { id: 'VZ Desk (17 Aplikasi)', en: 'VZ Desk (17 Apps)' }, url: 'https://desk.vz.gay' },
  { label: 'builder.vz.gay', desc: { id: 'VZ Builder (3-in-1)', en: 'VZ Builder (3-in-1)' }, url: 'https://builder.vz.gay' },
  { label: 'data.vz.gay', desc: { id: 'VZ Data (Drive)', en: 'VZ Data (Drive)' }, url: 'https://data.vz.gay' },
  { label: 'files.vz.gay', desc: { id: 'VZ Files', en: 'VZ Files' }, url: 'https://files.vz.gay' },
  { label: 'mail.vz.gay', desc: { id: 'VZ Mail & Links', en: 'VZ Mail & Links' }, url: 'https://mail.vz.gay' },
  { label: 'work.vz.gay', desc: { id: 'VZ Work (Segera Hadir)', en: 'VZ Work (Coming Soon)' }, url: 'https://work.vz.gay' },
];

export const LEGAL_CONTACTS = {
  abuse: 'abuse@imy.li',
  legal: 'legal@vz.gay',
  privacy: 'privacy@vz.gay',
};

export interface CopyDict {
  brandTitle: string;
  brandSubtitle: string;
  newConvertBtn: string;
  navGroups: {
    workspace: string;
    ecosystem: string;
  };
  navItems: {
    converter: string;
    pdfStudio: string;
    vzPackage: string;
    jobs: string;
    ecosystem: string;
    legal: string;
  };
  topBar: {
    light: string;
    dark: string;
    ssoAccount: string;
    guestMode: string;
    portalLink: string;
  };
  hero: {
    kicker: string;
    title: string;
    subtitle: string;
    privacyNote: string;
  };
  dropzone: {
    title: string;
    subtitle: string;
    browseBtn: string;
    sampleLabel: string;
  };
  queue: {
    title: string;
    convertAll: string;
    clearCompleted: string;
    download: string;
    preview: string;
    remove: string;
    convertOne: string;
    offloadCloud: string;
    emptyTitle: string;
    emptyBody: string;
  };
  tiers: {
    browser_edge: string;
    cf_worker: string;
    cf_container: string;
    azure_media_worker: string;
    cf_niche_container: string;
  };
  footer: {
    tagline: string;
    operator: string;
    ecosystemHeading: string;
    legalHeading: string;
    infraHeading: string;
    compliance: string;
  };
}

export const COPY: Record<Language, CopyDict> = {
  id: {
    brandTitle: 'VZ Convert',
    brandSubtitle: 'convert.vz.gay',
    newConvertBtn: 'Tambah Berkas',
    navGroups: {
      workspace: 'Mesin Konversi',
      ecosystem: 'Akun & Pengembang',
    },
    navItems: {
      converter: 'Konverter Multi-Ekstensi',
      pdfStudio: 'PDF Studio & OCR',
      vzPackage: 'VZ Package & Arsip',
      jobs: 'Riwayat & Antrean Job',
      ecosystem: 'API & Pengembang',
      legal: 'Legal, Privasi & Rilis',
    },
    topBar: {
      light: 'Terang',
      dark: 'Gelap',
      ssoAccount: 'Akun SSO',
      guestMode: 'Mode Publik',
      portalLink: 'Portal vz.gay',
    },
    hero: {
      kicker: 'convert.vz.gay · 245 Format · 12 Kategori · OCR Opsional · Retensi Server 3 Jam',
      title: 'Konversi dokumen, slide, RAW, media & paket .vz* tanpa instalasi',
      subtitle:
        'Mendukung katalog lengkap 245 format lintas 12 kategori (Dokumen, Gambar/RAW, Video, Audio, Spreadsheet, Slide, E-book, Arsip, Vektor, CAD, Fon & Paket VZ) dengan toggle OCR untuk PDF/PPT/gambar pindaian.',
      privacyNote: 'Pemrosesan lokal browser · Auto-hapus server ketat 3 jam · Terintegrasi dengan ekosistem vz.gay',
    },
    dropzone: {
      title: 'Tarik & lepas berkas di sini, atau pilih dari perangkat',
      subtitle: 'DOCX, PDF, PPTX, XLSX, EPUB, HEIC, CR3, MP4, FLAC, RAR, 7Z, TAR.GZ, SVG, DWG, WOFF2, serta 20 paket .vz* & .vzbk',
      browseBtn: 'Pilih Berkas',
      sampleLabel: 'Atau uji instan dengan berkas contoh:',
    },
    queue: {
      title: 'Antrean Konversi Aktif',
      convertAll: 'Konversi Semua',
      clearCompleted: 'Bersihkan Selesai',
      download: 'Unduh',
      preview: 'Pratinjau',
      remove: 'Hapus',
      convertOne: 'Konversi',
      offloadCloud: 'Proses di Cloud',
      emptyTitle: 'Belum ada berkas di antrean',
      emptyBody: 'Unggah berkas atau klik salah satu berkas contoh di atas untuk mencoba konversi & toggle OCR secara langsung.',
    },
    tiers: {
      browser_edge: 'Browser Lokal (Instan)',
      cf_worker: 'Edge Engine',
      cf_container: 'Tier 2 · Cloud Engine (Dokumen, OCR & Aset)',
      azure_media_worker: 'Tier 3 · Cloud Media Engine (Video/Audio)',
      cf_niche_container: 'Tier 4 · Cloud Niche Engine (E-book/Vektor/CAD)',
    },
    footer: {
      tagline:
        'Layanan SaaS konversi 245+ format berkas multi-ekstensi, ekstraksi OCR, dan REST API v1 dalam ekosistem layanan vz.gay.',
      operator: 'Dioperasikan oleh PT Galeri Langkah Bahagia Yuwana ("galbay") · Republik Indonesia',
      ecosystemHeading: 'Ekosistem vz.gay',
      legalHeading: 'Legal & Pengembang',
      infraHeading: 'Keamanan & Privasi',
      compliance: 'Patuh TLD .gay · UU PDP & UU ITE (RI) · © 2026 PT Galeri Langkah Bahagia Yuwana (galbay).',
    },
  },
  en: {
    brandTitle: 'VZ Convert',
    brandSubtitle: 'convert.vz.gay',
    newConvertBtn: 'Add Files',
    navGroups: {
      workspace: 'Conversion Engine',
      ecosystem: 'Account & Developers',
    },
    navItems: {
      converter: 'Multi-Extension Converter',
      pdfStudio: 'PDF Studio & OCR',
      vzPackage: 'VZ Package & Archives',
      jobs: 'Job History & Queue',
      ecosystem: 'API & Developers',
      legal: 'Legal, Privacy & Releases',
    },
    topBar: {
      light: 'Light',
      dark: 'Dark',
      ssoAccount: 'SSO Account',
      guestMode: 'Public Mode',
      portalLink: 'vz.gay Portal',
    },
    hero: {
      kicker: 'convert.vz.gay · 245 Formats · 12 Categories · Toggleable OCR · 3-Hour Retention',
      title: 'Convert documents, slides, RAW, media & .vz* packages with zero installs',
      subtitle:
        'Covers 245 formats across 12 categories (Documents, Images/RAW, Video, Audio, Spreadsheets, Slides, E-books, Archives, Vector, CAD, Fonts & VZ Native) with toggleable OCR for PDFs, presentations, and scans.',
      privacyNote: 'Local browser processing · Strict 3-hour server auto-deletion · Integrated across the vz.gay ecosystem',
    },
    dropzone: {
      title: 'Drag & drop files here, or browse from your device',
      subtitle: 'DOCX, PDF, PPTX, XLSX, EPUB, HEIC, CR3, MP4, FLAC, RAR, 7Z, TAR.GZ, SVG, DWG, WOFF2, plus 20 .vz* & .vzbk formats',
      browseBtn: 'Choose Files',
      sampleLabel: 'Or test immediately with a sample file:',
    },
    queue: {
      title: 'Active Conversion Queue',
      convertAll: 'Convert All',
      clearCompleted: 'Clear Completed',
      download: 'Download',
      preview: 'Preview',
      remove: 'Remove',
      convertOne: 'Convert',
      offloadCloud: 'Process in Cloud',
      emptyTitle: 'No files in queue yet',
      emptyBody: 'Drop files above or load a sample file to test conversions and OCR toggling right away.',
    },
    tiers: {
      browser_edge: 'Local Browser (Instant)',
      cf_worker: 'Edge Engine',
      cf_container: 'Tier 2 · Cloud Engine (Docs, OCR & Assets)',
      azure_media_worker: 'Tier 3 · Cloud Media Engine (Video/Audio)',
      cf_niche_container: 'Tier 4 · Cloud Niche Engine (E-book/Vector/CAD)',
    },
    footer: {
      tagline:
        'Multi-extension 245+ format file conversion SaaS, OCR text extraction, and REST API v1 within the vz.gay ecosystem.',
      operator: 'Operated by PT Galeri Langkah Bahagia Yuwana ("galbay") · Republic of Indonesia',
      ecosystemHeading: 'vz.gay Ecosystem',
      legalHeading: 'Legal & Developers',
      infraHeading: 'Security & Privacy',
      compliance: 'Compliant with .gay TLD · UU PDP & UU ITE (RI) · © 2026 PT Galeri Langkah Bahagia Yuwana (galbay).',
    },
  },
};

export const CHANGELOG_ENTRIES = [
  {
    version: 'v0.2.0-dev',
    date: '2026-12-05',
    title: {
      id: 'Katalog 245 Format (12 Kategori), Toggle OCR, Hybrid FFmpeg & Retensi 3 Jam',
      en: '245-Format Catalog (12 Categories), Toggleable OCR, Hybrid FFmpeg & 3-Hour Retention',
    },
    highlights: {
      id: [
        'Memperluas katalog format menjadi 245 ekstensi di 12 kategori (Dokumen 23, Gambar/RAW 51, Video 28, Audio 21, Spreadsheet & Data 12, Presentasi/Slide 11, E-book 22, Arsip 39 termasuk .tar.gz/.tar.bz2/.tar.xz, Vektor 10, CAD 3, Fon 5, serta 20 Paket VZ).',
        'Menambahkan sakelar (toggle on/off) OCR beserta pilihan bahasa (Indonesia + Inggris, Jepang, Arab, Mandarin) untuk PDF, PPT/PPTX/ODP/KEY, DjVu, dan gambar pindaian, serta ekstraktor slide .pptx dan .epub lokal.',
        'Menetapkan kebijakan retensi berkas sementara di R2 menjadi maksimal 3 jam (180 menit) agar aman bagi unduhan berkas besar di jaringan lambat tanpa penyimpanan permanen.',
        'Menyediakan halaman dokumentasi REST API v1 publik beserta API Sandbox, kontrol Hybrid FFmpeg khusus admin (CF standard-2 ↔ Azure), dan verifikasi Webhook HMAC-SHA256.',
      ],
      en: [
        'Expanded the format catalog to 245 extensions across 12 categories (Documents 23, Images/RAW 51, Video 28, Audio 21, Spreadsheets & Data 12, Slides 11, E-books 22, Archives 39 including .tar.gz/.tar.bz2/.tar.xz, Vector 10, CAD 3, Fonts 5, and 20 VZ Native packages).',
        'Added toggleable OCR switches with multi-language support (ind+eng, ind, eng, jpn, ara, chi_sim) for PDF, PPT/PPTX/ODP/KEY, DjVu, and scans, plus native browser .pptx and .epub extraction.',
        'Set temporary R2 server file retention to a strict 3-hour (180-minute) automatic deletion window—giving slow connections safe download headroom without permanent storage.',
        'Launched the public REST API v1 developer portal with an interactive Sandbox, admin-only Hybrid FFmpeg routing (CF standard-2 ↔ Azure), and HMAC-SHA256 webhook verification.',
      ],
    },
  },
  {
    version: 'v0.1.0-dev',
    date: '2026-12-05',
    title: {
      id: 'Rilis Perdana VZ Convert (convert.vz.gay)',
      en: 'Initial Release of VZ Convert (convert.vz.gay)',
    },
    highlights: {
      id: [
        'Mesin konversi lokal instan di browser untuk Dokumen, Data/Tabel, Gambar, Audio WAV, PDF Studio (Merge, Split, Rotate, Watermark), dan paket VZ Open Package v2.0.0.',
        'Autentikasi opsional Galbay SSO (accounts.vz.gay), riwayat antrean konversi, dan kepatuhan privasi UU PDP & UU ITE.',
      ],
      en: [
        'Instant local browser conversion engine for Documents, Spreadsheets/Data, Images, WAV Audio, PDF Studio (Merge, Split, Rotate, Watermark), and VZ Open Package v2.0.0.',
        'Optional Galbay SSO authentication (accounts.vz.gay), conversion job history, and UU PDP & UU ITE privacy compliance.',
      ],
    },
  },
];
