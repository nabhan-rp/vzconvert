import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAsyncConcurrencyLimiter,
  createSignedJobDownloadTicket,
  isTrackableRemoteQueueItem,
  MAX_CONCURRENT_CLOUD_UPLOADS,
  mergeQueueStatusWithD1Jobs,
  reconcileQueueItemWithServerJob,
  reconcileQueueItemWithTelemetry,
  redactServerJobForGuest,
  resolveCloudJobPollBudgetMs,
  resolveServerJobFileAvailability,
  verifySignedJobDownloadTicket,
} from './cloudJobSync';
import { resolveMediaContainerTimeoutMs } from './ffmpegMediaPipeline';
import type {
  ConversionQueueItem,
  JobQueueTelemetry,
  QueueStatusResponse,
  ServerConversionJob,
} from '../types/converter';

function makeBaseQueueItem(overrides: Partial<ConversionQueueItem> = {}): ConversionQueueItem {
  return {
    id: 'q_1',
    file: new File(['abc'], 'meet-sospen-ida.webm', { type: 'video/webm' }),
    sourceExt: 'webm',
    targetExt: '3gp',
    status: 'offloaded',
    lifecyclePhase: 'queued',
    progress: 100,
    remoteJobId: 'vzc_526cf1e9fd',
    tier: 'cf_container',
    options: {},
    queueTelemetry: {
      jobId: 'vzc_526cf1e9fd',
      poolKey: 'media',
      status: 'queued',
      priorityTier: 'sso_priority',
      agingBoosted: false,
      queuePosition: 1,
      totalWaitingInPool: 1,
      assignedSlot: null,
      usedWarmSlot: false,
      etaSeconds: 18,
      busySlots: 0,
      maxSlots: 4,
      warmIdleSlots: 2,
      updatedAt: '2026-12-13T11:46:34.853Z',
    },
    ...overrides,
  };
}

function makeServerJob(overrides: Partial<ServerConversionJob> = {}): ServerConversionJob {
  return {
    id: 'vzc_526cf1e9fd',
    sourceApp: 'portal',
    actorSub: 'sub_1',
    actorLegacySub: null,
    actorEmail: 'user@vz.gay',
    guestSessionId: null,
    inputFileName: 'meet-sospen-ida.webm',
    sourceFormat: 'webm',
    targetFormat: '3gp',
    inputBytes: 197_135_451,
    outputBytes: 61_018_339,
    executionTier: 'cf_container',
    status: 'completed',
    priorityTier: 'sso_priority',
    poolKey: 'media',
    assignedSlot: 1,
    ocrEnabled: false,
    ocrLanguage: null,
    r2InputKey: 'temp/inputs/vzc_526cf1e9fd/meet-sospen-ida.webm',
    r2OutputKey: 'temp/vzc_526cf1e9fd/meet-sospen-ida.3gp',
    durationMs: 254_701,
    notes: 'Diproses oleh Cloudflare MediaFfmpegContainer',
    retentionSeconds: 10_800,
    expiresAt: '2026-12-13T14:46:34.853Z',
    createdAt: '2026-12-13T11:46:34.853Z',
    updatedAt: '2026-12-13T11:51:01.000Z',
    ...overrides,
  };
}

test('resolveCloudJobPollBudgetMs exceeds Cloudflare container timeout for 188 MB and 512 MB videos', () => {
  const budgetSmall = resolveCloudJobPollBudgetMs(5 * 1024 * 1024);
  const budget188Mb = resolveCloudJobPollBudgetMs(197_135_451);
  const budget512Mb = resolveCloudJobPollBudgetMs(512 * 1024 * 1024);

  assert.ok(budgetSmall >= 300_000);
  assert.ok(
    budget188Mb > resolveMediaContainerTimeoutMs({ provider: 'cf_container', inputBytes: 197_135_451 })
  );
  assert.ok(
    budget512Mb > resolveMediaContainerTimeoutMs({ provider: 'cf_container', inputBytes: 512 * 1024 * 1024 })
  );
  assert.ok(budget512Mb <= 720_000);
});

test('isTrackableRemoteQueueItem keeps polling offloaded jobs stuck in queued/processing until completed or failed', () => {
  assert.equal(
    isTrackableRemoteQueueItem({ remoteJobId: 'vzc_1', status: 'offloaded', lifecyclePhase: 'queued' }),
    true
  );
  assert.equal(
    isTrackableRemoteQueueItem({ remoteJobId: 'vzc_1', status: 'offloaded', lifecyclePhase: 'processing' }),
    true
  );
  assert.equal(
    isTrackableRemoteQueueItem({ remoteJobId: 'vzc_1', status: 'converting', lifecyclePhase: 'processing' }),
    true
  );
  assert.equal(
    isTrackableRemoteQueueItem({ remoteJobId: 'vzc_1', status: 'offloaded', lifecyclePhase: 'completed' }),
    false
  );
  assert.equal(
    isTrackableRemoteQueueItem({ remoteJobId: 'vzc_1', status: 'offloaded', lifecyclePhase: 'process_failed' }),
    false
  );
});

test('reconcileQueueItemWithServerJob clears stale Antrean #1 and unlocks completed download metadata', () => {
  const stuckItem = makeBaseQueueItem();
  const completedJob = makeServerJob();

  const updated = reconcileQueueItemWithServerJob(stuckItem, completedJob);
  assert.equal(updated.status, 'offloaded');
  assert.equal(updated.lifecyclePhase, 'completed');
  assert.equal(updated.progress, 100);
  assert.equal(updated.remoteOutputBytes, 61_018_339);
  assert.equal(updated.remoteDurationMs, 254_701);
  assert.equal(updated.serverExpiresAt, '2026-12-13T14:46:34.853Z');
  assert.equal(updated.queueTelemetry?.status, 'completed');
  assert.equal(updated.queueTelemetry?.queuePosition, null);
  assert.equal(updated.queueTelemetry?.etaSeconds, 0);
});

test('reconcileQueueItemWithServerJob updates processing and failed transitions cleanly', () => {
  const item = makeBaseQueueItem({ status: 'converting', lifecyclePhase: 'queued', progress: 45 });
  const processing = reconcileQueueItemWithServerJob(
    item,
    makeServerJob({ status: 'processing', assignedSlot: 2, outputBytes: null, durationMs: null })
  );
  assert.equal(processing.status, 'converting');
  assert.equal(processing.lifecyclePhase, 'processing');
  assert.equal(processing.queueTelemetry?.queuePosition, null);
  assert.equal(processing.queueTelemetry?.assignedSlot, 2);

  const failed = reconcileQueueItemWithServerJob(
    processing,
    makeServerJob({ status: 'failed', notes: 'FFmpeg error detail' })
  );
  assert.equal(failed.status, 'error');
  assert.equal(failed.lifecyclePhase, 'process_failed');
  assert.equal(failed.error, 'FFmpeg error detail');
});

test('reconcileQueueItemWithTelemetry immediately exits queued phase on processing/completed telemetry', () => {
  const item = makeBaseQueueItem();
  const liveProc: JobQueueTelemetry = {
    jobId: 'vzc_526cf1e9fd',
    poolKey: 'media',
    status: 'processing',
    priorityTier: 'sso_priority',
    agingBoosted: false,
    queuePosition: 1,
    totalWaitingInPool: 0,
    assignedSlot: 1,
    usedWarmSlot: true,
    etaSeconds: 10,
    busySlots: 1,
    maxSlots: 4,
    warmIdleSlots: 1,
    updatedAt: '2026-12-13T11:47:00.000Z',
  };
  const proc = reconcileQueueItemWithTelemetry(item, liveProc);
  assert.equal(proc.status, 'converting');
  assert.equal(proc.lifecyclePhase, 'processing');
  assert.equal(proc.queueTelemetry?.queuePosition, null);

  const done = reconcileQueueItemWithTelemetry(proc, {
    ...liveProc,
    status: 'completed',
  });
  assert.equal(done.status, 'offloaded');
  assert.equal(done.lifecyclePhase, 'completed');
  assert.equal(done.queueTelemetry?.etaSeconds, 0);
});

test('mergeQueueStatusWithD1Jobs synthesizes completed status after Durable Object slot release', () => {
  const doStatus: QueueStatusResponse = {
    timestamp: '2026-12-13T11:53:00.000Z',
    pools: {
      office: {
        poolKey: 'office',
        label: { id: 'Dokumen', en: 'Docs' },
        instanceType: 'basic',
        sleepAfterSec: 60,
        maxSlots: 8,
        cloudflareMaxSlots: 4,
        azureMaxSlots: 4,
        hybridEnabled: true,
        busySlots: 0,
        cloudflareBusySlots: 0,
        azureBusySlots: 0,
        warmIdleSlots: 0,
        coldIdleSlots: 8,
        waitingCount: 0,
        ssoWaitingCount: 0,
        avgDurationSec: 8,
        isFull: false,
        slots: [],
      },
      asset: {
        poolKey: 'asset',
        label: { id: 'Gambar', en: 'Assets' },
        instanceType: 'basic',
        sleepAfterSec: 60,
        maxSlots: 8,
        cloudflareMaxSlots: 4,
        azureMaxSlots: 4,
        hybridEnabled: true,
        busySlots: 0,
        cloudflareBusySlots: 0,
        azureBusySlots: 0,
        warmIdleSlots: 0,
        coldIdleSlots: 8,
        waitingCount: 0,
        ssoWaitingCount: 0,
        avgDurationSec: 5,
        isFull: false,
        slots: [],
      },
      media: {
        poolKey: 'media',
        label: { id: 'Media', en: 'Media' },
        instanceType: 'standard-2',
        sleepAfterSec: 45,
        maxSlots: 4,
        cloudflareMaxSlots: 2,
        azureMaxSlots: 2,
        hybridEnabled: true,
        busySlots: 0,
        cloudflareBusySlots: 0,
        azureBusySlots: 0,
        warmIdleSlots: 0,
        coldIdleSlots: 4,
        waitingCount: 0,
        ssoWaitingCount: 0,
        avgDurationSec: 18,
        isFull: false,
        slots: [],
      },
      niche: {
        poolKey: 'niche',
        label: { id: 'Niche', en: 'Niche' },
        instanceType: 'standard-1',
        sleepAfterSec: 45,
        maxSlots: 4,
        cloudflareMaxSlots: 2,
        azureMaxSlots: 2,
        hybridEnabled: true,
        busySlots: 0,
        cloudflareBusySlots: 0,
        azureBusySlots: 0,
        warmIdleSlots: 0,
        coldIdleSlots: 4,
        waitingCount: 0,
        ssoWaitingCount: 0,
        avgDurationSec: 14,
        isFull: false,
        slots: [],
      },
    },
    jobs: {},
  };

  const merged = mergeQueueStatusWithD1Jobs(doStatus, {
    vzc_526cf1e9fd: makeServerJob(),
  });
  const telemetry = merged.jobs['vzc_526cf1e9fd'];
  assert.ok(telemetry);
  assert.equal(telemetry.status, 'completed');
  assert.equal(telemetry.queuePosition, null);
  assert.equal(telemetry.assignedSlot, 1);
  assert.equal(telemetry.etaSeconds, 0);
});

test('signed job download ticket validates scoped jobId and expiration strictly', async () => {
  const secret = 'test-hmac-secret-vzconvert';
  const nowSec = 1_765_000_000;
  const ticket = await createSignedJobDownloadTicket({
    jobId: 'vzc_526cf1e9fd',
    expiresAtEpochSec: nowSec + 120,
    secret,
  });

  assert.equal(
    await verifySignedJobDownloadTicket({
      token: ticket,
      jobId: 'vzc_526cf1e9fd',
      secret,
      nowEpochSec: nowSec + 30,
    }),
    true
  );
  assert.equal(
    await verifySignedJobDownloadTicket({
      token: ticket,
      jobId: 'vzc_otherjob',
      secret,
      nowEpochSec: nowSec + 30,
    }),
    false
  );
  assert.equal(
    await verifySignedJobDownloadTicket({
      token: ticket,
      jobId: 'vzc_526cf1e9fd',
      secret,
      nowEpochSec: nowSec + 121,
    }),
    false
  );
});

test('redactServerJobForGuest strips sensitive keys while keeping Download and Share active for live server outputs', () => {
  const rawJob = makeServerJob({
    actorSub: 'sub_secret',
    actorEmail: 'member@vz.gay',
    guestSessionId: 'gs_123456',
    r2InputKey: 'temp/inputs/vzc_526cf1e9fd/in.mp4',
    r2OutputKey: 'temp/vzc_526cf1e9fd/out.webm',
    sourceSha256: 'deadbeef'.repeat(8),
    expiresAt: '2026-12-13T14:46:34.853Z',
  });

  const redacted = redactServerJobForGuest(rawJob);
  assert.equal(redacted.actorSub, null);
  assert.equal(redacted.actorLegacySub, null);
  assert.equal(redacted.actorEmail, null);
  assert.equal(redacted.guestSessionId, null);
  assert.equal(redacted.r2InputKey, null);
  assert.equal(redacted.r2OutputKey, null);
  assert.equal(redacted.sourceSha256, null);
  assert.equal(redacted.hasInputFile, true);
  assert.equal(redacted.hasOutputFile, true);

  const liveNow = Date.parse('2026-12-13T12:00:00.000Z');
  const availability = resolveServerJobFileAvailability(redacted, liveNow);
  assert.equal(availability.isLocalOnly, false);
  assert.equal(availability.expired, false);
  assert.equal(availability.hasActiveServerFile, true);
  assert.equal(availability.isPurgedFromServer, false);

  const expiredNow = Date.parse('2026-12-13T15:00:00.000Z');
  const expiredAvail = resolveServerJobFileAvailability(redacted, expiredNow);
  assert.equal(expiredAvail.expired, true);
  assert.equal(expiredAvail.hasActiveServerFile, false);
  assert.equal(expiredAvail.isPurgedFromServer, true);

  const purgedJob = redactServerJobForGuest(
    makeServerJob({ r2InputKey: null, r2OutputKey: null, status: 'completed' })
  );
  const purgedAvail = resolveServerJobFileAvailability(purgedJob, liveNow);
  assert.equal(purgedAvail.hasOutputFile, false);
  assert.equal(purgedAvail.hasActiveServerFile, false);
  assert.equal(purgedAvail.isPurgedFromServer, true);

  const localJob = redactServerJobForGuest(
    makeServerJob({
      executionTier: 'browser_edge',
      r2InputKey: null,
      r2OutputKey: null,
      status: 'completed',
    })
  );
  const localAvail = resolveServerJobFileAvailability(localJob, liveNow);
  assert.equal(localAvail.isLocalOnly, true);
  assert.equal(localAvail.hasActiveServerFile, false);
  assert.equal(localAvail.isPurgedFromServer, false);
});

test('createAsyncConcurrencyLimiter caps simultaneous cloud uploads and handles AbortSignal without leaking permits', async () => {
  assert.equal(MAX_CONCURRENT_CLOUD_UPLOADS, 2);
  const limiter = createAsyncConcurrencyLimiter(MAX_CONCURRENT_CLOUD_UPLOADS);
  let active = 0;
  let peakActive = 0;
  const completed: number[] = [];

  const runTask = async (id: number, signal?: AbortSignal) => {
    const release = await limiter.acquire(signal);
    active += 1;
    peakActive = Math.max(peakActive, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 12));
      completed.push(id);
    } finally {
      active -= 1;
      release();
    }
  };

  const abortCtrl = new AbortController();
  const tasks = [
    runTask(1),
    runTask(2),
    runTask(3, abortCtrl.signal).catch((err) => err),
    runTask(4),
    runTask(5),
  ];

  // Cancel queued task #3 before it acquires a permit
  abortCtrl.abort();

  const results = await Promise.all(tasks);
  assert.equal(peakActive, 2);
  assert.ok(results[2] instanceof Error && results[2].name === 'AbortError');
  assert.deepEqual(completed.sort(), [1, 2, 4, 5]);
  assert.deepEqual(limiter.getStats(), { active: 0, queued: 0 });
});

