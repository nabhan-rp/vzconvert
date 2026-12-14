/**
 * Shared SEO, Dynamic OpenGraph Card (1200x630 /api/og), Adaptive Monogram Icon (/api/icon),
 * and Bilingual AI Crawler Manifests (llms.txt, llms-full.txt, llms-full, llvm.txt, llvm,
 * llvm-full.txt, llvm-full, humans.txt, robots.txt, sitemap.xml) for VZ Convert (convert.vz.gay).
 * Pure TypeScript with zero Node-only dependencies so it runs identically in Express and Cloudflare Workers.
 */
import {
  ALL_FORMATS,
  FORMAT_CATEGORIES,
  getCategorySeoSlug,
  getFormatSpec,
  getSupportedTargets,
  normalizeExtension,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
  resolveFormatCategoryFromSlug,
} from '../data/formats';
import { APP_VERSION, CHANGELOG_ENTRIES, ECOSYSTEM_LINKS, LEGAL_CONTACTS } from '../data/i18n';
import { renderDynamicOgCardPng, type OgPngCardContent } from './ogPngRenderer';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderAdaptiveMonogramSvg(size = 64): string {
  const safeSize = Math.max(16, Math.min(512, Math.floor(Number(size) || 64)));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${safeSize}" height="${safeSize}" fill="none">
  <defs>
    <linearGradient id="vzConvertGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1E40AF" />
      <stop offset="55%" stop-color="#2563EB" />
      <stop offset="100%" stop-color="#3B82F6" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#vzConvertGrad)" />
  <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" stroke="#93C5FD" stroke-opacity="0.32" stroke-width="1.5" />
  <path d="M39 13H51M51 13L47.5 9.5M51 13L47.5 16.5" stroke="#BFDBFE" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M51 19H39M39 19L42.5 15.5M39 19L42.5 22.5" stroke="#93C5FD" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M12.5 24L20.5 47L28.5 24" stroke="#FFFFFF" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M34 27H50L34 47H50.5" stroke="#FFFFFF" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;
}

export interface OgCardRenderParams {
  pathname?: string;
  from?: string | null;
  to?: string | null;
  view?: string | null;
  category?: string | null;
}

function tierBadgeLabel(tier: string): { code: string; label: string; color: string } {
  switch (tier) {
    case 'cf_niche_container':
      return {
        code: 'VEKTOR, CAD & E-BOOK · STUDIO KONVERSI',
        label: 'Dukung CDR, AI, INDD, DWG, DXF & EPUB · Auto-Hapus 3J',
        color: '#C084FC',
      };
    case 'azure_media_worker':
      return {
        code: 'VIDEO, AUDIO & ARSIP BESAR · PROSES AMAN',
        label: 'Konversi MP4, WEBM, MP3, RAR & ZST · Auto-Hapus 3 Jam',
        color: '#FBBF24',
      };
    case 'cf_container':
      return {
        code: 'DOKUMEN, PDF OCR & FOTO RAW · PRESISI TINGGI',
        label: 'Dukung DOCX, PDF OCR 6 Bahasa & RAW · Auto-Hapus 1 Jam',
        color: '#34D399',
      };
    default:
      return {
        code: 'KONVERSI INSTAN DI BROWSER · PRIVASI PENUH',
        label: 'Pemrosesan Cepat di Perangkat · Tanpa Simpan Permanen',
        color: '#60A5FA',
      };
  }
}

function resolveOgCardContent(params: OgCardRenderParams = {}): {
  content: OgPngCardContent;
  accentColor: string;
} {
  const rawPath = (params.pathname || '/').trim() || '/';
  const seo = resolveDynamicSeoMeta(rawPath);
  const srcExt = normalizeExtension(params.from || seo.sourceExt || '');
  const tgtExt = normalizeExtension(params.to || seo.targetExt || '');
  const srcSpec = srcExt ? getFormatSpec(srcExt) : undefined;
  const tgtSpec = tgtExt ? getFormatSpec(tgtExt) : undefined;

  const totalFormats = ALL_FORMATS.length;
  let kicker = `convert.vz.gay · ${APP_VERSION} · Konverter Online`;
  let headline = 'Konverter File Online, PDF Studio & OCR';
  let subheadline = `${totalFormats} Format · 12 Kategori · Auto-Hapus 1-3 Jam`;
  let accentBadge = `${totalFormats} EKSTENSI · 12 KATEGORI · PDF STUDIO · MEDIA LITE`;
  let accentDetail = 'DOCX ke PDF · RAR ke ZIP · OCR PDF · Ekosistem vz.gay';
  let accentColor = '#60A5FA';

  const resolvedCatId =
    (params.category ? resolveFormatCategoryFromSlug(params.category) : undefined) || seo.categoryId;

  if (srcSpec && tgtSpec) {
    const tier = resolveExecutionTier(srcSpec.ext, tgtSpec.ext, 5 * 1024 * 1024, Boolean(srcSpec.supportsOcr));
    const tierMeta = tierBadgeLabel(tier);
    kicker = `convert.vz.gay/${srcSpec.ext}-ke-${tgtSpec.ext} · ${APP_VERSION}`;
    headline = `Konversi ${srcSpec.ext.toUpperCase()} -> ${tgtSpec.ext.toUpperCase()}`;
    subheadline = `${srcSpec.ext.toUpperCase()} ke ${tgtSpec.ext.toUpperCase()} · ${srcSpec.supportsOcr ? 'OCR 2-Mode & Auto-Hapus 1-3 Jam' : 'Cepat, Aman & Auto-Hapus 1-3 Jam'}`;
    accentBadge = tierMeta.code;
    accentDetail = tierMeta.label;
    accentColor = tierMeta.color;
  } else if (resolvedCatId) {
    const catMeta = FORMAT_CATEGORIES.find((c) => c.id === resolvedCatId);
    const catCount = ALL_FORMATS.filter((f) => f.category === resolvedCatId).length;
    if (catMeta) {
      kicker = `convert.vz.gay/formats/${getCategorySeoSlug(resolvedCatId)} · Direktori Format`;
      headline = `Konverter ${catMeta.label.id} (${catCount} Format)`;
      subheadline = `${catCount} Format ${catMeta.label.id} · Konversi Silang N ke M`;
      accentBadge = `DIREKTORI ${catMeta.label.id.toUpperCase()} · ${catCount} EKSTENSI`;
      accentDetail = catMeta.commonConversions
        .map((p) => `${p.from.toUpperCase()} ke ${p.to.toUpperCase()}`)
        .join(' · ');
      accentColor = '#60A5FA';
    }
  } else if (rawPath === '/formats' || rawPath === '/katalog-format' || params.view === 'formats') {
    kicker = `convert.vz.gay/formats · Direktori ${totalFormats} Format`;
    headline = `Direktori ${totalFormats} Format Konversi`;
    subheadline = '12 Kategori: Dokumen, RAW, Video, CDR, DWG & .vz*';
    accentBadge = `MATRIKS N-TO-M · ${totalFormats} FORMAT LINTAS 12 KATEGORI`;
    accentDetail = 'DOCX ke PDF · RAR ke ZIP · CDR ke SVG · DWG ke DXF';
    accentColor = '#60A5FA';
  } else if (rawPath === '/changelog' || params.view === 'changelog') {
    kicker = `convert.vz.gay/changelog · Catatan Rilis`;
    headline = `Changelog & Rilis ${APP_VERSION}`;
    subheadline = `Rilis v0.1.0-dev - ${APP_VERSION} · ${totalFormats} Format & OCR`;
    accentBadge = `SEMVER RELEASE LOG · V0.1.0-DEV -> ${APP_VERSION.toUpperCase()}`;
    accentDetail = '286 Format · OCR Searchable PDF · Media Studio Lite';
    accentColor = '#34D399';
  } else if (rawPath === '/pdf-studio' || params.view === 'pdf-studio') {
    kicker = `convert.vz.gay/pdf-studio · PDF Studio & OCR 2-Mode`;
    headline = 'PDF Studio, Searchable PDF & OCR';
    subheadline = 'Gabung, Kompres, Tanda Tangan & OCR 2-Mode + PIN';
    accentBadge = 'PDF STUDIO LENGKAP + OCR 2-MODE (DUAL-LAYER & REFLOWED)';
    accentDetail = '6 Bahasa OCR · PIN Anti-Copy · Ekspor .vzform';
    accentColor = '#34D399';
  } else if (rawPath === '/media-studio' || params.view === 'media-studio') {
    kicker = `convert.vz.gay/media-studio · Media Studio Lite`;
    headline = 'Media Studio Lite & Kanvas Visual';
    subheadline = 'Crop Foto, Upscale SVG, Trim Video & Audio Browser';
    accentBadge = 'KANVAS VISUAL · FOTO · VEKTOR SVG · VIDEO · AUDIO';
    accentDetail = 'Editor cepat · Studio penuh di studio.vz.gay';
    accentColor = '#FBBF24';
  } else if (rawPath === '/vz-package' || params.view === 'vz-package') {
    kicker = `convert.vz.gay/vz-package · VZ Open Package v2.0.0`;
    headline = 'Inspektor & Konverter Paket .vz*';
    subheadline = '20 Format Native (.vzdoc, .vzform, .vzbk) ke PDF/ZIP';
    accentBadge = '20 FORMAT NATIVE EKOSISTEM VZ.GAY';
    accentDetail = 'Verifikasi SHA-256 · Konversi Instan di Browser';
    accentColor = '#C084FC';
  } else if (rawPath === '/api-docs' || rawPath === '/ecosystem' || params.view === 'ecosystem') {
    kicker = `convert.vz.gay/api-docs · REST API v1`;
    headline = 'Portal API v1 & Ekosistem vz.gay';
    subheadline = 'Otomasi Konversi 286 Format & Webhook HMAC-SHA256';
    accentBadge = 'REST API V1 · KONVERSI OTOMATIS & WEBHOOK TERVERIFIKASI';
    accentDetail = 'Terhubung ke desk, forms, builder & studio.vz.gay';
  } else if (rawPath === '/legal' || params.view === 'legal') {
    kicker = `convert.vz.gay/legal · Kepatuhan UU PDP & Retensi`;
    headline = 'Privasi, UU PDP & Retensi 1-3 Jam';
    subheadline = 'Tanpa Simpan Permanen · Auto-Hapus 1-3 Jam';
    accentBadge = 'ZERO PERMANENT RETENTION · UU PDP RI';
    accentDetail = `PT Galeri Langkah Bahagia Yuwana · ${LEGAL_CONTACTS.privacy}`;
  }

  return {
    content: {
      kicker,
      headline,
      subheadline,
      badge: accentBadge,
      detail: accentDetail,
      accentHex: accentColor,
    },
    accentColor,
  };
}

export async function renderDynamicOgCardPngImage(
  params: OgCardRenderParams = {}
): Promise<Uint8Array> {
  const { content } = resolveOgCardContent(params);
  return renderDynamicOgCardPng(content);
}

export function renderDynamicOgCardSvg(params: OgCardRenderParams = {}): string {
  const { content, accentColor } = resolveOgCardContent(params);
  const { kicker, headline, subheadline, badge: accentBadge, detail: accentDetail } = content;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" fill="none">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0B0D11" />
      <stop offset="55%" stop-color="#111827" />
      <stop offset="100%" stop-color="#0F172A" />
    </linearGradient>
    <linearGradient id="monoGrad" x1="0" y1="0" x2="88" y2="88" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1D4ED8" />
      <stop offset="100%" stop-color="#3B82F6" />
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bgGrad)" />
  <rect x="44" y="44" width="1112" height="542" rx="24" fill="#13161C" stroke="#232732" stroke-width="2" />
  <g transform="translate(88, 84)">
    <rect width="72" height="72" rx="16" fill="url(#monoGrad)" />
    <path d="M44 14H57M57 14L53 10M57 14L53 18" stroke="#BFDBFE" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M57 21H44M44 21L48 17M44 21L48 25" stroke="#93C5FD" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M14 27L23 53L32 27" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M38 30H56L38 53H57" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" />
    <text x="92" y="34" fill="#F8FAFC" font-family="'Plus Jakarta Sans', system-ui, sans-serif" font-size="28" font-weight="700">VZ Convert</text>
    <text x="92" y="60" fill="#60A5FA" font-family="'JetBrains Mono', monospace" font-size="18" font-weight="500">${escapeXml(kicker)}</text>
  </g>
  <text x="88" y="236" fill="#FFFFFF" font-family="'Plus Jakarta Sans', system-ui, sans-serif" font-size="46" font-weight="700">${escapeXml(headline)}</text>
  <text x="88" y="288" fill="#94A3B8" font-family="'DM Sans', system-ui, sans-serif" font-size="23" font-weight="400">${escapeXml(subheadline)}</text>
  <g transform="translate(88, 326)">
    <rect x="0" y="0" width="1024" height="72" rx="12" fill="#181C24" stroke="#2A303E" />
    <text x="24" y="29" fill="${accentColor}" font-family="'JetBrains Mono', monospace" font-size="14" font-weight="600">${escapeXml(accentBadge)}</text>
    <text x="24" y="54" fill="#E2E8F0" font-family="'DM Sans', system-ui, sans-serif" font-size="17" font-weight="500">${escapeXml(accentDetail)}</text>
  </g>
  <g transform="translate(88, 416)">
    <rect x="0" y="0" width="244" height="84" rx="12" fill="#151922" stroke="#232732" />
    <text x="18" y="30" fill="#60A5FA" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="600">TIER 1 · BROWSER / EDGE</text>
    <text x="18" y="54" fill="#F1F5F9" font-family="'Plus Jakarta Sans', sans-serif" font-size="15" font-weight="700">Wasm · Canvas · .vz*</text>
    <text x="18" y="72" fill="#94A3B8" font-family="'JetBrains Mono', monospace" font-size="11">Zero Server Upload</text>

    <rect x="260" y="0" width="244" height="84" rx="12" fill="#151922" stroke="#232732" />
    <text x="278" y="30" fill="#34D399" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="600">TIER 2 · OFFICE &amp; ASSET</text>
    <text x="278" y="54" fill="#F1F5F9" font-family="'Plus Jakarta Sans', sans-serif" font-size="15" font-weight="700">LibreOffice · OCR · RAW</text>
    <text x="278" y="72" fill="#94A3B8" font-family="'JetBrains Mono', monospace" font-size="11">basic &amp; lite · 6 Bahasa</text>

    <rect x="520" y="0" width="244" height="84" rx="12" fill="#151922" stroke="#232732" />
    <text x="538" y="30" fill="#FBBF24" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="600">TIER 3 · HYBRID FFMPEG</text>
    <text x="538" y="54" fill="#F1F5F9" font-family="'Plus Jakarta Sans', sans-serif" font-size="15" font-weight="700">Video &amp; Audio Pro</text>
    <text x="538" y="72" fill="#94A3B8" font-family="'JetBrains Mono', monospace" font-size="11">standard-2 · Failover</text>

    <rect x="780" y="0" width="244" height="84" rx="12" fill="#151922" stroke="#232732" />
    <text x="798" y="30" fill="#C084FC" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="600">TIER 4 · NICHE ENGINE</text>
    <text x="798" y="54" fill="#F1F5F9" font-family="'Plus Jakarta Sans', sans-serif" font-size="15" font-weight="700">Calibre · Inkscape · CAD</text>
    <text x="798" y="72" fill="#94A3B8" font-family="'JetBrains Mono', monospace" font-size="11">standard-1 · Scale-to-0</text>
  </g>
  <text x="88" y="544" fill="#64748B" font-family="'JetBrains Mono', monospace" font-size="15">PT Galeri Langkah Bahagia Yuwana ("galbay") · Republik Indonesia · Ekosistem vz.gay (desk · studio · work · files)</text>
</svg>`;
}

export function buildLlmsSummaryText(): string {
  const totalFormats = ALL_FORMATS.length;
  const categoryLines = FORMAT_CATEGORIES.map((cat) => {
    const count = ALL_FORMATS.filter((f) => f.category === cat.id).length;
    return `- **${cat.label.id} / ${cat.label.en}** (\`${cat.id}\`, ${count} format): ${cat.summary.id} | ${cat.summary.en}`;
  }).join('\n');

  return `# VZ Convert (convert.vz.gay) — Konverter File Multi-Ekstensi, OCR 2-Mode & REST API v1 (${APP_VERSION})

> **ID**: Layanan SaaS konversi berkas multi-ekstensi (${totalFormats} format lintas 12 kategori termasuk keluarga lengkap Adobe & Corel), PDF Studio lengkap + integrasi VZ Forms (forms.vz.gay), OCR 2-Mode (Ekstrak Teks & Searchable PDF Dual-Layer/Reflowed + PIN Anti-Copy), Split/Merge Media & Arsip, inspektor paket \`.vz*\` (VZ Open Package v2.0.0), dan REST API v1 / Service Binding RPC dalam ekosistem layanan digital **vz.gay** yang dioperasikan oleh **PT Galeri Langkah Bahagia Yuwana ("galbay")**, Republik Indonesia.
> **EN**: Multi-extension file conversion SaaS (${totalFormats} formats across 12 categories including complete Adobe & Corel suites), full PDF Studio + VZ Forms (forms.vz.gay) integration, 2-Mode OCR (Text Extract & Searchable PDF Dual-Layer/Reflowed + Anti-Copy PIN), Media/Archive Split & Merge, \`.vz*\` package inspector (VZ Open Package v2.0.0), and REST API v1 / Service Binding RPC within the **vz.gay** digital ecosystem operated by **PT Galeri Langkah Bahagia Yuwana ("galbay")**, Republic of Indonesia.

- **Canonical URL**: https://convert.vz.gay/
- **Version**: ${APP_VERSION}
- **Operator**: PT Galeri Langkah Bahagia Yuwana ("galbay") · Republik Indonesia
- **SSO Provider**: Galbay SSO (https://accounts.vz.gay · Auth0 RS256 JWKS)
- **Temporary File Retention**: Maksimal 3 jam / 180 menit (10.800 detik) di Cloudflare R2 (\`vz-convert-temp\`) dengan cron penghapusan otomatis setiap 15 menit (\`*/15 * * * *\`). Zero permanent file storage.
- **R2 Custom CDN Domain**: https://convert.vz.cdn.jajanserver.biz.id
- **AI Crawler Manifests**:
  - Ringkas / Concise: https://convert.vz.gay/llms | https://convert.vz.gay/llms.txt | https://convert.vz.gay/llvm | https://convert.vz.gay/llvm.txt
  - Lengkap / Full: https://convert.vz.gay/llms-full | https://convert.vz.gay/llms-full.txt | https://convert.vz.gay/llvm-full | https://convert.vz.gay/llvm-full.txt
  - Humans & Metadata: https://convert.vz.gay/humans.txt | https://convert.vz.gay/sitemap.xml | https://convert.vz.gay/robots.txt

## 1. Arsitektur Eksekusi 4-Tier Hybrid (Cloudflare Containers ↔ Azure Container Apps Scale-to-Zero)

1. **Tier 1 — Browser Lokal & Cloudflare Worker Edge (\`browser_edge\` / \`cf_worker\`)**:
   - Konversi instan di perangkat pengguna menggunakan WebAssembly, Canvas, Web Audio API, dan parser lokal tanpa mengunggah berkas ke server untuk dokumen ringan, tabel (CSV/TSV/JSON/YAML/XLSX/ODS), gambar web (PNG/JPG/WebP/AVIF/SVG), PDF Studio lengkap (Organize, Merge, Split, Compress, Sign, Annotate, Crop, Redact, Flatten, Forms + VZ Forms, Compare, Repair, PDF/A, Translate, Searchable OCR PDF), 16 format Adobe/Corel berbasis XML/ZIP/palet (\`.idml\`, \`.xd\`, \`.mif\`, \`.xmp\`, \`.xfdf\`, \`.fdf\`, \`.fxg\`, \`.csl\`, \`.ase\`, \`.aco\`, \`.act\`, \`.grd\`, \`.abr\`, \`.cube\`, \`.prproj\`, \`.aepx\`), serta 20 paket native \`.vz*\` & \`.vzbk\`.
2. **Tier 2 — Hybrid Office & Asset Containers (\`cf_container\` ↔ Azure \`office\` & \`asset\`)**:
   - \`OfficeContainer\` (\`basic\` · 1 GiB RAM / Azure \`0.5 vCPU · 1 GiB\`): LibreOffice nogui, Pandoc, DjVuLibre, Poppler, QPDF (\`--extract=n\` Anti-Copy PIN), Tesseract OCR 6 bahasa (\`ind+eng\`, \`ind\`, \`eng\`, \`jpn\`, \`ara\`, \`chi_sim\`), dan OCRmyPDF 2-Mode (\`dual_layer\` & \`reflowed_clean\`).
   - \`AssetRawArchiveContainer\` (\`lite\` · 256 MiB RAM / Azure \`0.25 vCPU · 0.5 GiB\`): ImageMagick, LibRaw (62 format gambar, kamera RAW & aset Adobe/Corel), \`librsvg2-bin\`, \`fontforge-nox\` (WOFF2/TTF/OTF), 7-Zip, \`unar\` (ekstrak \`.rar\` input-only), \`zstd\`, \`lz4\`, \`brotli\`, serta \`POST /merge-archive\`.
3. **Tier 3 — Hybrid Cloud Media FFmpeg Engine (\`azure_media_worker\` ↔ Azure \`media\`)**:
   - \`MediaFfmpegContainer\` (\`standard-2\` · 1 vCPU / 6 GiB RAM / Azure \`2.0 vCPU · 4 GiB\`): FFmpeg, FFprobe, SoX, dan FluidSynth untuk 29 format video (hingga 144p/96p, custom resolusi, slow-motion FPS, \`.f4v\`) & 23 format audio, endpoint \`/split\` (ZIP) dan \`/merge\` lintas ekstensi, dengan 5 mode perutean termasuk **50:50 Round-Robin (\`auto_rotate_hybrid\`)** lintas seluruh 4 pool.
4. **Tier 4 — Specialized Niche Container (\`cf_niche_container\` ↔ Azure \`niche\`)**:
   - \`SpecializedNicheContainer\` (\`standard-1\` · 4 GiB RAM / Azure \`1.0 vCPU · 2 GiB\`): **Calibre** (22 format e-book), **Inkscape + LibreOffice Draw** (19 format vektor Adobe & Corel: \`.ai\`, \`.ait\`, \`.xd\`, \`.fxg\`, \`.cdr\`, \`.cdt\`, \`.cmx\`, \`.csl\`, \`.wpg\`, \`.ccx\`, \`.des\`, \`.vsd\`, plus publishing \`.indd\`, \`.idml\`, \`.indt\`, \`.fm\`, \`.mif\`), serta **GNU LibreDWG + Python \`ezdxf\`/\`matplotlib\`** (CAD \`.dwg\`, \`.dxf\`, \`.dwf\`).

## 2. Katalog 12 Kategori & ${totalFormats} Format / 12 Categories & ${totalFormats} Formats

${categoryLines}

## 3. Peta Rute Utama & Endpoint API / Primary Routes & API Endpoints

- \`/\` — Workspace Konverter Multi-Ekstensi (${totalFormats} Format), Split/Merge Media & Arsip (ZIP-in-ZIP)
- \`/formats\` & \`/formats/<kategori>\` — Direktori HTML Lengkap ${totalFormats} Format (Dokumen, Gambar & RAW, Video, Audio, Spreadsheet, Presentasi, E-book, Arsip, Vektor, CAD, Fon & Paket VZ)
- \`/pdf-studio\` — PDF Studio Lengkap (Organize, Merge, Split, Compress, Sign, Annotate, Crop, Redact, Flatten, Forms + VZ Forms \`forms.vz.gay\`, Compare, Repair, PDF/A, Translate 2-Mode) & OCR 2-Mode (Ekstrak Teks + Searchable PDF & PIN Anti-Copy)
- \`/media-studio\` — Media Studio Lite (Kanvas visual crop/putar/ubah ukuran foto & vektor SVG tajam, trim video, dan gelombang audio interaktif di browser; edisi penuh sedang dikembangkan di \`studio.vz.gay\`)
- \`/vz-package\` — Inspektor & Konverter Paket Native \`.vz*\` (VZ Open Package v2.0.0) & \`.vzbk\`
- \`/jobs\` — Riwayat & Antrean Job Konversi (Per-User Scoping)
- \`/api-docs\` (\`/ecosystem\`) — Dokumentasi REST API v1, Sandbox & Integrasi Ekosistem (\`ConverterRPC\`)
- \`/changelog\` — Riwayat Rilis Versi Pengembangan SemVer (\`v0.1.0-dev\` s.d. \`${APP_VERSION}\`)
- \`/legal\` — Kebijakan Privasi (UU PDP), Syarat Layanan, Sub-Prosesor & Pelaporan Abuse/DMCA
- \`/<asal>-ke-<tujuan>\` (mis. \`/docx-ke-pdf\`, \`/idml-ke-pdf\`, \`/cdt-ke-svg\`, \`/dwg-ke-svg\`, \`/rar-ke-zip\`, \`/zst-ke-zip\`, \`/vzdoc-ke-pdf\`) — Rute SEO Dinamis Pasangan Format
- \`/api/og\` & \`/api/icon\` — Generator Kartu Sosial OpenGraph Dinamis (1200×630 PNG) & Ikon Monogram VZ Convert
- \`/api/v1/capabilities\`, \`/api/v1/convert/jobs\`, \`/api/v1/convert/batch-merge\`, \`/api/v1/translate\`, \`/api/v1/shares\`, \`/api/auth/session\`, \`/api/auth/logout\`

## 4. Keterkaitan Ekosistem vz.gay / vz.gay Ecosystem Integration

${ECOSYSTEM_LINKS.map((item) => `- **${item.label}** (${item.url}): ${item.desc.id} / ${item.desc.en}`).join('\n')}
`;
}

export function buildLlmsFullText(): string {
  const summary = buildLlmsSummaryText();

  const detailedCategories = FORMAT_CATEGORIES.map((cat) => {
    const specs = ALL_FORMATS.filter((f) => f.category === cat.id);
    const rows = specs
      .map(
        (s) =>
          `  - \`.${s.ext}\` — **${s.label}** (\`${s.mimeType}\`) | Input: ${s.supportsInput ? 'Ya/Yes' : 'Tidak/No'} | Output: ${s.supportsOutput ? 'Ya/Yes' : 'Tidak/No'}${s.supportsOcr ? ' | OCR: Ya/Yes' : ''}${s.vzSubdomain ? ` | App: ${s.vzSubdomain}` : ''} — ${s.description.id} / ${s.description.en}`
      )
      .join('\n');
    return `### ${cat.label.id} / ${cat.label.en} (\`${cat.id}\` — ${specs.length} format)\n${rows}`;
  }).join('\n\n');

  const changelogSection = CHANGELOG_ENTRIES.map((rel) => {
    const pointsId = rel.highlights.id.map((p) => `  - [ID] ${p}`).join('\n');
    const pointsEn = rel.highlights.en.map((p) => `  - [EN] ${p}`).join('\n');
    return `### ${rel.version} (${rel.date}) — ${rel.title.id} / ${rel.title.en}\n${pointsId}\n${pointsEn}`;
  }).join('\n\n');

  return `${summary}

---

## 5. Indeks Lengkap ${ALL_FORMATS.length} Ekstensi Berkas / Complete ${ALL_FORMATS.length}-Format Technical Index

${detailedCategories}

---

## 6. Kebijakan Kuota Publik vs Galbay SSO / Public Mode vs Galbay SSO Quotas

- **Galbay SSO (\`accounts.vz.gay\`)**:
  - Gambar & Kamera RAW: maks. **128 MB** per berkas
  - Dokumen Office, PDF, Slide & E-book: maks. **64 MB** per berkas
  - Arsip Terkompresi & Paket \`.vz*\`: maks. **256 MB** per berkas
  - Video & Audio Profesional: maks. **768 MB** per berkas
  - Kapasitas Antrean Batch: maks. **50 berkas** sekaligus
- **Mode Publik / Guest (1/4 Kuota SSO)**:
  - Gambar & Kamera RAW: maks. **32 MB** per berkas
  - Dokumen Office, PDF, Slide & E-book: maks. **16 MB** per berkas
  - Arsip Terkompresi & Paket \`.vz*\`: maks. **64 MB** per berkas
  - Video & Audio Profesional: maks. **192 MB** per berkas
  - Kapasitas Antrean Batch: maks. **20 berkas** sekaligus

---

## 7. Keamanan SSO Auth0, Edge & Kepatuhan Hukum / Security & Legal Compliance

- **Verifikasi JWT RS256 JWKS**: Setiap token Bearer Galbay SSO diverifikasi secara kriptografis menggunakan Web Crypto API terhadap endpoint JWKS \`https://accounts.vz.gay/.well-known/jwks.json\` dengan pengecekan klaim \`iss\`, \`exp\`, \`nbf\`, dan \`email_verified\`.
- **Cache Sesi Ter-hash SHA-256**: Server menyimpan hasil verifikasi sesi menggunakan kunci digest SHA-256 (bukan token mentah) dengan TTL pendek dan menghapusnya seketika saat pengguna memanggil \`POST /api/auth/logout\`.
- **Perlindungan CSRF & Origin**: Endpoint mutasi memeriksa kesesuaian header \`Origin\` (\`*.vz.gay\`) dan \`X-Requested-With\`, disertai pembatas laju permintaan per-IP (sliding-window rate limiter).
- **Header Keamanan HTTP**: \`Content-Security-Policy\`, \`Strict-Transport-Security\`, \`X-Content-Type-Options: nosniff\`, \`Referrer-Policy: strict-origin-when-cross-origin\`, dan \`Permissions-Policy\`.
- **Kepatuhan Hukum**: Patuh terhadap UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP), UU ITE Republik Indonesia, dan kebijakan registri TLD \`.gay\`. Kontak kepatuhan: \`${LEGAL_CONTACTS.abuse}\`, \`${LEGAL_CONTACTS.legal}\`, \`${LEGAL_CONTACTS.privacy}\`.

---

## 8. Riwayat Versi Pengembangan / Development Version Changelog (\`v0.1.0-dev\` — \`${APP_VERSION}\`)

${changelogSection}
`;
}

export function buildHumansTxt(): string {
  return `/* TEAM & OPERATOR */
Service: VZ Convert (convert.vz.gay)
Version: ${APP_VERSION}
Operator: PT Galeri Langkah Bahagia Yuwana ("galbay")
Jurisdiction: Republic of Indonesia (Republik Indonesia)
Ecosystem Portal: https://vz.gay
SSO Identity Provider: https://accounts.vz.gay
Sister Services: https://shares.vz.gay (VZ Shares), https://studio.vz.gay (VZ Studio), https://desk.vz.gay (VZ Desk), https://forms.vz.gay (VZ Forms)
Abuse & Security Contact: ${LEGAL_CONTACTS.abuse}
Legal Contact: ${LEGAL_CONTACTS.legal}
Privacy / DPO Contact: ${LEGAL_CONTACTS.privacy}

/* ARCHITECTURE & STANDARDS */
Frontend: React 19, TypeScript, Tailwind CSS v4, Vite, WebAssembly, Canvas & Web Audio
Edge Runtime: Cloudflare Workers Paid (vzconvert), HTMLRewriter Dynamic SEO, Service Binding RPC (ConverterRPC)
Storage & Queues: Cloudflare D1 (vz-convert-db), R2 (vz-convert-temp, 3-hour auto-delete), KV, Queues (vz-convert-jobs), Durable Objects
Containers (4 Tiers Hybrid, Cloudflare Containers <-> Azure Container Apps Scale-to-Zero, 50:50 Round-Robin):
  - Tier 1: Browser Local & Cloudflare Worker Edge (Wasm / Canvas / Tabular / Adobe-Corel XML-ZIP-Palette / PDF Studio + VZ Forms / .vz*)
  - Tier 2: OfficeContainer (LibreOffice nogui + Pandoc + 2-Mode OCR Searchable PDF + qpdf Anti-Copy PIN) & AssetRawArchiveContainer (ImageMagick + LibRaw + fontforge + 7z/unar/zstd/lz4/br + /merge-archive)
  - Tier 3: MediaFfmpegContainer (FFmpeg + FFprobe + SoX + FluidSynth + /split + /merge + 50:50 Hybrid Azure Failover)
  - Tier 4: SpecializedNicheContainer (Calibre + Inkscape + LibreOffice Draw + GNU LibreDWG + Python ezdxf + Adobe/Corel Suites)
Total Formats: ${ALL_FORMATS.length} across 12 categories
AI Crawler Indexes: /llms, /llms.txt, /llms-full, /llms-full.txt, /llvm, /llvm.txt, /llvm-full, /llvm-full.txt
`;
}

export function buildRobotsTxt(): string {
  const disallowedPrivate = [
    '/s/',
    '/jobs',
    '/api/v1/shares/',
    '/api/v1/admin/',
    '/api/auth/',
    '/internal/',
  ];
  const allowedPublic = [
    '/',
    '/formats',
    '/formats/',
    '/llms',
    '/llms.txt',
    '/llms-full',
    '/llms-full.txt',
    '/llvm',
    '/llvm.txt',
    '/llvm-full',
    '/llvm-full.txt',
    '/api/og',
    '/api/icon',
  ];
  const crawlerAgents = [
    '*',
    'Googlebot',
    'GPTBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'ClaudeBot',
    'Claude-Web',
    'PerplexityBot',
    'Google-Extended',
    'Applebot-Extended',
    'CCBot',
  ];

  const blocks = crawlerAgents
    .map((agent) => {
      const allowLines = allowedPublic.map((p) => `Allow: ${p}`).join('\n');
      const disallowLines = disallowedPrivate.map((p) => `Disallow: ${p}`).join('\n');
      return `User-agent: ${agent}\n${allowLines}\n${disallowLines}`;
    })
    .join('\n\n');

  return `# VZ Convert (convert.vz.gay) — Robots & AI Crawler Policy
# Operator: PT Galeri Langkah Bahagia Yuwana ("galbay") · Republik Indonesia
# AI / LLM Index Manifests:
#   https://convert.vz.gay/llms
#   https://convert.vz.gay/llms.txt
#   https://convert.vz.gay/llms-full
#   https://convert.vz.gay/llms-full.txt
#   https://convert.vz.gay/llvm
#   https://convert.vz.gay/llvm.txt
#   https://convert.vz.gay/llvm-full
#   https://convert.vz.gay/llvm-full.txt

${blocks}

Host: https://convert.vz.gay
Sitemap: https://convert.vz.gay/sitemap.xml
`;
}

const FEATURED_SOURCE_EXTENSIONS = [
  'pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'md', 'html', 'djvu', 'hwp', 'hwpx', 'idml', 'indd',
  'png', 'jpg', 'jpeg', 'webp', 'avif', 'heic', 'heif', 'gif', 'bmp', 'tif', 'tiff', 'psd', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'ico',
  'mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv', '3gp', 'm4v', 'ts',
  'mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff', 'amr',
  'xlsx', 'xls', 'ods', 'csv', 'tsv', 'json', 'yaml', 'xml', 'numbers',
  'pptx', 'ppt', 'odp', 'key', 'ppsx',
  'epub', 'mobi', 'azw3', 'azw', 'cbz', 'cbr', 'fb2', 'chm',
  'zip', '7z', 'rar', 'tar.gz', 'tar.zst', 'zst', 'tar.xz', 'lz4', 'br', 'iso',
  'svg', 'ai', 'eps', 'cdr', 'cdt', 'cmx', 'wpg', 'vsd', 'xd', 'emf',
  'dwg', 'dxf', 'dwf',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
  'vzdoc', 'vzsheet', 'vzslide', 'vzform', 'vzbk', 'vzcite', 'vzdesk',
];

const CURATED_POPULAR_TARGETS: ReadonlyArray<string> = [
  'pdf', 'docx', 'txt', 'md', 'html', 'odt',
  'png', 'jpg', 'webp', 'avif', 'svg',
  'mp4', 'webm', 'gif', 'mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg',
  'xlsx', 'csv', 'json', 'yaml', 'pptx', 'epub', 'mobi', 'azw3',
  'zip', '7z', 'tar.zst', 'tar.gz', 'dxf', 'dwg', 'woff2', 'woff', 'ttf', 'otf',
];

export function buildPopularConversionPairs(limit = 220): Array<{ from: string; to: string }> {
  const seen = new Set<string>();
  const pairs: Array<{ from: string; to: string }> = [];

  const pushPair = (fromRaw: string, toRaw: string) => {
    const from = normalizeExtension(fromRaw);
    const to = normalizeExtension(toRaw);
    if (!from || !to || from === to) return;
    const srcSpec = getFormatSpec(from);
    const tgtSpec = getFormatSpec(to);
    if (!srcSpec || !tgtSpec || !srcSpec.supportsInput || !tgtSpec.supportsOutput) return;
    const key = `${from}->${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ from, to });
  };

  for (const cat of FORMAT_CATEGORIES) {
    for (const pair of cat.commonConversions) {
      pushPair(pair.from, pair.to);
    }
  }

  const curatedSeeds = [
    ['docx', 'pdf'], ['pdf', 'docx'], ['pdf', 'txt'], ['pdf', 'jpg'], ['pdf', 'png'], ['pdf', 'vzform'],
    ['jpg', 'pdf'], ['png', 'pdf'], ['jpg', 'webp'], ['png', 'webp'], ['webp', 'png'], ['heic', 'jpg'],
    ['heic', 'png'], ['heic', 'webp'], ['avif', 'png'], ['png', 'ico'], ['svg', 'png'], ['svg', 'pdf'],
    ['mp4', 'mp3'], ['webm', 'mp4'], ['mov', 'mp4'], ['mkv', 'mp4'], ['avi', 'mp4'], ['3gp', 'mp4'],
    ['mp4', 'gif'], ['webm', 'gif'], ['wav', 'mp3'], ['mp3', 'wav'], ['flac', 'mp3'], ['m4a', 'mp3'],
    ['ogg', 'mp3'], ['opus', 'mp3'], ['xlsx', 'csv'], ['csv', 'xlsx'], ['csv', 'json'], ['json', 'csv'],
    ['yaml', 'json'], ['json', 'yaml'], ['pptx', 'pdf'], ['key', 'pptx'], ['odp', 'pdf'],
    ['epub', 'pdf'], ['mobi', 'epub'], ['azw3', 'pdf'], ['cbz', 'pdf'], ['cbr', 'cbz'],
    ['rar', 'zip'], ['rar', '7z'], ['7z', 'zip'], ['zst', 'zip'], ['tar.zst', 'zip'], ['tar.gz', 'zip'],
    ['cdr', 'svg'], ['cdr', 'pdf'], ['cdt', 'svg'], ['cmx', 'svg'], ['cpt', 'png'], ['pspimage', 'png'],
    ['wpg', 'svg'], ['ai', 'svg'], ['ai', 'pdf'], ['indd', 'pdf'], ['idml', 'pdf'], ['xd', 'svg'],
    ['ase', 'json'], ['vsd', 'pdf'], ['dwg', 'dxf'], ['dwg', 'svg'], ['dwg', 'pdf'], ['dxf', 'dwg'],
    ['cr3', 'jpg'], ['nef', 'jpg'], ['arw', 'jpg'], ['dng', 'jpg'], ['raf', 'jpg'],
    ['ttf', 'woff2'], ['otf', 'ttf'], ['woff', 'woff2'],
    ['vzdoc', 'pdf'], ['vzdoc', 'docx'], ['vzsheet', 'xlsx'], ['vzslide', 'pptx'], ['vzform', 'json'], ['vzbk', 'zip'],
  ];
  for (const [src, tgt] of curatedSeeds) {
    pushPair(src, tgt);
  }

  for (const src of FEATURED_SOURCE_EXTENSIONS) {
    if (pairs.length >= limit) break;
    const supportedTargets = getSupportedTargets(src);
    let addedForSrc = 0;
    for (const tgt of CURATED_POPULAR_TARGETS) {
      if (pairs.length >= limit || addedForSrc >= 4) break;
      if (supportedTargets.includes(tgt)) {
        const before = pairs.length;
        pushPair(src, tgt);
        if (pairs.length > before) addedForSrc += 1;
      }
    }
  }

  return pairs.slice(0, limit);
}

export function buildSitemapXml(): string {
  const lastMod = '2026-12-13';
  const coreUrls: Array<{ loc: string; priority: string; changefreq: string }> = [
    { loc: 'https://convert.vz.gay/', priority: '1.0', changefreq: 'daily' },
    { loc: 'https://convert.vz.gay/formats', priority: '0.95', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/pdf-studio', priority: '0.95', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/media-studio', priority: '0.9', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/vz-package', priority: '0.9', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/api-docs', priority: '0.85', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/changelog', priority: '0.85', changefreq: 'daily' },
    { loc: 'https://convert.vz.gay/legal', priority: '0.7', changefreq: 'monthly' },
    { loc: 'https://convert.vz.gay/llms', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llms.txt', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llms-full.txt', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llms-full', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llvm.txt', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llvm', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llvm-full.txt', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/llvm-full', priority: '0.8', changefreq: 'weekly' },
    { loc: 'https://convert.vz.gay/humans.txt', priority: '0.6', changefreq: 'monthly' },
  ];

  for (const cat of FORMAT_CATEGORIES) {
    const slug = getCategorySeoSlug(cat.id);
    coreUrls.push({
      loc: `https://convert.vz.gay/formats/${slug}`,
      priority: '0.85',
      changefreq: 'weekly',
    });
  }

  for (const pair of buildPopularConversionPairs(230)) {
    const loc = `https://convert.vz.gay/${pair.from}-ke-${pair.to}`;
    if (!coreUrls.some((u) => u.loc === loc)) {
      coreUrls.push({ loc, priority: '0.8', changefreq: 'weekly' });
    }
  }

  const entriesXml = coreUrls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${lastMod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entriesXml}
</urlset>
`;
}

function buildRouteFaqs(pathname: string): Array<{ question: string; answer: string }> {
  const seo = resolveDynamicSeoMeta(pathname);
  if (seo.sourceExt && seo.targetExt) {
    const srcUpper = seo.sourceExt.toUpperCase();
    const tgtUpper = seo.targetExt.toUpperCase();
    return [
      {
        question: `Bagaimana cara konversi ${srcUpper} ke ${tgtUpper} di VZ Convert?`,
        answer: `Unggah atau tarik berkas .${seo.sourceExt} ke area konversi VZ Convert (convert.vz.gay/${seo.sourceExt}-ke-${seo.targetExt}), pastikan target .${seo.targetExt} terpilih, aktifkan opsi OCR atau lanjutan bila perlu, lalu klik Konversi dan unduh hasilnya.`,
      },
      {
        question: `Apakah konversi ${srcUpper} ke ${tgtUpper} aman dan gratis?`,
        answer: `Ya. Berkas ringan diproses langsung di browser tanpa diunggah ke server, sedangkan berkas besar di awan terhapus otomatis dalam 1–3 jam dan dapat dihapus permanen seketika oleh pengguna.`,
      },
      {
        question: `Apakah VZ Convert mendukung OCR untuk berkas pindaian?`,
        answer: `Ya. VZ Convert menyediakan OCR 2-Mode (Ekstrak Teks .txt/.md dan Searchable PDF Dual-Layer/Reflowed lengkap dengan kunci PIN Anti-Copy) untuk PDF, DjVu, gambar, dan kamera RAW.`,
      },
    ];
  }

  if (pathname === '/pdf-studio') {
    return [
      {
        question: 'Fitur apa saja yang tersedia di PDF Studio & OCR VZ Convert?',
        answer:
          'PDF Studio menyediakan atur halaman, gabung (Merge), pisah (Split), kompresi ukuran, tanda tangan & stempel, anotasi, redaksi, bandingkan PDF, perbaikan berkas, PDF/A, terjemahan 2-Mode, ekspor skema .vzform ke forms.vz.gay, serta OCR 2-Mode dengan PIN Anti-Copy.',
      },
      {
        question: 'Apa perbedaan OCR Ekstrak Teks dan Searchable PDF?',
        answer:
          'OCR Ekstrak Teks menghasilkan dokumen teks polos (.txt/.md), sedangkan OCR Searchable PDF membuat berkas PDF yang bisa dicari dan disalin (pilihan Dual-Layer Sandwiched atau Reflowed Clean A4) serta dapat dikunci dengan PIN Anti-Copy.',
      },
      {
        question: 'Apakah berkas PDF saya disimpan permanen di server?',
        answer:
          'Tidak. Sebagian besar alat PDF Studio berjalan 100% lokal di browser. Jika memakai OCR awan untuk PDF pindaian besar, berkas sementara terhapus otomatis dalam 1–3 jam.',
      },
    ];
  }

  if (pathname === '/media-studio') {
    return [
      {
        question: 'Apa bedanya Media Studio Lite di convert.vz.gay dengan studio.vz.gay?',
        answer:
          'Media Studio Lite di VZ Convert (convert.vz.gay/media-studio) berfokus pada penyuntingan cepat di browser: crop foto tarik-garis, putar, upscale vektor SVG tajam, trim timeline video, dan gelombang audio. Suite multi-track penuh sedang dikembangkan di studio.vz.gay.',
      },
      {
        question: 'Bisakah saya mengirim hasil edit Media Studio Lite ke konverter 286 format?',
        answer:
          'Bisa. Setelah mengatur crop, resolusi, atau titik potong video/audio di kanvas visual, Anda dapat mengunduh langsung atau mengirimkannya ke antrean konversi VZ Convert.',
      },
    ];
  }

  return [
    {
      question: 'Apa itu VZ Convert (convert.vz.gay)?',
      answer:
        'VZ Convert adalah platform konverter file online Indonesia dalam ekosistem vz.gay (dioperasikan oleh PT Galeri Langkah Bahagia Yuwana / galbay) yang mendukung 286 format lintas 12 kategori, PDF Studio lengkap + OCR 2-Mode, dan Media Studio Lite.',
    },
    {
      question: 'Berapa lama berkas hasil konversi disimpan di server?',
      answer:
        'Konversi ringan berjalan lokal di browser (0 byte di server). Berkas cloud ringan otomatis terhapus dalam 1 jam dan media/arsip besar maksimal 3 jam, atau bisa langsung dihapus permanen kapan saja.',
    },
    {
      question: 'Apakah VZ Convert memiliki PDF Studio OCR dan editor media?',
      answer:
        'Ya. Tersedia PDF Studio lengkap dengan OCR 2-Mode (Ekstrak Teks & Searchable PDF + PIN Anti-Copy) di /pdf-studio dan Media Studio Lite di /media-studio (dengan studio penuh yang sedang dikembangkan di studio.vz.gay).',
    },
  ];
}

export function buildRouteJsonLd(pathname: string, baseUrl = 'https://convert.vz.gay'): string {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath.startsWith('/s/') || cleanPath === '/jobs') {
    return '';
  }

  const seo = resolveDynamicSeoMeta(cleanPath);
  const canonicalUrl = `${baseUrl}${seo.canonicalPath === '/' ? '/' : seo.canonicalPath}`;
  const faqs = buildRouteFaqs(cleanPath);

  const breadcrumbs: Array<{ name: string; item: string }> = [
    { name: 'Ekosistem vz.gay', item: 'https://vz.gay/' },
    { name: 'VZ Convert', item: `${baseUrl}/` },
  ];

  if (seo.categoryId) {
    const catMeta = FORMAT_CATEGORIES.find((c) => c.id === seo.categoryId);
    breadcrumbs.push({ name: 'Direktori Format', item: `${baseUrl}/formats` });
    if (catMeta) {
      breadcrumbs.push({ name: catMeta.label.id, item: canonicalUrl });
    }
  } else if (seo.sourceExt && seo.targetExt) {
    breadcrumbs.push({ name: 'Direktori Format', item: `${baseUrl}/formats` });
    breadcrumbs.push({
      name: `${seo.sourceExt.toUpperCase()} ke ${seo.targetExt.toUpperCase()}`,
      item: canonicalUrl,
    });
  } else if (cleanPath !== '/') {
    breadcrumbs.push({ name: seo.h1, item: canonicalUrl });
  }

  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'Organization',
      '@id': 'https://vz.gay/#organization',
      name: 'PT Galeri Langkah Bahagia Yuwana (galbay)',
      alternateName: ['galbay', 'VZ Ecosystem', 'vz.gay'],
      url: 'https://vz.gay',
      logo: `${baseUrl}/favicon.svg`,
      contactPoint: [
        {
          '@type': 'ContactPoint',
          email: LEGAL_CONTACTS.privacy,
          contactType: 'data protection officer',
          availableLanguage: ['Indonesian', 'English'],
        },
        {
          '@type': 'ContactPoint',
          email: LEGAL_CONTACTS.legal,
          contactType: 'legal',
          availableLanguage: ['Indonesian', 'English'],
        },
        {
          '@type': 'ContactPoint',
          email: LEGAL_CONTACTS.abuse,
          contactType: 'abuse and security',
          availableLanguage: ['Indonesian', 'English'],
        },
      ],
      sameAs: [
        'https://vz.gay',
        'https://shares.vz.gay',
        'https://studio.vz.gay',
        'https://desk.vz.gay',
        'https://forms.vz.gay',
        'https://builder.vz.gay',
        'https://accounts.vz.gay',
        'https://library.vz.gay',
        'https://files.vz.gay',
        'https://data.vz.gay',
        'https://work.vz.gay',
      ],
    },
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}/#website`,
      url: `${baseUrl}/`,
      name: 'VZ Convert — Konverter File Online, PDF Studio & OCR',
      alternateName: ['convert.vz.gay', 'VZ Convert Indonesia'],
      inLanguage: ['id-ID', 'en-US'],
      publisher: { '@id': 'https://vz.gay/#organization' },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${baseUrl}/formats?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
      description: seo.description,
    },
    {
      '@type': ['WebApplication', 'SoftwareApplication'],
      '@id': `${baseUrl}/#app`,
      name: 'VZ Convert',
      alternateName: 'Konverter File Online VZ Convert',
      url: `${baseUrl}/`,
      image: seo.ogImageUrl,
      softwareVersion: APP_VERSION,
      applicationCategory: 'UtilitiesApplication',
      applicationSubCategory: 'File Converter, PDF Studio, OCR Searchable PDF, Media Studio Lite',
      operatingSystem: 'Web Browser (Windows, macOS, Linux, Android, iOS)',
      inLanguage: ['id-ID', 'en-US'],
      creator: { '@id': 'https://vz.gay/#organization' },
      knowsAbout: [
        'Konverter File Online Indonesia',
        'VZ Convert',
        'PDF Studio Online',
        'OCR Searchable PDF',
        'Media Studio Lite',
        'Konversi DOCX ke PDF',
        'Ekstrak RAR ke ZIP',
        'Konversi CorelDRAW CDR ke SVG',
        'Konversi CAD DWG ke DXF',
        'Konversi Video MP4 WEBM 3GP',
      ],
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'IDR',
        description: 'Gratis untuk pengguna publik dan pemegang Akun VZ (myaccount.vz.gay).',
      },
      featureList: [
        '286 ekstensi berkas lintas 12 kategori (Dokumen, Adobe & Corel, Gambar & Kamera RAW, Video, Audio, Spreadsheet, Slide, E-book, Arsip, Vektor, CAD, Fon & Paket VZ .vz*)',
        'PDF Studio Lengkap (Organize, Merge, Split, Compress, Sign, Annotate, Redact, Compare, Repair, Translate 2-Mode & VZ Forms)',
        'OCR 2-Mode: Ekstrak Teks (.txt/.md) dan Searchable PDF (Dual-Layer & Reflowed A4) + Kunci PIN Anti-Copy',
        'Media Studio Lite: Crop foto, upscale SVG vektor tajam, trim video dan gelombang audio di browser (studio penuh dikembangkan di studio.vz.gay)',
        'Pemrosesan lokal browser untuk berkas ringan dan auto-hapus otomatis 1–3 jam dengan opsi Hapus Permanen instan',
      ],
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${canonicalUrl}#breadcrumbs`,
      itemListElement: breadcrumbs.map((crumb, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: crumb.name,
        item: crumb.item,
      })),
    },
    {
      '@type': 'FAQPage',
      '@id': `${canonicalUrl}#faq`,
      mainEntity: faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    },
  ];

  if (seo.sourceExt && seo.targetExt) {
    graph.push({
      '@type': 'HowTo',
      '@id': `${canonicalUrl}#howto`,
      name: seo.h1,
      description: seo.description,
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: `Unggah berkas .${seo.sourceExt.toUpperCase()}`,
          text: `Pilih atau seret berkas .${seo.sourceExt} dari perangkat atau tempel tautan URL di VZ Convert.`,
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: `Pilih format tujuan .${seo.targetExt.toUpperCase()} & opsi konversi`,
          text: `Pastikan target .${seo.targetExt} aktif, sesuaikan opsi kualitas, resolusi, atau OCR 2-Mode jika diperlukan.`,
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'Konversi & unduh hasil',
          text: `Klik tombol Konversi untuk memproses di browser atau awan lalu unduh berkas .${seo.targetExt} Anda.`,
        },
      ],
    });
  } else if (cleanPath === '/formats' || cleanPath === '/katalog-format' || seo.categoryId) {
    const items = seo.categoryId
      ? ALL_FORMATS.filter((f) => f.category === seo.categoryId).map((f, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: f.label,
          url: `${baseUrl}/${f.ext}-ke-${getSupportedTargets(f.ext)[0] || 'pdf'}`,
        }))
      : FORMAT_CATEGORIES.map((cat, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: `${cat.label.id} (${cat.label.en})`,
          url: `${baseUrl}/formats/${getCategorySeoSlug(cat.id)}`,
        }));

    graph.push({
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl}#collection`,
      name: seo.h1,
      description: seo.description,
      url: canonicalUrl,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: items.length,
        itemListElement: items.slice(0, 80),
      },
    });
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(
    /<\/script/gi,
    '<\\/script'
  );
}

export function buildEdgeSemanticSsrHtml(pathname: string): string {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath.startsWith('/s/') || cleanPath === '/jobs') {
    return '';
  }

  const seo = resolveDynamicSeoMeta(cleanPath);
  const faqs = buildRouteFaqs(cleanPath);
  const totalFormats = ALL_FORMATS.length;
  const popularPairs = buildPopularConversionPairs(24);

  const navLinks = [
    { href: '/', label: 'Konverter 286 Format' },
    { href: '/formats', label: 'Direktori Format' },
    { href: '/pdf-studio', label: 'PDF Studio & OCR' },
    { href: '/media-studio', label: 'Media Studio Lite' },
    { href: '/vz-package', label: 'Paket .vz*' },
    { href: '/api-docs', label: 'API v1' },
    { href: '/changelog', label: 'Changelog' },
    { href: '/legal', label: 'Privasi & Legal' },
  ];

  let mainSectionHtml = '';

  if (seo.categoryId) {
    const catMeta = FORMAT_CATEGORIES.find((c) => c.id === seo.categoryId);
    const catFormats = ALL_FORMATS.filter((f) => f.category === seo.categoryId);
    const formatLinksHtml = catFormats
      .map((fmt) => {
        const targets = getSupportedTargets(fmt.ext).slice(0, 4);
        const pairLinks = targets
          .map(
            (tgt) =>
              `<a href="/${escapeHtml(fmt.ext)}-ke-${escapeHtml(tgt)}" class="underline text-blue-600 dark:text-blue-400 mr-2">${escapeHtml(fmt.ext.toUpperCase())} ke ${escapeHtml(tgt.toUpperCase())}</a>`
          )
          .join(' ');
        return `<li class="p-3 rounded-lg border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C]">
          <div class="font-semibold text-sm">${escapeHtml(fmt.label)}</div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mt-0.5">${escapeHtml(fmt.description.id)}</p>
          <div class="text-xs mt-1.5">${pairLinks}</div>
        </li>`;
      })
      .join('');

    mainSectionHtml = `<section class="space-y-4">
      <h2 class="text-lg font-bold">Daftar ${catFormats.length} Format ${escapeHtml(catMeta?.label.id || '')}</h2>
      <ul class="grid grid-cols-1 md:grid-cols-2 gap-3">${formatLinksHtml}</ul>
    </section>`;
  } else if (cleanPath === '/formats' || cleanPath === '/katalog-format') {
    const catCardsHtml = FORMAT_CATEGORIES.map((cat) => {
      const slug = getCategorySeoSlug(cat.id);
      const count = ALL_FORMATS.filter((f) => f.category === cat.id).length;
      const samplePairs = cat.commonConversions
        .map(
          (p) =>
            `<a href="/${escapeHtml(p.from)}-ke-${escapeHtml(p.to)}" class="text-xs underline text-blue-600 dark:text-blue-400 mr-2">${escapeHtml(p.from.toUpperCase())} ke ${escapeHtml(p.to.toUpperCase())}</a>`
        )
        .join('');
      return `<article class="p-4 rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-1.5">
        <h2 class="font-bold text-base"><a href="/formats/${escapeHtml(slug)}" class="hover:underline">${escapeHtml(cat.label.id)} (${count} format)</a></h2>
        <p class="text-xs text-slate-600 dark:text-slate-400">${escapeHtml(cat.summary.id)}</p>
        <div>${samplePairs}</div>
      </article>`;
    }).join('');

    mainSectionHtml = `<section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">${catCardsHtml}</section>`;
  } else if (seo.sourceExt && seo.targetExt) {
    const srcSpec = getFormatSpec(seo.sourceExt);
    const tgtSpec = getFormatSpec(seo.targetExt);
    const altTargets = getSupportedTargets(seo.sourceExt)
      .filter((t) => t !== seo.targetExt)
      .slice(0, 8);
    const altLinksHtml = altTargets
      .map(
        (t) =>
          `<a href="/${escapeHtml(seo.sourceExt!)}-ke-${escapeHtml(t)}" class="px-2.5 py-1 rounded border border-slate-200 dark:border-[#232732] text-xs font-mono">${escapeHtml(seo.sourceExt!.toUpperCase())} ke ${escapeHtml(t.toUpperCase())}</a>`
      )
      .join(' ');

    mainSectionHtml = `<section class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <article class="p-4 rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-2">
        <h2 class="font-bold text-base">Tentang Konversi ${escapeHtml(seo.sourceExt.toUpperCase())} ke ${escapeHtml(seo.targetExt.toUpperCase())}</h2>
        <p class="text-xs text-slate-600 dark:text-slate-400">Sumber: <strong>${escapeHtml(srcSpec?.label || seo.sourceExt)}</strong> — ${escapeHtml(srcSpec?.description.id || '')}.</p>
        <p class="text-xs text-slate-600 dark:text-slate-400">Tujuan: <strong>${escapeHtml(tgtSpec?.label || seo.targetExt)}</strong> — ${escapeHtml(tgtSpec?.description.id || '')}.</p>
        <p class="text-xs text-slate-600 dark:text-slate-400">Privasi terjaga: berkas ringan diproses langsung di browser, sedangkan berkas besar dihapus otomatis maksimal 1–3 jam.</p>
      </article>
      <article class="p-4 rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-2">
        <h2 class="font-bold text-base">Pasangan Konversi Terkait</h2>
        <div class="flex flex-wrap gap-1.5">${altLinksHtml}</div>
      </article>
    </section>`;
  } else {
    const categoryLinksHtml = FORMAT_CATEGORIES.map((cat) => {
      const slug = getCategorySeoSlug(cat.id);
      const count = ALL_FORMATS.filter((f) => f.category === cat.id).length;
      return `<a href="/formats/${escapeHtml(slug)}" class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] text-xs font-medium">${escapeHtml(cat.label.id)} (${count})</a>`;
    }).join(' ');

    const pairLinksHtml = popularPairs
      .map(
        (pair) =>
          `<a href="/${escapeHtml(pair.from)}-ke-${escapeHtml(pair.to)}" class="px-2.5 py-1 rounded border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] text-xs font-mono">${escapeHtml(pair.from.toUpperCase())} → ${escapeHtml(pair.to.toUpperCase())}</a>`
      )
      .join(' ');

    mainSectionHtml = `<section class="space-y-4">
      <div class="p-4 rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-2">
        <h2 class="font-bold text-base">Konverter File Online Indonesia · PDF Studio + OCR &amp; Media Studio Lite</h2>
        <p class="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          VZ Convert (convert.vz.gay) adalah konverter file online multi-ekstensi gratis yang mendukung ${totalFormats} format lintas 12 kategori,
          dilengkapi PDF Studio &amp; OCR 2-Mode (Ekstrak Teks dan Searchable PDF dengan kunci PIN Anti-Copy), serta Media Studio Lite
          untuk crop foto, upscale vektor SVG, trim video, dan gelombang audio (versi studio penuh sedang dikembangkan di
          <a href="https://studio.vz.gay" class="underline text-blue-600 dark:text-blue-400">studio.vz.gay</a>).
        </p>
      </div>
      <div class="space-y-2">
        <h2 class="font-bold text-sm uppercase tracking-wider text-slate-500">12 Kategori Direktori Format</h2>
        <div class="flex flex-wrap gap-2">${categoryLinksHtml}</div>
      </div>
      <div class="space-y-2">
        <h2 class="font-bold text-sm uppercase tracking-wider text-slate-500">Konversi Format Populer</h2>
        <div class="flex flex-wrap gap-1.5">${pairLinksHtml}</div>
      </div>
    </section>`;
  }

  const faqHtml = faqs
    .map(
      (f) => `<article class="p-4 rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-1">
        <h3 class="font-semibold text-sm">${escapeHtml(f.question)}</h3>
        <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">${escapeHtml(f.answer)}</p>
      </article>`
    )
    .join('');

  const navHtml = navLinks
    .map(
      (n) =>
        `<a href="${escapeHtml(n.href)}" class="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline">${escapeHtml(n.label)}</a>`
    )
    .join(' ');

  return `<div data-edge-seo="1" class="min-h-screen bg-[#FAFAFA] dark:bg-[#0B0D11] text-slate-900 dark:text-slate-100">
  <header class="border-b border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C]">
    <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
      <a href="/" class="font-bold text-sm">VZ Convert · convert.vz.gay</a>
      <nav aria-label="Navigasi Utama" class="flex flex-wrap items-center gap-3">${navHtml}</nav>
    </div>
  </header>
  <main class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
    <nav aria-label="Breadcrumb" class="text-xs text-slate-500">
      <a href="https://vz.gay" class="hover:underline">Ekosistem vz.gay</a> /
      <a href="/" class="hover:underline">VZ Convert</a>
      ${cleanPath !== '/' ? ` / <span>${escapeHtml(seo.h1)}</span>` : ''}
    </nav>
    <section class="space-y-2">
      <h1 class="text-2xl sm:text-3xl font-bold tracking-tight">${escapeHtml(seo.h1)}</h1>
      <p class="text-sm text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">${escapeHtml(seo.subtitle)}</p>
    </section>
    ${mainSectionHtml}
    <section aria-label="Pertanyaan Umum (FAQ)" class="space-y-3">
      <h2 class="font-bold text-base">Pertanyaan Umum (FAQ)</h2>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">${faqHtml}</div>
    </section>
  </main>
  <footer class="border-t border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] py-6">
    <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
      <span>VZ Convert (${escapeHtml(APP_VERSION)}) · PT Galeri Langkah Bahagia Yuwana ("galbay") · Republik Indonesia</span>
      <div class="flex flex-wrap gap-3">
        <a href="/formats" class="hover:underline">Direktori 286 Format</a>
        <a href="/pdf-studio" class="hover:underline">PDF Studio &amp; OCR</a>
        <a href="/media-studio" class="hover:underline">Media Studio Lite</a>
        <a href="https://shares.vz.gay" class="hover:underline">VZ Shares</a>
        <a href="https://studio.vz.gay" class="hover:underline">VZ Studio</a>
        <a href="/sitemap.xml" class="hover:underline">Sitemap</a>
        <a href="/llms.txt" class="hover:underline">llms.txt</a>
      </div>
    </div>
  </footer>
</div>`;
}

