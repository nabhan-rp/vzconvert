import type {
  ContainerPoolKey,
  ConversionQueueItem,
  ExecutionTier,
  JobQueueTelemetry,
  QueueStatusResponse,
  ServerConversionJob,
} from '../types/converter';
import { resolveMediaContainerTimeoutMs } from './ffmpegMediaPipeline';
import { isShareExpired } from './shareLinkConfig';

/**
 * Outputs larger than 48 MiB stream directly via native browser downloads (`/download?dt=...`)
 * rather than buffering an extra copy inside a JS `Blob` on foreground/background completion.
 */
export const MAX_INLINE_BLOB_DOWNLOAD_BYTES = 48 * 1024 * 1024;

export const DEFAULT_JOB_DOWNLOAD_TICKET_TTL_SECONDS = 120;

/**
 * Hard cap on simultaneous browser-to-server cloud file uploads during bulk conversions
 * so uplink bandwidth is not starved across dozens of parallel streams while uploaded jobs
 * convert concurrently across the Cloudflare + Azure hybrid pool.
 */
export const MAX_CONCURRENT_CLOUD_UPLOADS = 2;

const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function signHmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payload));
  return bytesToHex(new Uint8Array(sig));
}

/**
 * Creates a short-lived HMAC-SHA256 ticket authorizing native browser streaming download
 * on `GET /api/v1/convert/jobs/:id/download?dt=...` after auth & ownership have been verified.
 */
export async function createSignedJobDownloadTicket(params: {
  jobId: string;
  expiresAtEpochSec: number;
  secret: string;
}): Promise<string> {
  const payload = `vz-dl-v1|${params.jobId}|${params.expiresAtEpochSec}`;
  const sig = await signHmacSha256Hex(params.secret, payload);
  return `${params.expiresAtEpochSec}.${sig}`;
}

export async function verifySignedJobDownloadTicket(params: {
  token: string | null | undefined;
  jobId: string;
  secret: string;
  nowEpochSec?: number;
}): Promise<boolean> {
  if (!params.token || !params.secret || !params.jobId) return false;
  const dotIdx = params.token.indexOf('.');
  if (dotIdx <= 0) return false;
  const expSec = Number(params.token.slice(0, dotIdx));
  const providedSig = params.token.slice(dotIdx + 1).trim();
  const nowSec = params.nowEpochSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expSec) || expSec < nowSec || !providedSig) {
    return false;
  }
  const payload = `vz-dl-v1|${params.jobId}|${expSec}`;
  const expectedSig = await signHmacSha256Hex(params.secret, payload);
  return timingSafeHexEqual(providedSig, expectedSig);
}

/**
 * Computes how long the active foreground polling loop should wait for a server job
 * before delegating to the continuous background reconciler.
 * Always stays comfortably above `resolveMediaContainerTimeoutMs('cf_container')` +
 * Azure failover + queue wait margin so large 64–768 MB transcodes never time out early at 180s.
 */
export function resolveCloudJobPollBudgetMs(
  inputBytes?: number | null,
  _tier?: ExecutionTier
): number {
  const bytes = Math.max(0, Number(inputBytes || 0));
  const cfBudgetMs = resolveMediaContainerTimeoutMs({
    provider: 'cf_container',
    inputBytes: bytes,
  });
  const overheadMarginMs = bytes >= 64 * 1024 * 1024 ? 180_000 : 120_000;
  return Math.max(300_000, Math.min(720_000, cfBudgetMs + overheadMarginMs));
}

/**
 * Returns true if a queue item still needs active background reconciliation with D1 / DO telemetry.
 * Notably includes `offloaded` items whose `lifecyclePhase` is still `queued` or `processing`
 * (so items never freeze indefinitely in `Dalam antrean` once the active polling loop ends).
 */
export function isTrackableRemoteQueueItem(item: Pick<
  ConversionQueueItem,
  'remoteJobId' | 'status' | 'lifecyclePhase'
>): boolean {
  if (!item.remoteJobId) return false;
  if (item.status === 'converting') return true;
  if (item.status === 'offloaded') {
    return item.lifecyclePhase !== 'completed' && item.lifecyclePhase !== 'process_failed';
  }
  return false;
}

/**
 * Pure reconciliation of a frontend `ConversionQueueItem` against authoritative D1 `ServerConversionJob`.
 */
export function reconcileQueueItemWithServerJob(
  item: ConversionQueueItem,
  serverJob: ServerConversionJob
): ConversionQueueItem {
  if (!item.remoteJobId || item.remoteJobId !== serverJob.id) {
    return item;
  }

  const nextExpiresAt = serverJob.expiresAt ?? item.serverExpiresAt ?? null;
  const nextRetentionSec = serverJob.retentionSeconds ?? item.serverRetentionSeconds ?? null;
  const nextProbedBytes =
    typeof serverJob.inputBytes === 'number' && serverJob.inputBytes > 0
      ? Math.max(item.remoteProbedSizeBytes ?? 0, serverJob.inputBytes)
      : item.remoteProbedSizeBytes ?? null;

  if (serverJob.status === 'completed') {
    const resolvedOutputBytes = serverJob.outputBytes ?? item.remoteOutputBytes ?? item.result?.outputBytes ?? null;
    const resolvedDurationMs = serverJob.durationMs ?? item.remoteDurationMs ?? item.result?.durationMs ?? null;
    const clearedTelemetry: JobQueueTelemetry | undefined = item.queueTelemetry
      ? {
          ...item.queueTelemetry,
          status: 'completed',
          queuePosition: null,
          etaSeconds: 0,
          assignedSlot: serverJob.assignedSlot ?? item.queueTelemetry.assignedSlot,
          updatedAt: serverJob.updatedAt || item.queueTelemetry.updatedAt,
        }
      : undefined;

    if (item.status === 'completed' && item.result) {
      return {
        ...item,
        lifecyclePhase: 'completed',
        progress: 100,
        serverExpiresAt: nextExpiresAt,
        serverRetentionSeconds: nextRetentionSec,
        remoteProbedSizeBytes: nextProbedBytes,
        remoteOutputBytes: resolvedOutputBytes,
        remoteDurationMs: resolvedDurationMs,
        queueTelemetry: clearedTelemetry,
        error: undefined,
      };
    }

    return {
      ...item,
      status: 'offloaded',
      lifecyclePhase: 'completed',
      progress: 100,
      serverExpiresAt: nextExpiresAt,
      serverRetentionSeconds: nextRetentionSec,
      remoteProbedSizeBytes: nextProbedBytes,
      remoteOutputBytes: resolvedOutputBytes,
      remoteDurationMs: resolvedDurationMs,
      queueTelemetry: clearedTelemetry,
      error: undefined,
    };
  }

  if (serverJob.status === 'failed') {
    const cancelledByUser = Boolean(
      serverJob.notes && /dibatalkan oleh pengguna|cancelled/i.test(serverJob.notes)
    );
    const clearedTelemetry: JobQueueTelemetry | undefined = item.queueTelemetry
      ? {
          ...item.queueTelemetry,
          status: 'failed',
          queuePosition: null,
          etaSeconds: 0,
          updatedAt: serverJob.updatedAt || item.queueTelemetry.updatedAt,
        }
      : undefined;

    if (cancelledByUser) {
      return {
        ...item,
        status: 'ready',
        lifecyclePhase: 'cancelled',
        progress: 0,
        uploadedBytes: 0,
        queueTelemetry: clearedTelemetry,
        error: undefined,
      };
    }

    return {
      ...item,
      status: 'error',
      lifecyclePhase: 'process_failed',
      progress: 0,
      serverExpiresAt: nextExpiresAt,
      serverRetentionSeconds: nextRetentionSec,
      queueTelemetry: clearedTelemetry,
      error:
        serverJob.notes ||
        'Konversi berkas di server gagal diproses. Pastikan berkas sumber tidak rusak dan coba lagi.',
    };
  }

  if (serverJob.status === 'processing') {
    const nextTelemetry: JobQueueTelemetry | undefined = item.queueTelemetry
      ? {
          ...item.queueTelemetry,
          status: 'processing',
          queuePosition: null,
          etaSeconds: 0,
          assignedSlot: serverJob.assignedSlot ?? item.queueTelemetry.assignedSlot,
          updatedAt: serverJob.updatedAt || item.queueTelemetry.updatedAt,
        }
      : undefined;
    return {
      ...item,
      status: 'converting',
      lifecyclePhase: 'processing',
      progress: Math.max(item.progress, 70),
      serverExpiresAt: nextExpiresAt,
      serverRetentionSeconds: nextRetentionSec,
      remoteProbedSizeBytes: nextProbedBytes,
      queueTelemetry: nextTelemetry,
      error: undefined,
    };
  }

  // queued / offloaded still waiting on server
  return {
    ...item,
    status: item.status === 'offloaded' ? 'offloaded' : 'converting',
    lifecyclePhase: 'queued',
    progress: Math.max(item.progress, 45),
    serverExpiresAt: nextExpiresAt,
    serverRetentionSeconds: nextRetentionSec,
    remoteProbedSizeBytes: nextProbedBytes,
  };
}

/**
 * Pure reconciliation of a frontend `ConversionQueueItem` against live `/api/v1/queue/status` telemetry.
 */
export function reconcileQueueItemWithTelemetry(
  item: ConversionQueueItem,
  live: JobQueueTelemetry
): ConversionQueueItem {
  if (!item.remoteJobId || item.remoteJobId !== live.jobId) {
    return item;
  }

  if (live.status === 'completed') {
    const cleanTelemetry: JobQueueTelemetry = {
      ...live,
      queuePosition: null,
      etaSeconds: 0,
    };
    if (item.status === 'completed' && item.result) {
      return {
        ...item,
        lifecyclePhase: 'completed',
        progress: 100,
        queueTelemetry: cleanTelemetry,
      };
    }
    return {
      ...item,
      status: 'offloaded',
      lifecyclePhase: 'completed',
      progress: 100,
      queueTelemetry: cleanTelemetry,
      error: undefined,
    };
  }

  if (live.status === 'failed') {
    return {
      ...item,
      status: 'error',
      lifecyclePhase: 'process_failed',
      progress: 0,
      queueTelemetry: {
        ...live,
        queuePosition: null,
        etaSeconds: 0,
      },
      error: item.error || 'Konversi berkas di server tidak berhasil.',
    };
  }

  if (live.status === 'processing') {
    const normalizedTelemetry: JobQueueTelemetry = {
      ...live,
      queuePosition: null,
    };
    return {
      ...item,
      status: 'converting',
      lifecyclePhase: 'processing',
      progress: Math.max(item.progress, 70),
      queueTelemetry: normalizedTelemetry,
      error: undefined,
    };
  }

  // live.status === 'queued'
  if (item.status === 'completed' || item.status === 'error') {
    return item;
  }
  return {
    ...item,
    status: item.status === 'offloaded' ? 'offloaded' : 'converting',
    lifecyclePhase: 'queued',
    progress: Math.max(item.progress, 45),
    queueTelemetry: live,
  };
}

/**
 * Merges authoritative D1 job statuses into the Durable Object `/api/v1/queue/status` snapshot
 * so callers never see omitted or stale `queued` telemetry once a job finishes and its DO slot is released.
 */
export function mergeQueueStatusWithD1Jobs(
  statusResp: QueueStatusResponse,
  d1JobsById: Record<string, ServerConversionJob>
): QueueStatusResponse {
  const nextJobs: Record<string, JobQueueTelemetry> = { ...(statusResp.jobs || {}) };

  for (const [jobId, job] of Object.entries(d1JobsById)) {
    const existing = nextJobs[jobId];
    const poolKey: ContainerPoolKey =
      (job.poolKey && statusResp.pools[job.poolKey] ? job.poolKey : existing?.poolKey) || 'office';
    const poolSnap = statusResp.pools[poolKey];

    if (job.status === 'completed' || job.status === 'failed') {
      nextJobs[jobId] = {
        jobId,
        poolKey,
        status: job.status,
        priorityTier: job.priorityTier || existing?.priorityTier || 'standard',
        agingBoosted: false,
        queuePosition: null,
        totalWaitingInPool: poolSnap?.waitingCount ?? existing?.totalWaitingInPool ?? 0,
        assignedSlot: job.assignedSlot ?? existing?.assignedSlot ?? null,
        usedWarmSlot: existing?.usedWarmSlot ?? false,
        etaSeconds: 0,
        busySlots: poolSnap?.busySlots ?? existing?.busySlots ?? 0,
        maxSlots: poolSnap?.maxSlots ?? existing?.maxSlots ?? 1,
        warmIdleSlots: poolSnap?.warmIdleSlots ?? existing?.warmIdleSlots ?? 0,
        updatedAt: job.updatedAt || existing?.updatedAt || statusResp.timestamp,
      };
      continue;
    }

    if (job.status === 'processing' && (!existing || existing.status === 'queued')) {
      nextJobs[jobId] = {
        jobId,
        poolKey,
        status: 'processing',
        priorityTier: job.priorityTier || existing?.priorityTier || 'standard',
        agingBoosted: existing?.agingBoosted ?? false,
        queuePosition: null,
        totalWaitingInPool: poolSnap?.waitingCount ?? existing?.totalWaitingInPool ?? 0,
        assignedSlot: existing?.assignedSlot ?? job.assignedSlot ?? 1,
        usedWarmSlot: existing?.usedWarmSlot ?? false,
        etaSeconds: existing?.etaSeconds ?? 0,
        busySlots: poolSnap?.busySlots ?? existing?.busySlots ?? 0,
        maxSlots: poolSnap?.maxSlots ?? existing?.maxSlots ?? 1,
        warmIdleSlots: poolSnap?.warmIdleSlots ?? existing?.warmIdleSlots ?? 0,
        updatedAt: job.updatedAt || existing?.updatedAt || statusResp.timestamp,
      };
    }
  }

  return {
    ...statusResp,
    jobs: nextJobs,
  };
}

/**
 * Redacts sensitive internal identity and storage path fields on guest-scoped job responses
 * while preserving safe boolean availability flags (`hasInputFile`, `hasOutputFile`) so the
 * history UI still renders active retention timers, Download, and Share controls for live R2 outputs.
 */
export function redactServerJobForGuest(job: ServerConversionJob): ServerConversionJob {
  const hasInputFile =
    typeof job.hasInputFile === 'boolean' ? job.hasInputFile : Boolean(job.r2InputKey);
  const hasOutputFile =
    typeof job.hasOutputFile === 'boolean' ? job.hasOutputFile : Boolean(job.r2OutputKey);

  return {
    ...job,
    actorSub: null,
    actorLegacySub: null,
    actorEmail: null,
    guestSessionId: null,
    r2InputKey: null,
    r2OutputKey: null,
    hasInputFile,
    hasOutputFile,
    sourceSha256: null,
  };
}

export interface ServerJobFileAvailability {
  hasInputFile: boolean;
  hasOutputFile: boolean;
  isLocalOnly: boolean;
  expired: boolean;
  hasActiveServerFile: boolean;
  isPurgedFromServer: boolean;
}

/**
 * Determines whether a `ServerConversionJob` has an active downloadable/shareable server file,
 * is browser-local only, or has been purged/expired from temporary storage.
 * Works identically for both authenticated (raw key present) and redacted guest jobs (`hasOutputFile` boolean).
 */
export function resolveServerJobFileAvailability(
  job: Pick<
    ServerConversionJob,
    'executionTier' | 'status' | 'r2InputKey' | 'r2OutputKey' | 'hasInputFile' | 'hasOutputFile' | 'expiresAt'
  >,
  nowMs = Date.now()
): ServerJobFileAvailability {
  const hasInputFile =
    typeof job.hasInputFile === 'boolean' ? job.hasInputFile : Boolean(job.r2InputKey);
  const hasOutputFile =
    typeof job.hasOutputFile === 'boolean' ? job.hasOutputFile : Boolean(job.r2OutputKey);
  const isLocalOnly = job.executionTier === 'browser_edge' && !hasOutputFile && !hasInputFile;
  const expired = job.expiresAt ? isShareExpired(job.expiresAt, nowMs) : false;
  const hasActiveServerFile = !isLocalOnly && !expired && hasOutputFile;
  const isPurgedFromServer =
    !isLocalOnly && (expired || (job.status === 'completed' && !hasOutputFile && !hasInputFile));

  return {
    hasInputFile,
    hasOutputFile,
    isLocalOnly,
    expired,
    hasActiveServerFile,
    isPurgedFromServer,
  };
}

export interface AsyncConcurrencyLimiter {
  acquire: (signal?: AbortSignal) => Promise<() => void>;
  getStats: () => { active: number; queued: number };
}

/**
 * FIFO abort-aware async semaphore that caps simultaneous heavy operations (e.g. cloud file uploads).
 * If a waiting caller's `AbortSignal` fires before a permit is granted, it is removed immediately
 * without leaking permits.
 */
export function createAsyncConcurrencyLimiter(maxConcurrent: number): AsyncConcurrencyLimiter {
  const limit = Math.max(1, Math.floor(maxConcurrent));
  let active = 0;
  const waiters: Array<() => void> = [];

  const createReleaser = (): (() => void) => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      while (active < limit && waiters.length > 0) {
        const next = waiters.shift();
        if (next) {
          next();
          break;
        }
      }
    };
  };

  return {
    acquire(signal?: AbortSignal): Promise<() => void> {
      if (signal?.aborted) {
        return Promise.reject(new DOMException('Upload dibatalkan oleh pengguna.', 'AbortError'));
      }
      if (active < limit) {
        active += 1;
        return Promise.resolve(createReleaser());
      }
      return new Promise<() => void>((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          const idx = waiters.indexOf(grant);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new DOMException('Upload dibatalkan oleh pengguna.', 'AbortError'));
        };
        const grant = () => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          active += 1;
          resolve(createReleaser());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiters.push(grant);
      });
    },
    getStats() {
      return { active, queued: waiters.length };
    },
  };
}
