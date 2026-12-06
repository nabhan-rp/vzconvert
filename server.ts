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
  isAllowedVzOrigin,
  sanitizeR2ObjectKey,
  timingSafeStringEqual,
  validateConfiguredMediaWorkerUrl,
  verifyGalbayBearerToken,
  verifyHmacSha256Hex,
} from './src/utils/auth0Verify';
import { convertTabularData } from './src/utils/tabularEngine';
import { markdownToStandaloneHtml, markdownToPlainText } from './src/utils/documentEngine';
import { validateFileAgainstQuota } from './src/utils/quotaConfig';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const TEMP_FILE_RETENTION_MS = 60 * 60 * 1000; // Strict 1-hour server file retention (Smallpdf-style)
const ALLOWED_SOURCE_APPS: EcosystemSourceApp[] = [
  'portal',
  'vz-desk',
  'vz-builder',
  'vz-work',
  'vz-files',
];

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
    notes: 'Service Binding RPC (ConverterRPC) · LibreOffice Container · Auto-hapus server 1 jam',
    expiresAt: new Date(Date.now() + 12 * 60_000).toISOString(),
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
      job.notes = `${job.notes ? `${job.notes} · ` : ''}Berkas sementara otomatis dihapus (retensi 1 jam selesai).`;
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
    retentionMinutes: 60,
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
      cronRetentionCleanup: '*/15 * * * * (auto-purge R2 temp > 60m)',
      serviceBindings: ['ConverterRPC (desk.vz.gay)', 'VZ_CONVERT_SERVICE (builder.vz.gay)', 'REST v1 (work.vz.gay)'],
    },
    auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
    auth0Configured: Boolean(process.env.AUTH0_CLIENT_ID),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-VZ-Source-App, X-VZ-Signature'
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
      version: 'v0.1.0-dev',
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
      allowLocalDevFallback: !IS_PROD,
    });
    res.json({
      ...user,
      auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
      ssoLoginUrl: `https://${process.env.AUTH0_DOMAIN || 'accounts.vz.gay'}/authorize`,
    });
  });

  // ── List & Inspect Conversion Jobs ─────────────────────────────────────
  app.get('/api/v1/convert/jobs', (req, res) => {
    purgeExpiredTempReferences();
    const sourceFilter = typeof req.query.sourceApp === 'string' ? req.query.sourceApp.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const queryText = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    let filtered = [...jobsStore];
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

  app.get('/api/v1/convert/jobs/:id', (req, res) => {
    const job = jobsStore.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job konversi tidak ditemukan.' });
      return;
    }
    res.json({ job });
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
    const ocrLanguage: OcrLanguageCode | null = ocrEnabled
      ? ((String(body.ocrLanguage || 'ind+eng') as OcrLanguageCode) || 'ind+eng')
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

    let r2InputKey: string | null = null;
    if (typeof body.r2InputKey === 'string' && body.r2InputKey.trim()) {
      const sanitized = sanitizeR2ObjectKey(body.r2InputKey);
      if (!sanitized) {
        res.status(400).json({ error: 'r2InputKey tidak valid (karakter atau path traversal ditolak).' });
        return;
      }
      r2InputKey = sanitized;
    }

    const session = await verifyGalbayBearerToken(req.headers.authorization, {
      auth0Domain: process.env.AUTH0_DOMAIN || 'accounts.vz.gay',
      auth0Audience: process.env.AUTH0_AUDIENCE,
      allowLocalDevFallback: !IS_PROD,
    });

    const quotaCheck = validateFileAgainstQuota(inputFileName, inputBytes, session.isAuthenticated);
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
    const r2OutputKey = `temp/${id}/${inputFileName.replace(/\.[^/.]+$/, '')}.${targetFormat}`;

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

    // Tier 3 vendor-agnostic Media Worker dispatch (strictly uses server env MEDIA_WORKER_URL, never client input)
    if (status === 'queued' && tier === 'azure_media_worker') {
      const workerUrl = validateConfiguredMediaWorkerUrl(process.env.MEDIA_WORKER_URL, !IS_PROD);
      const workerSecret = process.env.MEDIA_WORKER_SECRET || '';
      if (workerUrl && workerSecret) {
        try {
          const targetEndpoint = new URL('/transcode', workerUrl);
          const dispatchRes = await fetch(targetEndpoint.toString(), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${workerSecret}`,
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
            signal: AbortSignal.timeout(4000),
          });
          if (dispatchRes.ok) {
            status = 'offloaded';
            notes = `Dikirim ke Media Worker FFmpeg (${workerUrl.hostname}) via adapter HTTP generik.`;
          } else {
            status = 'queued';
            notes = `Media Worker merespons ${dispatchRes.status}; job disimpan di antrean retry.`;
          }
        } catch {
          status = 'queued';
          notes = 'Media Worker belum terjangkau; job tetap tercatat di antrean CF Queue.';
        }
      } else {
        status = 'offloaded';
        notes =
          'Siap diteruskan ke Tier 3 Media Worker (set MEDIA_WORKER_URL & MEDIA_WORKER_SECRET untuk aktivasi Azure Container Apps / VPS FFmpeg).';
      }
    } else if (status === 'queued' && tier === 'cf_container') {
      status = 'offloaded';
      notes = `${ocrEnabled ? `OCR Tesseract (${ocrLanguage}) + ` : ''}Dijadwalkan ke Tier 2 Cloudflare Container (LibreOffice / Calibre / ImageMagick) · Auto-hapus server 1 jam.`;
    } else if (status === 'queued') {
      status = 'completed';
      outputBytes = Math.max(256, Math.round((inputBytes || 4096) * 0.82));
      notes = `Job tercatat dari ${sourceApp} melalui REST API v1${ocrEnabled ? ` · OCR (${ocrLanguage})` : ''} · Retensi maks. 1 jam.`;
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

  app.delete('/api/v1/convert/jobs/:id', (req, res) => {
    const idx = jobsStore.findIndex((j) => j.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Job tidak ditemukan.' });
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
    const rawBody = JSON.stringify(req.body || {});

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
