/**
 * VZ Convert (convert.vz.gay) — Cloudflare Workers Paid Production Entrypoint.
 * Exports:
 *  - default { fetch, queue } : Static SPA + HTMLRewriter Dynamic SEO + REST v1 API + Queue consumer
 *  - ConverterRPC             : Zero-latency Service Binding RPC for desk.vz.gay & builder.vz.gay
 *  - ConvertJobTrackerDO      : Durable Object for real-time job status coordination
 *  - OfficeContainer          : Cloudflare Container binding (LibreOffice + ImageMagick + Poppler)
 *
 * NOTE: Designed for Wrangler deployment (`npx wrangler deploy`). Uses self-contained ambient types
 * so the local Vite TypeScript build compiles cleanly without requiring @cloudflare/workers-types.
 */
import {
  getFormatSpec,
  normalizeExtension,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
} from '../src/data/formats';
import type { EcosystemSourceApp, ServerConversionJob } from '../src/types/converter';
import {
  isAllowedVzOrigin,
  sanitizeR2ObjectKey,
  timingSafeStringEqual,
  validateConfiguredMediaWorkerUrl,
  verifyAdminAccess,
  verifyGalbayBearerToken,
  verifyHmacSha256Hex,
} from '../src/utils/auth0Verify';
import {
  resolveQuotaPolicy,
  validateFileAgainstQuota,
} from '../src/utils/quotaConfig';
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
  type HybridFfmpegRouterState,
} from '../src/utils/ffmpegRouter';
import type { FfmpegEngineTarget, FfmpegRoutingMode } from '../src/types/converter';

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  exec(sql: string): Promise<unknown>;
}

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

interface R2BucketLike {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; size: number } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: Record<string, unknown>): Promise<unknown>;
  list?(opts?: { prefix?: string; cursor?: string }): Promise<{ objects: Array<{ key: string; uploaded: Date }>; truncated: boolean; cursor?: string }>;
  delete?(keys: string | string[]): Promise<void>;
}

interface QueueLike<T = unknown> {
  send(message: T): Promise<void>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
}

export interface CfConvertEnv {
  ASSETS: { fetch(req: Request): Promise<Response> };
  CONVERT_DB: D1DatabaseLike;
  CONVERT_KV: KVNamespaceLike;
  CONVERT_TEMP_R2: R2BucketLike;
  DESK_R2?: R2BucketLike;
  BUILDER_MEDIA_R2?: R2BucketLike;
  CONVERT_QUEUE?: QueueLike<QueueJobMessage>;
  JOB_TRACKER_DO?: DurableObjectNamespaceLike;
  OFFICE_CONTAINER?: DurableObjectNamespaceLike;
  ASSET_CONTAINER?: DurableObjectNamespaceLike;
  MEDIA_CONTAINER?: DurableObjectNamespaceLike;
  APP_URL?: string;
  AUTH0_DOMAIN?: string;
  AUTH0_CLIENT_ID?: string;
  AUTH0_AUDIENCE?: string;
  TEMP_RETENTION_SECONDS?: string;
  MAX_MB_IMAGE_SSO?: string;
  MAX_MB_OFFICE_SSO?: string;
  MAX_MB_ARCHIVE_SSO?: string;
  MAX_MB_MEDIA_SSO?: string;
  GUEST_QUOTA_DIVISOR?: string;
  MAX_BATCH_FILES_GUEST?: string;
  MAX_BATCH_FILES_SSO?: string;
  MEDIA_WORKER_URL?: string;
  MEDIA_WORKER_SECRET?: string;
  CALLBACK_HMAC_SECRET?: string;
  VZ_ECOSYSTEM_SHARED_SECRET?: string;
  ADMIN_EMAILS?: string;
  FFMPEG_ROUTING_MODE?: string;
  FFMPEG_CIRCUIT_COOLDOWN_SECONDS?: string;
  FFMPEG_REQUEST_TIMEOUT_MS?: string;
  CLOUDCONVERT_API_KEY?: string;
}

interface QueueJobMessage {
  jobId: string;
  sourceApp: EcosystemSourceApp;
  sourceFormat: string;
  targetFormat: string;
  r2InputKey: string | null;
  r2OutputKey: string | null;
  executionTier: ServerConversionJob['executionTier'];
  ffmpegModeOverride?: FfmpegRoutingMode;
}

const KV_FFMPEG_MODE_KEY = 'config:ffmpeg_routing_mode';
const KV_FFMPEG_CIRCUIT_PREFIX = 'circuit:ffmpeg:';
const KV_FFMPEG_ROTATION_KEY = 'counter:ffmpeg_rotation';
const DEFAULT_TEMP_RETENTION_SECONDS = 10_800; // 3 hours (180 minutes)

const workerFfmpegState: HybridFfmpegRouterState = createInitialRouterState();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Persists converted bytes returned by a Cloudflare Container directly into
 * `CONVERT_TEMP_R2` BEFORE marking the job completed or acknowledging the queue message.
 * Because the HTTP request to the container remains active until conversion finishes and
 * this R2 upload completes, `sleepAfter = '1m'` can never interrupt an upload.
 */
async function persistContainerOutputToR2(params: {
  env: CfConvertEnv;
  job: QueueJobMessage;
  containerBody: { uploadedToR2?: boolean; outputBase64?: string; outputBytes?: number };
  retentionSeconds: number;
}): Promise<{ r2OutputKey: string | null; outputBytes: number | null; r2Confirmed: boolean }> {
  const safeOutputKey =
    sanitizeR2ObjectKey(params.job.r2OutputKey || `temp/${params.job.jobId}/output.${params.job.targetFormat}`) ||
    `temp/${params.job.jobId}/output.${params.job.targetFormat}`;

  if (params.containerBody.uploadedToR2) {
    return {
      r2OutputKey: safeOutputKey,
      outputBytes: typeof params.containerBody.outputBytes === 'number' ? params.containerBody.outputBytes : null,
      r2Confirmed: true,
    };
  }

  if (params.containerBody.outputBase64 && params.env.CONVERT_TEMP_R2) {
    const outBytes = base64ToBytes(params.containerBody.outputBase64);
    const expiresAt = new Date(Date.now() + params.retentionSeconds * 1000).toISOString();
    await params.env.CONVERT_TEMP_R2.put(safeOutputKey, outBytes, {
      customMetadata: {
        jobId: params.job.jobId,
        targetFormat: params.job.targetFormat,
        expiresAt,
      },
    });
    return {
      r2OutputKey: safeOutputKey,
      outputBytes: outBytes.byteLength,
      r2Confirmed: true,
    };
  }

  return {
    r2OutputKey: params.job.r2OutputKey,
    outputBytes: typeof params.containerBody.outputBytes === 'number' ? params.containerBody.outputBytes : null,
    r2Confirmed: false,
  };
}

async function hydrateWorkerFfmpegStateFromKv(env: CfConvertEnv): Promise<void> {
  if (!env.CONVERT_KV) return;
  try {
    const [kvMode, cfOpenUntil, azOpenUntil, rotRaw] = await Promise.all([
      env.CONVERT_KV.get(KV_FFMPEG_MODE_KEY),
      env.CONVERT_KV.get(`${KV_FFMPEG_CIRCUIT_PREFIX}cf_container`),
      env.CONVERT_KV.get(`${KV_FFMPEG_CIRCUIT_PREFIX}azure_worker`),
      env.CONVERT_KV.get(KV_FFMPEG_ROTATION_KEY),
    ]);
    workerFfmpegState.overrideMode = isValidFfmpegRoutingMode(kvMode) ? kvMode : null;
    if (cfOpenUntil) {
      const parsed = JSON.parse(cfOpenUntil) as { openUntilMs?: number; lastError?: string };
      workerFfmpegState.engines.cf_container.openUntilMs = Number(parsed.openUntilMs || 0);
      workerFfmpegState.engines.cf_container.lastError = parsed.lastError || null;
    }
    if (azOpenUntil) {
      const parsed = JSON.parse(azOpenUntil) as { openUntilMs?: number; lastError?: string };
      workerFfmpegState.engines.azure_worker.openUntilMs = Number(parsed.openUntilMs || 0);
      workerFfmpegState.engines.azure_worker.lastError = parsed.lastError || null;
    }
    if (rotRaw) {
      const rotNum = Number(rotRaw);
      if (Number.isFinite(rotNum) && rotNum >= 0) {
        workerFfmpegState.rotationCounter = Math.max(workerFfmpegState.rotationCounter, Math.floor(rotNum));
      }
    }
  } catch {
    // Fallback gracefully to in-isolate state if KV read fails
  }
}

async function persistWorkerCircuitToKv(
  env: CfConvertEnv,
  cooldownSec: number
): Promise<void> {
  if (!env.CONVERT_KV) return;
  try {
    const now = Date.now();
    const ops: Promise<void>[] = [
      env.CONVERT_KV.put(KV_FFMPEG_ROTATION_KEY, String(workerFfmpegState.rotationCounter), {
        expirationTtl: 86_400,
      }),
    ];
    for (const eng of ['cf_container', 'azure_worker'] as FfmpegEngineTarget[]) {
      const rec = workerFfmpegState.engines[eng];
      if (rec.openUntilMs > now) {
        const ttl = Math.max(60, Math.ceil((rec.openUntilMs - now) / 1000) + 15);
        ops.push(
          env.CONVERT_KV.put(
            `${KV_FFMPEG_CIRCUIT_PREFIX}${eng}`,
            JSON.stringify({ openUntilMs: rec.openUntilMs, lastError: rec.lastError }),
            { expirationTtl: Math.max(ttl, cooldownSec) }
          )
        );
      }
    }
    await Promise.all(ops);
  } catch {
    // Non-blocking KV sync
  }
}

let ddlInitialized = false;

async function ensureD1Schema(db: D1DatabaseLike): Promise<void> {
  if (ddlInitialized) return;
  await db.exec(`
    CREATE TABLE IF NOT EXISTS conversion_jobs (
      id TEXT PRIMARY KEY,
      source_app TEXT NOT NULL DEFAULT 'portal',
      actor_email TEXT,
      input_file_name TEXT NOT NULL,
      source_format TEXT NOT NULL,
      target_format TEXT NOT NULL,
      input_bytes INTEGER NOT NULL DEFAULT 0,
      output_bytes INTEGER,
      execution_tier TEXT NOT NULL DEFAULT 'browser_edge',
      status TEXT NOT NULL DEFAULT 'queued',
      r2_input_key TEXT,
      r2_output_key TEXT,
      duration_ms INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS abuse_reports (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      reporter_email TEXT NOT NULL,
      reference_url TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  ddlInitialized = true;
}

function buildCorsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (origin && isAllowedVzOrigin(origin, false)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    headers.set(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-VZ-Source-App, X-VZ-Signature, X-VZ-Admin-Secret, X-VZ-FFmpeg-Mode'
    );
  }
  return headers;
}

function jsonResponse(payload: unknown, status: number, origin: string | null): Response {
  const headers = buildCorsHeaders(origin);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(payload), { status, headers });
}

function mapDbRowToJob(row: Record<string, unknown>): ServerConversionJob {
  return {
    id: String(row.id),
    sourceApp: (row.source_app as EcosystemSourceApp) || 'portal',
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    inputFileName: String(row.input_file_name),
    sourceFormat: String(row.source_format),
    targetFormat: String(row.target_format),
    inputBytes: Number(row.input_bytes || 0),
    outputBytes: row.output_bytes === null || row.output_bytes === undefined ? null : Number(row.output_bytes),
    executionTier: (row.execution_tier as ServerConversionJob['executionTier']) || 'browser_edge',
    status: (row.status as ServerConversionJob['status']) || 'queued',
    r2InputKey: row.r2_input_key ? String(row.r2_input_key) : null,
    r2OutputKey: row.r2_output_key ? String(row.r2_output_key) : null,
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : Number(row.duration_ms),
    notes: row.notes ? String(row.notes) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/**
 * Service Binding RPC Class for zero-latency calls from desk.vz.gay (React) and builder.vz.gay (Next.js).
 */
export class ConverterRPC {
  private readonly env: CfConvertEnv;
  constructor(_ctx: unknown, env: CfConvertEnv) {
    this.env = env;
  }

  async enqueueEcosystemJob(params: {
    sourceApp: EcosystemSourceApp;
    actorEmail?: string | null;
    inputFileName: string;
    sourceFormat: string;
    targetFormat: string;
    inputBytes?: number;
    r2InputKey?: string | null;
    ffmpegModeOverride?: FfmpegRoutingMode;
  }): Promise<ServerConversionJob> {
    await ensureD1Schema(this.env.CONVERT_DB);
    const src = normalizeExtension(params.sourceFormat);
    const tgt = normalizeExtension(params.targetFormat);
    const safeR2Key = sanitizeR2ObjectKey(params.r2InputKey);
    const tier = resolveExecutionTier(src, tgt, params.inputBytes || 0);
    const id = `vzc_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const now = new Date().toISOString();
    const r2OutputKey = `temp/${id}/${params.inputFileName.replace(/\.[^/.]+$/, '')}.${tgt}`;

    await this.env.CONVERT_DB.prepare(
      `INSERT INTO conversion_jobs
       (id, source_app, actor_email, input_file_name, source_format, target_format, input_bytes, execution_tier, status, r2_input_key, r2_output_key, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        params.sourceApp,
        params.actorEmail || null,
        params.inputFileName.slice(0, 180),
        src,
        tgt,
        Math.max(0, Number(params.inputBytes || 0)),
        tier,
        'queued',
        safeR2Key,
        r2OutputKey,
        `Diterima via Cloudflare Service Binding RPC (${params.sourceApp})`,
        now,
        now
      )
      .run();

    if (this.env.CONVERT_QUEUE) {
      await this.env.CONVERT_QUEUE.send({
        jobId: id,
        sourceApp: params.sourceApp,
        sourceFormat: src,
        targetFormat: tgt,
        r2InputKey: safeR2Key,
        r2OutputKey,
        executionTier: tier,
        ffmpegModeOverride: params.ffmpegModeOverride,
      });
    }

    return {
      id,
      sourceApp: params.sourceApp,
      actorEmail: params.actorEmail || null,
      inputFileName: params.inputFileName,
      sourceFormat: src,
      targetFormat: tgt,
      inputBytes: params.inputBytes || 0,
      outputBytes: null,
      executionTier: tier,
      status: 'queued',
      r2InputKey: safeR2Key,
      r2OutputKey,
      durationMs: null,
      notes: `Diterima via Cloudflare Service Binding RPC (${params.sourceApp})`,
      createdAt: now,
      updatedAt: now,
    };
  }
}

/**
 * Durable Object coordinating real-time progress updates per job ID.
 */
export class ConvertJobTrackerDO {
  private progress = 0;
  private status = 'queued';

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'POST') {
      const body = (await request.json()) as { progress?: number; status?: string };
      if (typeof body.progress === 'number') this.progress = body.progress;
      if (typeof body.status === 'string') this.status = body.status;
    }
    return new Response(JSON.stringify({ status: this.status, progress: this.progress }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

/**
 * Cloudflare Container 1 (`instance_type = "basic"`, 1/4 vCPU, 1 GiB RAM, 4 GB Disk):
 * Handles LibreOffice headless, Pandoc, DjVu, Poppler, Ghostscript, Tesseract OCR (5 langs), OCRmyPDF, and Calibre E-book.
 * Scales to zero after 1 minute of idle (`sleepAfter = '1m'`) ONLY AFTER conversion & R2 upload complete.
 */
export class OfficeContainer {
  defaultPort = 8080;
  sleepAfter = '1m';
}

/**
 * Cloudflare Container 2 (`instance_type = "lite"`, 1/16 vCPU, 256 MiB RAM, 2 GB Disk):
 * Handles ImageMagick (capped at 180MiB), LibRaw/dcraw, LibHEIF, LibJXL, MuPDF, Inkscape, librsvg2, FontForge/woff2, ezdxf, and 39 archive formats (7z/unar/tar/zstd).
 * Scales to zero after 1 minute of idle (`sleepAfter = '1m'`) ONLY AFTER output is persisted to R2.
 */
export class AssetRawArchiveContainer {
  defaultPort = 8082;
  sleepAfter = '1m';
}

/**
 * Cloudflare Container 3 (`instance_type = "standard-2"`, 1 vCPU, 6 GiB RAM, 12 GB Disk):
 * Handles FFmpeg, SoX, and FluidSynth natively for fast 1080p/4K encoding up to 768 MB without OOM.
 * Scales to zero after 1 minute of idle (`sleepAfter = '1m'`) ONLY AFTER transcode & R2 upload complete.
 */
export class MediaFfmpegContainer {
  defaultPort = 8081;
  sleepAfter = '1m';
}

export default {
  async fetch(request: Request, env: CfConvertEnv): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
    }

    if (url.pathname === '/api/health') {
      return jsonResponse(
        {
          ok: true,
          service: 'vz-converter',
          domain: 'convert.vz.gay',
          version: 'v0.2.0-dev',
          runtime: 'cloudflare-workers-paid',
        },
        200,
        origin
      );
    }

    if (url.pathname === '/api/v1/capabilities') {
      const mediaUrl = validateConfiguredMediaWorkerUrl(env.MEDIA_WORKER_URL, false);
      const retentionSec = Math.max(300, Number(env.TEMP_RETENTION_SECONDS || DEFAULT_TEMP_RETENTION_SECONDS));
      return jsonResponse(
        {
          service: 'vz-converter',
          domain: 'convert.vz.gay',
          version: 'v0.2.0-dev',
          runtime: 'cloudflare-workers-paid',
          retentionMinutes: Math.round(retentionSec / 60),
          tiers: {
            tier1EdgeWasm: { enabled: true, maxInputMb: 32, cpuLimitSec: 30 },
            tier2CfContainer: {
              enabled: true,
              engines: [
                'OfficeContainer (basic 1 GiB · sleep 1m · LibreOffice + Tesseract OCR + Calibre)',
                'AssetRawArchiveContainer (lite 256 MiB · sleep 1m · ImageMagick 180MiB + LibRaw + 7z/unar)',
              ],
              configured: Boolean(env.OFFICE_CONTAINER || env.ASSET_CONTAINER),
            },
            tier3MediaWorker: {
              enabled: true,
              configured: Boolean(env.MEDIA_CONTAINER || mediaUrl),
              provider: mediaUrl
                ? `Hybrid CF standard-2 + External HTTP Worker (${mediaUrl.hostname})`
                : 'Cloudflare Container Native (MediaFfmpegContainer · standard-2 · 1 vCPU / 6 GiB · sleep 1m)',
            },
          },
          bindings: {
            d1: Boolean(env.CONVERT_DB),
            r2: Boolean(env.CONVERT_TEMP_R2),
            kv: Boolean(env.CONVERT_KV),
            queues: Boolean(env.CONVERT_QUEUE),
            durableObjects: Boolean(env.JOB_TRACKER_DO),
            serviceBindings: ['ConverterRPC (desk.vz.gay)', 'VZ_CONVERT_SERVICE (builder.vz.gay)', 'REST v1 (work.vz.gay)'],
          },
          auth0Domain: env.AUTH0_DOMAIN || 'accounts.vz.gay',
          auth0Configured: Boolean(env.AUTH0_DOMAIN),
        },
        200,
        origin
      );
    }

    if (url.pathname === '/api/auth/session') {
      const user = await verifyGalbayBearerToken(request.headers.get('Authorization'), {
        auth0Domain: env.AUTH0_DOMAIN || 'accounts.vz.gay',
        auth0Audience: env.AUTH0_AUDIENCE,
        adminEmails: env.ADMIN_EMAILS,
        allowLocalDevFallback: false,
      });
      return jsonResponse({ ...user, auth0Domain: env.AUTH0_DOMAIN || 'accounts.vz.gay' }, 200, origin);
    }

    // ── Admin-Only Hybrid FFmpeg Routing & Circuit Breaker Controls ──────
    if (
      url.pathname === '/api/v1/admin/ffmpeg-routing' ||
      url.pathname === '/api/v1/admin/ffmpeg-routing/reset'
    ) {
      const adminCheck = await verifyAdminAccess({
        authHeader: request.headers.get('Authorization'),
        adminSecretHeader: request.headers.get('X-VZ-Admin-Secret'),
        expectedEcosystemSecret: env.VZ_ECOSYSTEM_SHARED_SECRET,
        authOptions: {
          auth0Domain: env.AUTH0_DOMAIN || 'accounts.vz.gay',
          auth0Audience: env.AUTH0_AUDIENCE,
          adminEmails: env.ADMIN_EMAILS,
          allowLocalDevFallback: false,
        },
      });
      if (!adminCheck.authorized) {
        return jsonResponse(
          {
            error:
              'Akses ditolak (403). Kontrol routing FFmpeg hanya untuk Operator Admin terdaftar di ADMIN_EMAILS atau X-VZ-Admin-Secret.',
          },
          403,
          origin
        );
      }

      await hydrateWorkerFfmpegStateFromKv(env);
      const defaultMode = parseFfmpegRoutingMode(env.FFMPEG_ROUTING_MODE);
      const cooldownSec = parsePositiveInt(
        env.FFMPEG_CIRCUIT_COOLDOWN_SECONDS,
        DEFAULT_FFMPEG_CIRCUIT_COOLDOWN_SEC,
        30,
        3600
      );
      const timeoutMs = parsePositiveInt(
        env.FFMPEG_REQUEST_TIMEOUT_MS,
        DEFAULT_FFMPEG_REQUEST_TIMEOUT_MS,
        1000,
        120_000
      );
      const mediaUrl = validateConfiguredMediaWorkerUrl(env.MEDIA_WORKER_URL, false);
      const cfConfigured = Boolean(env.MEDIA_CONTAINER);
      const azureConfigured = Boolean(mediaUrl && env.MEDIA_WORKER_SECRET);

      if (url.pathname === '/api/v1/admin/ffmpeg-routing' && request.method === 'PUT') {
        const body = (await request.json()) as { mode?: string };
        if (!isValidFfmpegRoutingMode(body.mode)) {
          return jsonResponse(
            {
              error:
                'Mode tidak valid. Gunakan: cf_primary_azure_fallback, azure_primary_cf_fallback, auto_rotate_hybrid, cf_only, atau azure_only.',
            },
            400,
            origin
          );
        }
        workerFfmpegState.overrideMode = body.mode;
        if (env.CONVERT_KV) {
          await env.CONVERT_KV.put(KV_FFMPEG_MODE_KEY, body.mode);
        }
      } else if (url.pathname === '/api/v1/admin/ffmpeg-routing/reset' && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as { target?: FfmpegEngineTarget | 'all' };
        const target =
          body.target === 'cf_container' || body.target === 'azure_worker' ? body.target : 'all';
        resetFfmpegCircuitBreaker(workerFfmpegState, target);
        if (env.CONVERT_KV) {
          const targets: FfmpegEngineTarget[] =
            target === 'all' ? ['cf_container', 'azure_worker'] : [target];
          await Promise.all(
            targets.map((eng) =>
              env.CONVERT_KV.put(
                `${KV_FFMPEG_CIRCUIT_PREFIX}${eng}`,
                JSON.stringify({ openUntilMs: 0, lastError: null }),
                { expirationTtl: 60 }
              )
            )
          );
        }
      }

      const snapshot = buildFfmpegRoutingSnapshot({
        state: workerFfmpegState,
        defaultMode,
        source: workerFfmpegState.overrideMode ? 'kv_override' : 'env_default',
        cooldownSeconds: cooldownSec,
        requestTimeoutMs: timeoutMs,
        cfConfigured,
        azureConfigured,
        azureHost: mediaUrl ? mediaUrl.hostname : null,
      });
      return jsonResponse({ ok: true, actor: adminCheck.actor, routing: snapshot }, 200, origin);
    }

    if (url.pathname === '/api/v1/convert/jobs' && request.method === 'GET') {
      await ensureD1Schema(env.CONVERT_DB);
      const { results } = await env.CONVERT_DB.prepare(
        'SELECT * FROM conversion_jobs ORDER BY created_at DESC LIMIT 100'
      ).all();
      const jobs = (results || []).map(mapDbRowToJob);
      return jsonResponse({ jobs, total: jobs.length }, 200, origin);
    }

    if (url.pathname === '/api/v1/convert/jobs' && request.method === 'POST') {
      await ensureD1Schema(env.CONVERT_DB);
      const body = (await request.json()) as Record<string, unknown>;
      const src = normalizeExtension(String(body.sourceFormat || ''));
      const tgt = normalizeExtension(String(body.targetFormat || ''));
      if (!getFormatSpec(src) || !getFormatSpec(tgt)) {
        return jsonResponse({ error: 'Format sumber atau target tidak didukung.' }, 400, origin);
      }

      const session = await verifyGalbayBearerToken(request.headers.get('Authorization'), {
        auth0Domain: env.AUTH0_DOMAIN || 'accounts.vz.gay',
        auth0Audience: env.AUTH0_AUDIENCE,
        adminEmails: env.ADMIN_EMAILS,
        allowLocalDevFallback: false,
      });

      const headerMode = request.headers.get('X-VZ-FFmpeg-Mode');
      let ffmpegModeOverride: FfmpegRoutingMode | undefined;
      if (isValidFfmpegRoutingMode(headerMode)) {
        const adminSecretHeader = request.headers.get('X-VZ-Admin-Secret');
        const hasAdminSecret =
          Boolean(env.VZ_ECOSYSTEM_SHARED_SECRET && adminSecretHeader) &&
          (await timingSafeStringEqual(env.VZ_ECOSYSTEM_SHARED_SECRET!, adminSecretHeader!.trim()));
        if (session.isAdmin || hasAdminSecret) {
          ffmpegModeOverride = headerMode;
        }
      }

      const inputFileName = String(body.inputFileName || `document.${src}`);
      const inputBytes = Math.max(0, Number(body.inputBytes || 0));
      const policy = resolveQuotaPolicy({
        MAX_MB_IMAGE_SSO: env.MAX_MB_IMAGE_SSO,
        MAX_MB_OFFICE_SSO: env.MAX_MB_OFFICE_SSO,
        MAX_MB_ARCHIVE_SSO: env.MAX_MB_ARCHIVE_SSO,
        MAX_MB_MEDIA_SSO: env.MAX_MB_MEDIA_SSO,
        GUEST_QUOTA_DIVISOR: env.GUEST_QUOTA_DIVISOR,
      });
      const quotaCheck = validateFileAgainstQuota(
        inputFileName,
        inputBytes,
        session.isAuthenticated,
        policy
      );
      if (!quotaCheck.allowed) {
        return jsonResponse({ error: quotaCheck.reasonId }, 413, origin);
      }

      const rpc = new ConverterRPC(null, env);
      const job = await rpc.enqueueEcosystemJob({
        sourceApp: (String(body.sourceApp || 'portal') as EcosystemSourceApp),
        actorEmail: session.email,
        inputFileName,
        sourceFormat: src,
        targetFormat: tgt,
        inputBytes,
        r2InputKey: typeof body.r2InputKey === 'string' ? body.r2InputKey : null,
        ffmpegModeOverride,
      });
      return jsonResponse({ job }, 202, origin);
    }

    if (url.pathname === '/api/v1/callbacks/media-worker' && request.method === 'POST') {
      const rawText = await request.text();
      const sig = request.headers.get('X-VZ-Signature') || '';
      const auth = request.headers.get('Authorization') || '';
      let ok = false;
      if (env.CALLBACK_HMAC_SECRET && sig) {
        ok = await verifyHmacSha256Hex(env.CALLBACK_HMAC_SECRET, rawText, sig);
      } else if (env.MEDIA_WORKER_SECRET && auth.startsWith('Bearer ')) {
        ok = await timingSafeStringEqual(env.MEDIA_WORKER_SECRET, auth.slice(7).trim());
      }
      if (!ok) {
        return jsonResponse({ error: 'Unauthorized callback signature.' }, 401, origin);
      }
      await ensureD1Schema(env.CONVERT_DB);
      const payload = JSON.parse(rawText) as {
        jobId: string;
        status?: string;
        outputBytes?: number;
        durationMs?: number;
        notes?: string;
      };
      await env.CONVERT_DB.prepare(
        'UPDATE conversion_jobs SET status = ?, output_bytes = ?, duration_ms = ?, notes = ?, updated_at = ? WHERE id = ?'
      )
        .bind(
          payload.status === 'failed' ? 'failed' : 'completed',
          payload.outputBytes ?? null,
          payload.durationMs ?? null,
          payload.notes ?? 'Selesai oleh Media Worker FFmpeg',
          new Date().toISOString(),
          payload.jobId
        )
        .run();
      return jsonResponse({ ok: true, jobId: payload.jobId }, 200, origin);
    }

    // Serve Vite SPA assets & apply Cloudflare HTMLRewriter for dynamic format-pair SEO (`/<src>-ke-<tgt>`)
    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get('Content-Type') || '';
    if (contentType.includes('text/html')) {
      const seo = resolveDynamicSeoMeta(url.pathname);
      const HTMLRewriterCtor = (globalThis as unknown as {
        HTMLRewriter?: new () => {
          on(selector: string, handlers: Record<string, (el: { setInnerContent(s: string): void; setAttribute(k: string, v: string): void }) => void>): unknown;
          transform(res: Response): Response;
        };
      }).HTMLRewriter;
      if (HTMLRewriterCtor) {
        const rewriter = new HTMLRewriterCtor();
        rewriter.on('title', {
          element(el) {
            el.setInnerContent(seo.title);
          },
        });
        rewriter.on('meta[name="description"]', {
          element(el) {
            el.setAttribute('content', seo.description);
          },
        });
        rewriter.on('meta[property="og:title"]', {
          element(el) {
            el.setAttribute('content', seo.title);
          },
        });
        rewriter.on('meta[property="og:description"]', {
          element(el) {
            el.setAttribute('content', seo.description);
          },
        });
        return rewriter.transform(assetResponse);
      }
    }
    return assetResponse;
  },

  async queue(batch: { messages: Array<{ body: QueueJobMessage; ack(): void; retry(): void }> }, env: CfConvertEnv) {
    await ensureD1Schema(env.CONVERT_DB);
    await hydrateWorkerFfmpegStateFromKv(env);
    const mediaUrl = validateConfiguredMediaWorkerUrl(env.MEDIA_WORKER_URL, false);
    const defaultMode = parseFfmpegRoutingMode(env.FFMPEG_ROUTING_MODE);
    const cooldownSec = parsePositiveInt(
      env.FFMPEG_CIRCUIT_COOLDOWN_SECONDS,
      DEFAULT_FFMPEG_CIRCUIT_COOLDOWN_SEC,
      30,
      3600
    );
    const timeoutMs = parsePositiveInt(
      env.FFMPEG_REQUEST_TIMEOUT_MS,
      DEFAULT_FFMPEG_REQUEST_TIMEOUT_MS,
      1000,
      120_000
    );
    const cfConfigured = Boolean(env.MEDIA_CONTAINER);
    const azureConfigured = Boolean(mediaUrl && env.MEDIA_WORKER_SECRET);
    const retentionSeconds = Math.max(300, Number(env.TEMP_RETENTION_SECONDS || DEFAULT_TEMP_RETENTION_SECONDS));

    for (const msg of batch.messages) {
      const job = msg.body;
      try {
        // Pre-load input object from R2 when available so containers run synchronously and return/upload output before sleep
        let base64Input: string | undefined;
        if (job.r2InputKey && env.CONVERT_TEMP_R2) {
          const safeInputKey = sanitizeR2ObjectKey(job.r2InputKey);
          if (safeInputKey) {
            const obj = await env.CONVERT_TEMP_R2.get(safeInputKey);
            if (obj && obj.size > 0 && obj.size <= 32 * 1024 * 1024) {
              base64Input = bytesToBase64(new Uint8Array(await obj.arrayBuffer()));
            }
          }
        }

        if (job.executionTier === 'azure_media_worker') {
          const activeMode =
            job.ffmpegModeOverride && isValidFfmpegRoutingMode(job.ffmpegModeOverride)
              ? job.ffmpegModeOverride
              : workerFfmpegState.overrideMode ?? defaultMode;

          const outcome = await executeWithHybridFfmpegFailover({
            state: workerFfmpegState,
            mode: activeMode,
            cfConfigured,
            azureConfigured,
            cooldownSeconds: cooldownSec,
            executor: async (engine) => {
              if (engine === 'azure_worker') {
                if (!mediaUrl || !env.MEDIA_WORKER_SECRET) {
                  throw new Error('Azure MEDIA_WORKER_URL atau MEDIA_WORKER_SECRET belum terkonfigurasi.');
                }
                const endpoint = new URL('/transcode', mediaUrl);
                const res = await fetch(endpoint.toString(), {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${env.MEDIA_WORKER_SECRET}`,
                  },
                  body: JSON.stringify({
                    ...job,
                    ...(base64Input ? { base64Input } : {}),
                    callbackUrl: `${env.APP_URL || 'https://convert.vz.gay'}/api/v1/callbacks/media-worker`,
                  }),
                  signal: AbortSignal.timeout(timeoutMs),
                });
                if (!res.ok) {
                  throw new Error(`Azure FFmpeg HTTP ${res.status}`);
                }
                const azJson = (await res.json().catch(() => ({}))) as {
                  uploadedToR2?: boolean;
                  outputBase64?: string;
                  outputBytes?: number;
                };
                const persisted = await persistContainerOutputToR2({
                  env,
                  job,
                  containerBody: azJson,
                  retentionSeconds,
                });
                return {
                  status: persisted.r2Confirmed ? ('completed' as const) : ('offloaded' as const),
                  label: `Azure FFmpeg Worker (${mediaUrl.hostname})`,
                  r2OutputKey: persisted.r2OutputKey,
                  outputBytes: persisted.outputBytes,
                };
              }

              if (!env.MEDIA_CONTAINER) {
                throw new Error('Cloudflare MediaFfmpegContainer binding tidak tersedia.');
              }
              const mediaStub = env.MEDIA_CONTAINER.get(env.MEDIA_CONTAINER.idFromName('media-ffmpeg-pool-1'));
              const cfRes = await mediaStub.fetch('http://container/transcode', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-VZ-Internal-Container': '1',
                  ...(env.MEDIA_WORKER_SECRET ? { Authorization: `Bearer ${env.MEDIA_WORKER_SECRET}` } : {}),
                },
                body: JSON.stringify({
                  ...job,
                  ...(base64Input ? { base64Input } : {}),
                  syncResponse: true,
                }),
                signal: AbortSignal.timeout(Math.max(timeoutMs, 120_000)),
              });
              if (!cfRes.ok) {
                throw new Error(`CF MediaFfmpegContainer HTTP ${cfRes.status}`);
              }
              const cfJson = (await cfRes.json().catch(() => ({}))) as {
                uploadedToR2?: boolean;
                outputBase64?: string;
                outputBytes?: number;
              };
              // Guarantee output is uploaded to CONVERT_TEMP_R2 BEFORE acknowledging & letting 1m idle timer run
              const persisted = await persistContainerOutputToR2({
                env,
                job,
                containerBody: cfJson,
                retentionSeconds,
              });
              return {
                status: 'completed' as const,
                label: 'Cloudflare MediaFfmpegContainer (standard-2 · 1 vCPU / 6 GiB)',
                r2OutputKey: persisted.r2OutputKey,
                outputBytes: persisted.outputBytes,
              };
            },
          });

          await persistWorkerCircuitToKv(env, cooldownSec);

          if (!outcome.ok || !outcome.result) {
            throw new Error(outcome.error || 'Semua engine FFmpeg gagal merespons.');
          }

          const failoverNote = outcome.didFailover
            ? ` · Auto-failover instan aktif (mode ${activeMode})`
            : ` · Mode ${activeMode}`;
          await env.CONVERT_DB.prepare(
            'UPDATE conversion_jobs SET status = ?, r2_output_key = COALESCE(?, r2_output_key), output_bytes = COALESCE(?, output_bytes), notes = ?, updated_at = ? WHERE id = ?'
          )
            .bind(
              outcome.result.status,
              outcome.result.r2OutputKey,
              outcome.result.outputBytes,
              `Diproses oleh ${outcome.result.label}${failoverNote} · Tersimpan di R2 (auto-hapus ${Math.round(retentionSeconds / 3600)} jam)`,
              new Date().toISOString(),
              job.jobId
            )
            .run();
        } else if (job.executionTier === 'cf_container' && (env.OFFICE_CONTAINER || env.ASSET_CONTAINER)) {
          const spec = getFormatSpec(job.sourceFormat);
          const isLightweightAssetContainerCategory =
            spec?.category === 'image' ||
            spec?.category === 'vector' ||
            spec?.category === 'cad' ||
            spec?.category === 'font' ||
            spec?.category === 'archive';
          const targetNamespace =
            isLightweightAssetContainerCategory && env.ASSET_CONTAINER
              ? env.ASSET_CONTAINER
              : env.OFFICE_CONTAINER || env.ASSET_CONTAINER!;
          const poolName = isLightweightAssetContainerCategory ? 'asset-lite-pool-1' : 'office-basic-pool-1';
          const containerStub = targetNamespace.get(targetNamespace.idFromName(poolName));
          const containerRes = await containerStub.fetch('http://container/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...job,
              ...(base64Input ? { base64Input } : {}),
            }),
          });
          if (!containerRes.ok) {
            throw new Error(`CF Container (${poolName}) HTTP ${containerRes.status}`);
          }
          const containerJson = (await containerRes.json().catch(() => ({}))) as {
            uploadedToR2?: boolean;
            outputBase64?: string;
            outputBytes?: number;
          };
          // Guarantee converted file is persisted to CONVERT_TEMP_R2 before container enters 1m idle countdown
          const persisted = await persistContainerOutputToR2({
            env,
            job,
            containerBody: containerJson,
            retentionSeconds,
          });
          await env.CONVERT_DB.prepare(
            'UPDATE conversion_jobs SET status = ?, r2_output_key = COALESCE(?, r2_output_key), output_bytes = COALESCE(?, output_bytes), updated_at = ? WHERE id = ?'
          )
            .bind('completed', persisted.r2OutputKey, persisted.outputBytes, new Date().toISOString(), job.jobId)
            .run();
        }
        msg.ack();
      } catch {
        msg.retry();
      }
    }
  },

  /**
   * Cron Trigger (runs every 15 minutes via wrangler.toml) enforcing strict 3-hour (180-minute / 10,800s)
   * server temporary file deletion on `vz-convert-temp` R2 bucket.
   */
  async scheduled(_controller: { cron: string; scheduledTime: number }, env: CfConvertEnv) {
    const retentionSeconds = Math.max(300, Number(env.TEMP_RETENTION_SECONDS || DEFAULT_TEMP_RETENTION_SECONDS));
    const cutoffMs = Date.now() - retentionSeconds * 1000;

    if (env.CONVERT_TEMP_R2.list && env.CONVERT_TEMP_R2.delete) {
      let cursor: string | undefined;
      do {
        const listed = await env.CONVERT_TEMP_R2.list({ prefix: 'temp/', cursor });
        const expiredKeys = listed.objects
          .filter((obj) => new Date(obj.uploaded).getTime() < cutoffMs)
          .map((obj) => obj.key);
        if (expiredKeys.length > 0) {
          await env.CONVERT_TEMP_R2.delete(expiredKeys);
        }
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
    }

    if (env.CONVERT_DB) {
      await ensureD1Schema(env.CONVERT_DB);
      const cutoffIso = new Date(cutoffMs).toISOString();
      await env.CONVERT_DB.prepare(
        `UPDATE conversion_jobs
         SET r2_output_key = NULL, updated_at = ?
         WHERE r2_output_key IS NOT NULL AND created_at < ?`
      )
        .bind(new Date().toISOString(), cutoffIso)
        .run();
    }
  },
};
