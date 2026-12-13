import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSignedJobDownloadTicket,
  isTrackableRemoteQueueItem,
  mergeQueueStatusWithD1Jobs,
  reconcileQueueItemWithServerJob,
  reconcileQueueItemWithTelemetry,
  resolveCloudJobPollBudgetMs,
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
