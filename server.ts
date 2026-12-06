/**
 * VZ Convert (convert.vz.gay) — Local Development & Node.js Express Server.
 * Mirrors the exact REST v1 API surface, dynamic SEO HTML injection, Galbay SSO verification,
 * and 3-Tier conversion routing implemented in `/cloudflare/worker-convert.ts` for Cloudflare Workers Paid.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  ALL_FORMATS,
  FORMAT_CATEGORIES,
  getFormatSpec,
  normalizeExtension,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
} from './src/data/formats';
import type {
  EcosystemSourceApp,
  OcrLanguageCode,
  ServerConversionJob,
  SystemCapabilitiesResponse,
} from './src/types/converter';
import {
  buildSafeTempR2OutputKey,
  isAllowedVzOrigin,
  sanitizeR2ObjectKey,
  timingSafeStringEqual,
  validateConfiguredMediaWorkerUrl,
  verifyAdminAccess,
  verifyGalbayBearerToken,
  verifyHmacSha256Hex,
} from './src/utils/auth0Verify';
import { convertTabularData } from './src/utils/tabularEngine';
import { markdownToStandaloneHtml, markdownToPlainText } from './src/utils/documentEngine';
import { resolveQuotaPolicy, validateFileAgainstQuota } from './src/utils/quotaConfig';
import {
  buildFfmpegRoutingSnapshot,
  createInitialRouterState,
  DEFAULT_FFMPEG_CIRCUIT_COOLDOWN_SEC,
  DEFAULT_FFMPEG_REQUEST_TIMEOUT_MS,
  executeWithHybridFfmpegFailover,
  isValidFfmpegRoutingMode,
  parseFfmpegRoutingMode,
  parsePositiveInt,
  resetFfmpegCircuitBreaker,
} from './src/utils/ffmpegRouter';
import type { FfmpegEngineTarget } from './src/types/converter';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const TEMP_RETENTION_SECONDS = Math.max(
  300,
  Number(process.env.TEMP_RETENTION_SECONDS || 10_800)
); // Strict 3-hour (180-minute) server R2 file retention
const TEMP_FILE_RETENTION_MS = TEMP_RETENTION_SECONDS * 1000;
const ffmpegRouterState = createInitialRouterState();

function getAdminEmailsConfig(): string {
  return process.env.ADMIN_EMAILS || '';
}

function getFfmpegRouterEnvConfig() {
  const defaultMode = parseFfmpegRoutingMode(process.env.FFMPEG_ROUTING_MODE);
  const cooldownSeconds = parsePositiveInt(
    process.env.FFMPEG_CIRCUIT_COOLDOWN_SECONDS,
    DEFAULT_FFMPEG_CIRCUIT_COOLDOWN_SEC,
    30,
    3600
  );
  const requestTimeoutMs = parsePositiveInt(
    process.env.FFMPEG_REQUEST_TIMEOUT_MS,
    DEFAULT_FFMPEG_REQUEST_TIMEOUT_MS,
    1000,
    120_000
  );
  const mediaUrl = validateConfiguredMediaWorkerUrl(process.env.MEDIA_WORKER_URL, !IS_PROD);
  const azureConfigured = Boolean(mediaUrl && process.env.MEDIA_WORKER_SECRET);
  // Cloudflare MediaFfmpegContainer is always bound natively in wrangler.toml (available in dev simulation & CF prod)
  const cfConfigured = true;
  return {
    defaultMode,
    cooldownSeconds,
    requestTimeoutMs,
    mediaUrl,
    azureConfigured,
    cfConfigured,
  };
}
const ALLOWED_SOURCE_APPS: EcosystemSourceApp[] = [
  'portal',
  'vz-desk',
  'vz-builder',
  'vz-work',
  'vz-files',
];

const ALLOWED_OCR_LANGS: ReadonlySet<OcrLanguageCode> = new Set([
  'ind+eng',
  'ind',
  'eng',
  'jpn',
  'ara',
  'chi_sim',
]);

function redactGuestJob(job: ServerConversionJob): ServerConversionJob {
  return {
    ...job,
    actorEmail: null,
    r2InputKey: null,
    r2OutputKey: null,
  };
}

function canActorAccessJob(
  job: ServerConversionJob,
  actorEmail: string | null,
  isAuthenticated: boolean,
  isAdmin: boolean
): boolean {
  if (isAdmin) return true;
  if (isAuthenticated && actorEmail) {
    return Boolean(job.actorEmail && job.actorEmail.toLowerCase() === actorEmail.toLowerCase());
  }
  return job.actorEmail === null && job.sourceApp === 'portal';
}

// In-memory job store mirroring D1 `conversion_jobs` table during local/preview runtime
const jobsStore: ServerConversionJob[] = [
  {
    id: 'vzc_seed_desk01',
    sourceApp: 'vz-desk',
    actorEmail: 'studio@vz.gay',
    inputFileName: 'laporan-tahunan-2026.vzdoc',
    sourceFormat: 'vzdoc',
    targetFormat: 'pdf',
    inputBytes: 428_160,
    outputBytes: 612_400,
    executionTier: 'cf_container',
    status: 'completed',
    ocrEnabled: false,
    ocrLanguage: null,
    r2InputKey: 'desk/exports/laporan-tahunan-2026.vzdoc',
    r2OutputKey: 'temp/vzc_seed_desk01/laporan-tahunan-2026.pdf',
    durationMs: 1420,
    notes: 'Service Binding RPC (ConverterRPC) · LibreOffice Container · Auto-hapus server 3 jam',
    expiresAt: new Date(Date.now() + 132 * 60_000).toISOString(),
    createdAt: new Date(Date.now() - 48 * 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 47 * 60_000).toISOString(),
  },
  {
    id: 'vzc_seed_bldr02',
    sourceApp: 'vz-builder',
    actorEmail: 'merchant@business.vz.gay',
    inputFileName: 'katalog-produk-q4.xlsx',
    sourceFormat: 'xlsx',
    targetFormat: 'json',
    inputBytes: 184_320,
    outputBytes: 96_210,
    executionTier: 'cf_worker',
    status: 'completed',
    r2InputKey: 'builder/catalogs/katalog-produk-q4.xlsx',
    r2OutputKey: 'temp/vzc_seed_bldr02/katalog-produk-q4.json',
    durationMs: 64,
    notes: 'Next.js Route Handler Proxy · Shared R2 (vzbuilder-media)',
    createdAt: new Date(Date.now() - 25 * 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 25 * 60_000).toISOString(),
  },
  {
    id: 'vzc_seed_work03',
    sourceApp: 'vz-work',
    actorEmail: 'hr-ops@work.vz.gay',
    inputFileName: 'rekap-kehadiran-divisi.csv',
    sourceFormat: 'csv',
    targetFormat: 'xlsx',
    inputBytes: 52_400,
    outputBytes: 41_890,
    executionTier: 'browser_edge',
    status: 'completed',
    r2InputKey: null,
    r2OutputKey: null,
    durationMs: 38,
    notes: 'REST API v1 Contract Preview · Siap integrasi Angular work.vz.gay',
    createdAt: new Date(Date.now() - 9 * 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 9 * 60_000).toISOString(),
  },
];

interface AbuseReportRecord {
  id: string;
  category: string;
  reporterEmail: string;
  referenceUrl: string;
  details: string;
  createdAt: string;
}

const abuseReports: AbuseReportRecord[] = [];

// Simple sliding-window rate limiter for API mutations
const rateBucket = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests = 60, windowMs = 60_000): boolean {
  const now = Date.now();
  const current = rateBucket.get(key);
  if (!current || now > current.resetAt) {
    rateBucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= maxRequests) {
    return false;
  }
  current.count += 1;
  return true;
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectDynamicSeoIntoHtml(html: string, pathname: string): string {
  const seo = resolveDynamicSeoMeta(pathname);
  const titleSafe = escapeHtmlAttr(seo.title);
  const descSafe = escapeHtmlAttr(seo.description);
  const canonicalUrl = `https://convert.vz.gay${seo.canonicalPath === '/' ? '/' : seo.canonicalPath}`;

  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${titleSafe}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${descSafe}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${titleSafe}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${descSafe}" />`
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${canonicalUrl}" />`
    )
    .replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${canonicalUrl}" />`
    );
}

function purgeExpiredTempReferences() {
  const now = Date.now();
  for (const job of jobsStore) {
    if (job.expiresAt && job.r2OutputKey && new Date(job.expiresAt).getTime() <= now) {
      job.r2OutputKey = null;
      job.notes = `${job.notes ? `${job.notes} · ` : ''}Berkas sementara otomatis dihapus (retensi ${Math.round(TEMP_RETENTION_SECONDS / 3600)} jam selesai).`;
    }
  }
}

function buildCapabilities(): SystemCapabilitiesResponse {
  const mediaWorkerUrl = validateConfiguredMediaWorkerUrl(process.env.MEDIA_WORKER_URL, !IS_PROD);
  return {
    service: 'vz-converter',
    domain: 'convert.vz.gay',
    version: 'v0.2.0-dev',
    runtime: 'node-express-dev',
    retentionMinutes: Math.round(TEMP_RETENTION_SECONDS / 60),
    totalFormats: ALL_FORMATS.length,
    totalCategories: FORMAT_CATEGORIES.length,
    tiers: {
      tier1EdgeWasm: {
        enabled: true,
        maxInputMb: 25,
        cpuLimitSec: 30,
      },
      tier2CfContainer: {
        enabled: true,
        engines: ['LibreOffice + Liberation/Noto/Carlito Fonts', 'ImageMagick / libvips', 'Poppler PDF', 'Calibre E-book', '7-Zip / Archive'],
        ocrEngines: ['Tesseract OCR (ind+eng)', 'OCRmyPDF Searchable Layer'],
        configured: Boolean(process.env.CF_CONTAINER_BRIDGE_URL),
      },
      tier3MediaWorker: {
        enabled: true,
        configured: Boolean(mediaWorkerUrl),
        provider: mediaWorkerUrl ? `External HTTP Worker (${mediaWorkerUrl.hostname})` : 'Optional Azure Edu Container Apps / Portable VPS (MEDIA_WORKER_URL)',
      },
      optionalCloudConvertApi: {
        configured: Boolean(process.env.CLOUDCONVERT_API_KEY),
        freeCreditsPerDay: 10,
        paidStartUsd: 9,
      },
    },
    bindings: {
      d1: true,
      r2: true,
      kv: true,
      queues: true,
      durableObjects: true,
      cronRetentionCleanup: `*/15 * * * * (auto-purge R2 temp > ${Math.round(TEMP_RETENTION_SECONDS / 60)}m)`,
      serviceBindings: ['ConverterRPC (desk.vz.gay)', 'VZ_CONVERT_SERVICE (builder.vz.gay)', 'REST v1 (work.vz.gay)'],
    },
    auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
    auth0Configured: Boolean(process.env.AUTH0_CLIENT_ID),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Format body JSON tidak valid.' });
      return;
    }
    next(err);
  });

  // Security headers & strict *.vz.gay CORS policy
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const origin = req.headers.origin;
    if (origin && isAllowedVzOrigin(origin, !IS_PROD)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-VZ-Source-App, X-VZ-Signature, X-VZ-Admin-Secret, X-VZ-FFmpeg-Mode'
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // ── Health & Capabilities ──────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'vz-converter',
      domain: 'convert.vz.gay',
      version: 'v0.2.0-dev',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/capabilities', (_req, res) => {
    res.json(buildCapabilities());
  });

  // ── Galbay SSO Session Check ───────────────────────────────────────────
  app.get('/api/auth/session', async (req, res) => {
    const user = await verifyGalbayBearerToken(req.headers.authorization, {
      auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
      auth0Audience: process.env.AUTH0_AUDIENCE,
      adminEmails: getAdminEmailsConfig(),
      allowLocalDevFallback: !IS_PROD,
    });
    res.json({
      ...user,
      auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
      ssoLoginUrl: `https://${process.env.AUTH0_DOMAIN || 'accounts.vz.gay'}/authorize`,
    });
  });

  // ── Admin-Only Hybrid FFmpeg Routing & Circuit Breaker Controls ────────
  const requireAdminGuard = async (req: express.Request, res: express.Response) => {
    const check = await verifyAdminAccess({
      authHeader: req.headers.authorization,
      adminSecretHeader:
        typeof req.headers['x-vz-admin-secret'] === 'string' ? req.headers['x-vz-admin-secret'] : null,
      expectedEcosystemSecret: process.env.VZ_ECOSYSTEM_SHARED_SECRET,
      authOptions: {
        auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
        auth0Audience: process.env.AUTH0_AUDIENCE,
        adminEmails: getAdminEmailsConfig(),
        allowLocalDevFallback: !IS_PROD,
      },
    });
    if (!check.authorized) {
      res.status(403).json({
        error:
          'Akses ditolak (403). Pengaturan routing FFmpeg hanya dapat diakses oleh Operator Admin di allowlist ADMIN_EMAILS atau header X-VZ-Admin-Secret (akun Galbay SSO publik bukan admin).',
      });
      return null;
    }
    return check;
  };

  app.get('/api/v1/admin/ffmpeg-routing', async (req, res) => {
    const admin = await requireAdminGuard(req, res);
    if (!admin) return;
    const cfg = getFfmpegRouterEnvConfig();
    const snapshot = buildFfmpegRoutingSnapshot({
      state: ffmpegRouterState,
      defaultMode: cfg.defaultMode,
      source: ffmpegRouterState.overrideMode ? 'runtime_override' : 'env_default',
      cooldownSeconds: cfg.cooldownSeconds,
      requestTimeoutMs: cfg.requestTimeoutMs,
      cfConfigured: cfg.cfConfigured,
      azureConfigured: cfg.azureConfigured,
      azureHost: cfg.mediaUrl ? cfg.mediaUrl.hostname : null,
    });
    res.json({ ok: true, actor: admin.actor, routing: snapshot });
  });

  app.put('/api/v1/admin/ffmpeg-routing', async (req, res) => {
    const admin = await requireAdminGuard(req, res);
    if (!admin) return;
    const body = req.body as { mode?: unknown };
    if (!isValidFfmpegRoutingMode(body.mode)) {
      res.status(400).json({
        error:
          'Mode routing tidak valid. Pilih: cf_primary_azure_fallback, azure_primary_cf_fallback, auto_rotate_hybrid, cf_only, atau azure_only.',
      });
      return;
    }
    ffmpegRouterState.overrideMode = body.mode;
    const cfg = getFfmpegRouterEnvConfig();
    const snapshot = buildFfmpegRoutingSnapshot({
      state: ffmpegRouterState,
      defaultMode: cfg.defaultMode,
      source: 'runtime_override',
      cooldownSeconds: cfg.cooldownSeconds,
      requestTimeoutMs: cfg.requestTimeoutMs,
      cfConfigured: cfg.cfConfigured,
      azureConfigured: cfg.azureConfigured,
      azureHost: cfg.mediaUrl ? cfg.mediaUrl.hostname : null,
    });
    res.json({ ok: true, actor: admin.actor, routing: snapshot });
  });

  app.post('/api/v1/admin/ffmpeg-routing/reset', async (req, res) => {
    const admin = await requireAdminGuard(req, res);
    if (!admin) return;
    const body = (req.body || {}) as { target?: FfmpegEngineTarget | 'all' };
    const target =
      body.target === 'cf_container' || body.target === 'azure_worker' ? body.target : 'all';
    resetFfmpegCircuitBreaker(ffmpegRouterState, target);
    const cfg = getFfmpegRouterEnvConfig();
    const snapshot = buildFfmpegRoutingSnapshot({
      state: ffmpegRouterState,
      defaultMode: cfg.defaultMode,
      source: ffmpegRouterState.overrideMode ? 'runtime_override' : 'env_default',
      cooldownSeconds: cfg.cooldownSeconds,
      requestTimeoutMs: cfg.requestTimeoutMs,
      cfConfigured: cfg.cfConfigured,
      azureConfigured: cfg.azureConfigured,
      azureHost: cfg.mediaUrl ? cfg.mediaUrl.hostname : null,
    });
    res.json({ ok: true, actor: admin.actor, routing: snapshot });
  });

  app.post('/api/v1/admin/ffmpeg-routing/simulate-failover', async (req, res) => {
    const admin = await requireAdminGuard(req, res);
    if (!admin) return;
    const body = (req.body || {}) as { failEngine?: FfmpegEngineTarget };
    const cfg = getFfmpegRouterEnvConfig();
    const activeMode = ffmpegRouterState.overrideMode ?? cfg.defaultMode;
    const failEngine: FfmpegEngineTarget =
      body.failEngine === 'azure_worker' ? 'azure_worker' : 'cf_container';

    const outcome = await executeWithHybridFfmpegFailover({
      state: ffmpegRouterState,
      mode: activeMode,
      cfConfigured: true,
      azureConfigured: true, // Dry-run simulation tests both targets even before Azure secret is bound
      cooldownSeconds: cfg.cooldownSeconds,
      simulated: true,
      executor: async (engine) => {
        if (engine === failEngine) {
          throw new Error(`Simulasi timeout/kendala pada ${engine}`);
        }
        return { handledBy: engine };
      },
    });

    const snapshot = buildFfmpegRoutingSnapshot({
      state: ffmpegRouterState,
      defaultMode: cfg.defaultMode,
      source: ffmpegRouterState.overrideMode ? 'runtime_override' : 'env_default',
      cooldownSeconds: cfg.cooldownSeconds,
      requestTimeoutMs: cfg.requestTimeoutMs,
      cfConfigured: cfg.cfConfigured,
      azureConfigured: cfg.azureConfigured,
      azureHost: cfg.mediaUrl ? cfg.mediaUrl.hostname : null,
    });
    res.json({
      ok: outcome.ok,
      actor: admin.actor,
      outcome,
      routing: snapshot,
    });
  });

  const resolveRequestActor = async (req: express.Request) =>
    verifyAdminAccess({
      authHeader: req.headers.authorization,
      adminSecretHeader:
        typeof req.headers['x-vz-admin-secret'] === 'string' ? req.headers['x-vz-admin-secret'] : null,
      expectedEcosystemSecret: process.env.VZ_ECOSYSTEM_SHARED_SECRET,
      authOptions: {
        auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
        auth0Audience: process.env.AUTH0_AUDIENCE,
        adminEmails: getAdminEmailsConfig(),
        allowLocalDevFallback: !IS_PROD,
      },
    });

  // ── List & Inspect Conversion Jobs (Strict Per-User Scoping) ───────────
  app.get('/api/v1/convert/jobs', async (req, res) => {
    purgeExpiredTempReferences();
    const actor = await resolveRequestActor(req);
    const session = actor.user;

    const sourceFilter = typeof req.query.sourceApp === 'string' ? req.query.sourceApp.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const queryText = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    let filtered = jobsStore.filter((j) =>
      canActorAccessJob(j, session.email, session.isAuthenticated, actor.authorized)
    );
    if (!actor.authorized && !session.isAuthenticated) {
      filtered = filtered.map(redactGuestJob);
    }

    if (sourceFilter && sourceFilter !== 'all') {
      filtered = filtered.filter((j) => j.sourceApp === sourceFilter);
    }
    if (statusFilter && statusFilter !== 'all') {
      filtered = filtered.filter((j) => j.status === statusFilter);
    }
    if (queryText) {
      filtered = filtered.filter(
        (j) =>
          j.inputFileName.toLowerCase().includes(queryText) ||
          j.sourceFormat.toLowerCase().includes(queryText) ||
          j.targetFormat.toLowerCase().includes(queryText) ||
          j.id.toLowerCase().includes(queryText)
      );
    }

    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({
      jobs: filtered.slice(0, 100),
      total: filtered.length,
    });
  });

  app.get('/api/v1/convert/jobs/:id', async (req, res) => {
    const job = jobsStore.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job konversi tidak ditemukan.' });
      return;
    }
    const actor = await resolveRequestActor(req);
    const session = actor.user;
    if (!canActorAccessJob(job, session.email, session.isAuthenticated, actor.authorized)) {
      res.status(403).json({ error: 'Akses ditolak (403). Job ini milik pengguna lain.' });
      return;
    }
    res.json({ job: !actor.authorized && !session.isAuthenticated ? redactGuestJob(job) : job });
  });

  // ── Record Client-Side Local Conversion Telemetry (Metadata Only, No File Stored) ──
  app.post('/api/v1/convert/record', async (req, res) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`record:${clientIp}`, 120, 60_000)) {
      res.status(429).json({ error: 'Batas permintaan tercapai. Coba lagi sebentar.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const inputFileName = String(body.inputFileName || '').trim().slice(0, 180);
    const sourceFormat = normalizeExtension(String(body.sourceFormat || ''));
    const targetFormat = normalizeExtension(String(body.targetFormat || ''));
    const inputBytes = Math.max(0, Math.min(Number(body.inputBytes || 0), 2 * 1024 * 1024 * 1024));
    const outputBytes = Math.max(0, Math.min(Number(body.outputBytes || 0), 2 * 1024 * 1024 * 1024));
    const durationMs = Math.max(1, Math.min(Number(body.durationMs || 1), 600_000));

    if (!inputFileName || !sourceFormat || !targetFormat) {
      res.status(400).json({ error: 'Parameter inputFileName, sourceFormat, dan targetFormat wajib diisi.' });
      return;
    }

    const session = await verifyGalbayBearerToken(req.headers.authorization, {
      auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
      auth0Audience: process.env.AUTH0_AUDIENCE,
      adminEmails: getAdminEmailsConfig(),
      allowLocalDevFallback: !IS_PROD,
    });

    const sourceAppRaw = String(body.sourceApp || 'portal') as EcosystemSourceApp;
    const sourceApp: EcosystemSourceApp = ALLOWED_SOURCE_APPS.includes(sourceAppRaw) ? sourceAppRaw : 'portal';

    const now = new Date().toISOString();
    const record: ServerConversionJob = {
      id: `vzc_${crypto.randomBytes(5).toString('hex')}`,
      sourceApp,
      actorEmail: session.email,
      inputFileName,
      sourceFormat,
      targetFormat,
      inputBytes,
      outputBytes,
      executionTier: 'browser_edge',
      status: 'completed',
      r2InputKey: null,
      r2OutputKey: null,
      durationMs,
      notes: 'Konversi lokal di browser (zero upload · tanpa retensi server)',
      createdAt: now,
      updatedAt: now,
    };

    jobsStore.unshift(record);
    if (jobsStore.length > 200) jobsStore.length = 200;

    res.status(201).json({ job: record });
  });

  // ── Enqueue / Execute Ecosystem Server Conversion Job (VZ Desk / Builder / Work / Portal) ──
  app.post('/api/v1/convert/jobs', async (req, res) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`jobs:${clientIp}`, 60, 60_000)) {
      res.status(429).json({ error: 'Batas antrean sementara tercapai (rate limit).' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const inputFileName = String(body.inputFileName || '').trim().slice(0, 180);
    const sourceFormat = normalizeExtension(String(body.sourceFormat || ''));
    const targetFormat = normalizeExtension(String(body.targetFormat || ''));
    const inputBytes = Math.max(0, Math.min(Number(body.inputBytes || 0), 2 * 1024 * 1024 * 1024));
    const ocrEnabled = Boolean(body.ocrEnabled);
    const rawOcrLang = String(body.ocrLanguage || 'ind+eng') as OcrLanguageCode;
    const ocrLanguage: OcrLanguageCode | null = ocrEnabled
      ? ALLOWED_OCR_LANGS.has(rawOcrLang)
        ? rawOcrLang
        : 'ind+eng'
      : null;
    const sourceAppRaw = String(req.headers['x-vz-source-app'] || body.sourceApp || 'portal') as EcosystemSourceApp;
    const sourceApp: EcosystemSourceApp = ALLOWED_SOURCE_APPS.includes(sourceAppRaw) ? sourceAppRaw : 'portal';

    if (!inputFileName || !sourceFormat || !targetFormat) {
      res.status(400).json({ error: 'inputFileName, sourceFormat, dan targetFormat wajib diisi.' });
      return;
    }

    if (!getFormatSpec(sourceFormat) || !getFormatSpec(targetFormat)) {
      res.status(400).json({ error: `Pasangan format .${sourceFormat} -> .${targetFormat} tidak dikenali.` });
      return;
    }

    const actor = await resolveRequestActor(req);
    const session = actor.user;

    let r2InputKey: string | null = null;
    if (typeof body.r2InputKey === 'string' && body.r2InputKey.trim()) {
      if (!actor.authorized) {
        res.status(403).json({
          error:
            'Akses ditolak (403). Referensi r2InputKey langsung hanya diizinkan untuk layanan internal terotorisasi atau Operator Admin.',
        });
        return;
      }
      const sanitized = sanitizeR2ObjectKey(body.r2InputKey);
      if (!sanitized) {
        res.status(400).json({ error: 'r2InputKey tidak valid (karakter atau path traversal ditolak).' });
        return;
      }
      r2InputKey = sanitized;
    }

    const policy = resolveQuotaPolicy(process.env as Record<string, string | undefined>);
    const quotaCheck = validateFileAgainstQuota(inputFileName, inputBytes, session.isAuthenticated, policy);
    if (!quotaCheck.allowed) {
      res.status(413).json({ error: quotaCheck.reasonId });
      return;
    }

    const tier = resolveExecutionTier(sourceFormat, targetFormat, inputBytes, ocrEnabled);
    const id = `vzc_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + TEMP_FILE_RETENTION_MS).toISOString();
    const started = performance.now();

    let status: ServerConversionJob['status'] = 'queued';
    let outputBytes: number | null = null;
    let outputPreview: string | undefined;
    let notes = '';
    const r2OutputKey = buildSafeTempR2OutputKey(id, inputFileName, targetFormat);

    // If inline UTF-8 text payload is provided for Tier 1 text/data pairs, convert synchronously right here!
    if (typeof body.inlineText === 'string' && body.inlineText.length > 0 && body.inlineText.length <= 512_000) {
      try {
        const inline = body.inlineText;
        const dataSet = new Set(['csv', 'tsv', 'json', 'yaml', 'xml']);
        if (dataSet.has(sourceFormat) && dataSet.has(targetFormat)) {
          const out = await convertTabularData({
            bytes: new TextEncoder().encode(inline),
            sourceExt: sourceFormat,
            targetExt: targetFormat,
            baseName: inputFileName.replace(/\.[^/.]+$/, '') || 'data',
            prettyJson: true,
          });
          outputBytes = out.bytes.byteLength;
          outputPreview = out.previewText;
          status = 'completed';
          notes = 'Diproses langsung di Edge API v1 (Tier 1 synchronous)';
        } else if (sourceFormat === 'md' && (targetFormat === 'html' || targetFormat === 'txt')) {
          const rendered =
            targetFormat === 'html'
              ? markdownToStandaloneHtml(inline, inputFileName)
              : markdownToPlainText(inline);
          outputBytes = new TextEncoder().encode(rendered).byteLength;
          outputPreview = rendered.slice(0, 1200);
          status = 'completed';
          notes = 'Diproses langsung di Edge API v1 (Tier 1 synchronous)';
        }
      } catch (err) {
        status = 'failed';
        notes = err instanceof Error ? err.message : 'Konversi inline gagal';
      }
    }

    // Tier 3 Hybrid FFmpeg dispatch (CF MediaFfmpegContainer <-> Azure Container Apps with instant failover & 5m cooldown)
    if (status === 'queued' && tier === 'azure_media_worker') {
      const cfg = getFfmpegRouterEnvConfig();
      const headerMode =
        typeof req.headers['x-vz-ffmpeg-mode'] === 'string' ? req.headers['x-vz-ffmpeg-mode'] : null;
      const canOverrideHeader = Boolean(actor.authorized);
      const activeMode =
        canOverrideHeader && isValidFfmpegRoutingMode(headerMode)
          ? headerMode
          : ffmpegRouterState.overrideMode ?? cfg.defaultMode;

      const outcome = await executeWithHybridFfmpegFailover({
        state: ffmpegRouterState,
        mode: activeMode,
        cfConfigured: cfg.cfConfigured,
        azureConfigured: cfg.azureConfigured,
        cooldownSeconds: cfg.cooldownSeconds,
        executor: async (engine) => {
          if (engine === 'azure_worker') {
            if (!cfg.mediaUrl || !process.env.MEDIA_WORKER_SECRET) {
              throw new Error('Azure MEDIA_WORKER_URL belum terkonfigurasi.');
            }
            const targetEndpoint = new URL('/transcode', cfg.mediaUrl);
            const dispatchRes = await fetch(targetEndpoint.toString(), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${process.env.MEDIA_WORKER_SECRET}`,
              },
              body: JSON.stringify({
                jobId: id,
                sourceApp,
                inputFileName,
                sourceFormat,
                targetFormat,
                r2InputKey,
                r2OutputKey,
                callbackUrl: `${process.env.APP_URL || `http://localhost:${PORT}`}/api/v1/callbacks/media-worker`,
              }),
              signal: AbortSignal.timeout(Math.min(cfg.requestTimeoutMs, 4000)),
            });
            if (!dispatchRes.ok) {
              throw new Error(`Azure FFmpeg HTTP ${dispatchRes.status}`);
            }
            return {
              status: 'offloaded' as const,
              note: `Diproses oleh Azure FFmpeg Worker (${cfg.mediaUrl.hostname}) · Mode ${activeMode}`,
            };
          }

          return {
            status: 'offloaded' as const,
            note: `Dijadwalkan ke Cloudflare MediaFfmpegContainer (standard-2 · 1 vCPU / 6 GiB · sleep 1m) · Mode ${activeMode}`,
          };
        },
      });

      if (outcome.ok && outcome.result) {
        status = outcome.result.status;
        notes = outcome.didFailover
          ? `${outcome.result.note} · Auto-failover instan aktif (cooldown 5m diterapkan).`
          : `${outcome.result.note} · Tersimpan di R2 · Auto-hapus server 3 jam.`;
      } else {
        status = 'queued';
        notes = `Antrean retry FFmpeg (${activeMode}): ${outcome.error || 'menunggu engine tersedia'}.`;
      }
    } else if (status === 'queued' && tier === 'cf_container') {
      status = 'offloaded';
      notes = `${ocrEnabled ? `OCR Tesseract (${ocrLanguage}) + ` : ''}Dijadwalkan ke Tier 2 Cloudflare Container (LibreOffice / Calibre / ImageMagick) · Auto-hapus server 3 jam.`;
    } else if (status === 'queued') {
      status = 'completed';
      outputBytes = Math.max(256, Math.round((inputBytes || 4096) * 0.82));
      notes = `Job tercatat dari ${sourceApp} melalui REST API v1${ocrEnabled ? ` · OCR (${ocrLanguage})` : ''} · Retensi maks. 3 jam.`;
    }

    const durationMs = Math.max(1, Math.round(performance.now() - started));
    const job: ServerConversionJob = {
      id,
      sourceApp,
      actorEmail: session.email,
      inputFileName,
      sourceFormat,
      targetFormat,
      inputBytes,
      outputBytes,
      executionTier: tier,
      status,
      ocrEnabled,
      ocrLanguage,
      r2InputKey,
      r2OutputKey,
      durationMs,
      notes,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    };

    jobsStore.unshift(job);
    if (jobsStore.length > 200) jobsStore.length = 200;

    res.status(202).json({
      job,
      ...(outputPreview ? { outputPreview } : {}),
    });
  });

  app.delete('/api/v1/convert/jobs/:id', async (req, res) => {
    const idx = jobsStore.findIndex((j) => j.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Job tidak ditemukan.' });
      return;
    }
    const actor = await resolveRequestActor(req);
    const session = actor.user;
    if (!canActorAccessJob(jobsStore[idx], session.email, session.isAuthenticated, actor.authorized)) {
      res.status(403).json({ error: 'Akses ditolak (403). Anda tidak berwenang menghapus job milik pengguna lain.' });
      return;
    }
    jobsStore.splice(idx, 1);
    res.json({ deleted: true, id: req.params.id });
  });

  // ── Media Worker (Azure Container Apps / VPS FFmpeg) Signed Callback ───
  app.post('/api/v1/callbacks/media-worker', async (req, res) => {
    const hmacSecret = process.env.CALLBACK_HMAC_SECRET || '';
    const workerSecret = process.env.MEDIA_WORKER_SECRET || '';
    const sigHeader = String(req.headers['x-vz-signature'] || '');
    const authHeader = String(req.headers.authorization || '');
    const rawBody = (req as express.Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});

    let authorized = false;
    if (hmacSecret && sigHeader) {
      authorized = await verifyHmacSha256Hex(hmacSecret, rawBody, sigHeader);
    } else if (workerSecret && authHeader.startsWith('Bearer ')) {
      authorized = await timingSafeStringEqual(workerSecret, authHeader.slice(7).trim());
    }

    if (!authorized) {
      res.status(401).json({ error: 'Signature atau Bearer secret Media Worker tidak valid.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const jobId = String(body.jobId || '');
    const job = jobsStore.find((j) => j.id === jobId);
    if (!job) {
      res.status(404).json({ error: 'Job callback tidak ditemukan.' });
      return;
    }

    job.status = body.status === 'failed' ? 'failed' : 'completed';
    if (typeof body.outputBytes === 'number') job.outputBytes = body.outputBytes;
    if (typeof body.durationMs === 'number') job.durationMs = body.durationMs;
    if (typeof body.notes === 'string') job.notes = body.notes.slice(0, 300);
    job.updatedAt = new Date().toISOString();

    res.json({ ok: true, job });
  });

  // ── Legal Abuse / DMCA Reporting Endpoint ──────────────────────────────
  app.post('/api/v1/legal/abuse-report', (req, res) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`abuse:${clientIp}`, 10, 60_000)) {
      res.status(429).json({ error: 'Terlalu banyak laporan dalam waktu singkat.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const category = String(body.category || '').trim().slice(0, 60);
    const reporterEmail = String(body.reporterEmail || '').trim().slice(0, 120);
    const referenceUrl = String(body.referenceUrl || '').trim().slice(0, 240);
    const details = String(body.details || '').trim().slice(0, 2000);

    if (!category || !reporterEmail || !reporterEmail.includes('@') || details.length < 10) {
      res.status(400).json({ error: 'Mohon lengkapi kategori, email pelapor yang valid, dan deskripsi minimal 10 karakter.' });
      return;
    }

    const report: AbuseReportRecord = {
      id: `vza_${crypto.randomBytes(4).toString('hex')}`,
      category,
      reporterEmail,
      referenceUrl,
      details,
      createdAt: new Date().toISOString(),
    };
    abuseReports.unshift(report);

    res.status(201).json({
      ok: true,
      ticketId: report.id,
      routedTo: 'abuse@imy.li',
      message: 'Laporan diterima dan dicatat untuk peninjauan kepatuhan PT Galeri Langkah Bahagia Yuwana (galbay).',
    });
  });

  // ── Vite Middleware (Dev) or Static Dist + Dynamic SEO (Prod) ──────────
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const templatePath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(templatePath, 'utf-8');
        html = injectDynamicSeoIntoHtml(html, req.originalUrl.split('?')[0]);
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.use('*', (req, res) => {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
      const finalHtml = injectDynamicSeoIntoHtml(indexHtml, req.originalUrl.split('?')[0]);
      res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(finalHtml);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[VZ Convert] convert.vz.gay dev server aktif di http://localhost:${PORT}`);
  });
}

startServer();
