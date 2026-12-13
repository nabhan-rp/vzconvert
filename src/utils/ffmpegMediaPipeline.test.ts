import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFfmpegTranscodeArgs,
  formatCompactHybridError,
  isNonInfraMediaInputError,
  LARGE_GIF_COMPACT_WIDTH_BYTES,
  LARGE_MEDIA_FAST_PRESET_BYTES,
  resolveMediaContainerTimeoutMs,
  WORKER_SAFE_INLINE_BASE64_BYTES,
} from './ffmpegMediaPipeline';
import {
  createInitialRouterState,
  executeWithHybridFfmpegFailover,
} from './ffmpegRouter';

function hasFlagPair(args: string[], flag: string, value: string): boolean {
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === flag && args[i + 1] === value) return true;
  }
  return false;
}

function getFlagValue(args: string[], flag: string): string | null {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}

describe('buildFfmpegTranscodeArgs — VFR WebM, large video presets & stream safety', () => {
  it('fixes Chrome MediaRecorder WebM -> MP4 (1000 tbn) with -fps_mode vfr, muxing queue & safe stream mapping', () => {
    const args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/in.webm',
      outputPath: '/tmp/out.mp4',
      targetFormat: 'mp4',
      inputBytes: 3.28 * 1024 * 1024,
      cpuCount: 2,
    });

    assert.equal(hasFlagPair(args, '-fflags', '+genpts+discardcorrupt'), true);
    assert.equal(hasFlagPair(args, '-max_muxing_queue_size', '4096'), true);
    assert.equal(hasFlagPair(args, '-map', '0:v:0?'), true);
    assert.equal(hasFlagPair(args, '-map', '0:a:0?'), true);
    assert.equal(args.includes('-sn'), true);
    assert.equal(args.includes('-dn'), true);
    assert.equal(hasFlagPair(args, '-fps_mode', 'vfr'), true);
    assert.equal(hasFlagPair(args, '-c:v', 'libx264'), true);
    assert.equal(hasFlagPair(args, '-preset', 'veryfast'), true);
    assert.equal(hasFlagPair(args, '-pix_fmt', 'yuv420p'), true);
    assert.equal(hasFlagPair(args, '-movflags', '+faststart'), true);
    assert.equal(args.at(-1), '/tmp/out.mp4');
  });

  it('switches to superfast preset and caps threads <= 4 on large videos (>= 64 MiB)', () => {
    const args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/big.mkv',
      outputPath: '/tmp/big.mp4',
      targetFormat: 'mp4',
      inputBytes: LARGE_MEDIA_FAST_PRESET_BYTES + 1024,
      cpuCount: 16,
    });

    assert.equal(hasFlagPair(args, '-preset', 'superfast'), true);
    assert.equal(hasFlagPair(args, '-threads', '4'), true);
    assert.equal(hasFlagPair(args, '-fps_mode', 'vfr'), true);
  });

  it('optimizes huge video -> GIF (>= 100 MiB) with 10fps, 480px cap, bilinear scale, and no audio', () => {
    const args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/VID_20260615_171038.mp4',
      outputPath: '/tmp/out.gif',
      targetFormat: 'gif',
      inputBytes: 338.9 * 1024 * 1024,
      cpuCount: 2,
    });

    assert.ok(338.9 * 1024 * 1024 >= LARGE_GIF_COMPACT_WIDTH_BYTES);
    assert.equal(args.includes('-an'), true);
    assert.equal(hasFlagPair(args, '-map', '0:a:0?'), false);
    const vf = getFlagValue(args, '-vf') || '';
    assert.match(vf, /fps=10/);
    assert.match(vf, /scale=min\(480\\,iw\):-2:flags=bilinear/);
  });

  it('caps legacy CFR containers (avi, wmv, 3gp) at 30 fps when user leaves FPS on Original', () => {
    for (const fmt of ['avi', 'wmv', '3gp', 'ogv']) {
      const args = buildFfmpegTranscodeArgs({
        inputPath: '/tmp/tab.webm',
        outputPath: `/tmp/out.${fmt}`,
        targetFormat: fmt,
        inputBytes: 5 * 1024 * 1024,
      });
      assert.equal(hasFlagPair(args, '-fps_mode', 'cfr'), true, `expected -fps_mode cfr for ${fmt}`);
      assert.equal(hasFlagPair(args, '-r', '30'), true, `expected -r 30 cap for ${fmt}`);
    }
  });

  it('enforces explicit user-selected FPS with -fps_mode cfr', () => {
    const args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/in.webm',
      outputPath: '/tmp/out.mp4',
      targetFormat: 'mp4',
      options: { videoFps: 60 },
    });

    assert.equal(hasFlagPair(args, '-fps_mode', 'cfr'), true);
    assert.equal(hasFlagPair(args, '-r', '60'), true);
  });

  it('configures VP9 and AV1 with multi-threaded fast realtime flags so containers do not stall', () => {
    const vp9Args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/in.mp4',
      outputPath: '/tmp/out.webm',
      targetFormat: 'webm',
      inputBytes: 120 * 1024 * 1024,
    });
    assert.equal(hasFlagPair(vp9Args, '-c:v', 'libvpx-vp9'), true);
    assert.equal(hasFlagPair(vp9Args, '-deadline', 'realtime'), true);
    assert.equal(hasFlagPair(vp9Args, '-cpu-used', '7'), true);
    assert.equal(hasFlagPair(vp9Args, '-row-mt', '1'), true);

    const av1Args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/in.mp4',
      outputPath: '/tmp/out.mp4',
      targetFormat: 'mp4',
      options: { videoCodec: 'av1' },
    });
    assert.equal(hasFlagPair(av1Args, '-c:v', 'libaom-av1'), true);
    assert.equal(hasFlagPair(av1Args, '-cpu-used', '8'), true);
    assert.equal(hasFlagPair(av1Args, '-row-mt', '1'), true);
  });

  it('builds safe audio-only pipelines with -vn -sn -dn', () => {
    const args = buildFfmpegTranscodeArgs({
      inputPath: '/tmp/in.mp4',
      outputPath: '/tmp/out.mp3',
      targetFormat: 'mp3',
      options: { audioBitrate: '192k', sampleRate: 44100 },
    });
    assert.equal(hasFlagPair(args, '-map', '0:a:0?'), true);
    assert.equal(args.includes('-vn'), true);
    assert.equal(args.includes('-sn'), true);
    assert.equal(args.includes('-dn'), true);
    assert.equal(hasFlagPair(args, '-c:a', 'libmp3lame'), true);
    assert.equal(hasFlagPair(args, '-b:a', '192k'), true);
  });
});

describe('resolveMediaContainerTimeoutMs — size-aware CF vs Azure timeout budgets', () => {
  it('scales Cloudflare MediaFfmpegContainer timeouts up to 9 min for huge videos', () => {
    assert.equal(
      resolveMediaContainerTimeoutMs({ provider: 'cf_container', inputBytes: 10 * 1024 * 1024 }),
      240_000
    );
    assert.equal(
      resolveMediaContainerTimeoutMs({ provider: 'cf_container', inputBytes: 120 * 1024 * 1024 }),
      420_000
    );
    assert.equal(
      resolveMediaContainerTimeoutMs({ provider: 'cf_container', inputBytes: 400 * 1024 * 1024 }),
      540_000
    );
  });

  it('keeps Azure Container Apps timeout safely below 240s Consumption Envoy ingress cap', () => {
    assert.equal(
      resolveMediaContainerTimeoutMs({ provider: 'azure_worker', inputBytes: 5 * 1024 * 1024 }),
      195_000
    );
    assert.equal(
      resolveMediaContainerTimeoutMs({ provider: 'azure_worker', inputBytes: 500 * 1024 * 1024, configuredTimeoutMs: 600_000 }),
      225_000
    );
    assert.ok(WORKER_SAFE_INLINE_BASE64_BYTES <= 4 * 1024 * 1024);
  });
});

describe('isNonInfraMediaInputError & Hybrid FFmpeg Circuit Breaker Protection', () => {
  it('classifies corrupt user media separately from transient engine/timeout/R2 infrastructure faults', () => {
    assert.equal(isNonInfraMediaInputError('ffmpeg failed: Invalid data found when processing input'), true);
    assert.equal(isNonInfraMediaInputError('moov atom not found'), true);
    assert.equal(isNonInfraMediaInputError('Output file does not contain any stream'), true);

    assert.equal(isNonInfraMediaInputError('The operation was aborted'), false);
    assert.equal(isNonInfraMediaInputError('Azure Media Worker HTTP 504: Gateway Timeout'), false);
    assert.equal(isNonInfraMediaInputError('Failed downloading input from R2 stream (HTTP 502)'), false);
    assert.equal(isNonInfraMediaInputError('Cannot allocate memory (Killed)'), false);
  });

  it('does NOT open circuit breaker or burn backup engine on deterministic invalid user media', async () => {
    const state = createInitialRouterState();
    const called: string[] = [];

    const outcome = await executeWithHybridFfmpegFailover({
      state,
      mode: 'cf_primary_azure_fallback',
      cfConfigured: true,
      azureConfigured: true,
      nowMs: 1_000_000,
      executor: async (engine) => {
        called.push(engine);
        throw new Error('FFmpeg error: Invalid data found when processing input');
      },
    });

    assert.equal(outcome.ok, false);
    assert.deepEqual(called, ['cf_container']);
    assert.equal(state.engines.cf_container.openUntilMs, 0);
    assert.equal(state.engines.cf_container.consecutiveFailures, 0);
    assert.equal(state.engines.azure_worker.openUntilMs, 0);
  });

  it('fails over cleanly and opens circuit breaker on infrastructure/timeout failures', async () => {
    const state = createInitialRouterState();
    const called: string[] = [];

    const outcome = await executeWithHybridFfmpegFailover({
      state,
      mode: 'cf_primary_azure_fallback',
      cfConfigured: true,
      azureConfigured: true,
      nowMs: 2_000_000,
      executor: async (engine) => {
        called.push(engine);
        if (engine === 'cf_container') {
          throw new Error('The operation was aborted');
        }
        return { ok: true };
      },
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.engineUsed, 'azure_worker');
    assert.equal(outcome.didFailover, true);
    assert.deepEqual(called, ['cf_container', 'azure_worker']);
    assert.ok(state.engines.cf_container.openUntilMs > 2_000_000);
    assert.equal(state.engines.azure_worker.openUntilMs, 0);
  });

  it('formats compact dual-engine failure summary keeping both CF and Azure reasons visible', () => {
    const msg = formatCompactHybridError([
      { engine: 'cf_container', error: 'The operation was aborted after 240s waiting for MediaFfmpegContainer '.repeat(3) },
      { engine: 'azure_worker', error: 'Azure Media Worker HTTP 500: FFmpeg exited with code 1 while muxing packet' },
    ], 240);

    assert.ok(msg.length <= 240);
    assert.match(msg, /^CF:/);
    assert.match(msg, /\| Azure:/);
  });
});

describe('containers/motion-ffmpeg/Dockerfile embedded server.mjs hardening parity', () => {
  const dockerfile = fs.readFileSync(
    path.resolve(process.cwd(), 'containers/motion-ffmpeg/Dockerfile'),
    'utf8'
  );

  it('embeds non-blocking spawn, client disconnect abort, VFR mode, Node requestTimeout=0, and keepaliveJson', () => {
    assert.match(dockerfile, /spawn\(bin,\s*args/);
    assert.match(dockerfile, /res\.on\('close'/);
    assert.match(dockerfile, /clientAbort\.abort\(\)/);
    assert.match(dockerfile, /server\.requestTimeout\s*=\s*0/);
    assert.match(dockerfile, /-fps_mode/);
    assert.match(dockerfile, /-max_muxing_queue_size/);
    assert.match(dockerfile, /keepaliveJson/);
    assert.match(dockerfile, /fetchWithRetry/);
    assert.match(dockerfile, /STREAM_CHUNK_BYTES\s*=\s*10\s*\*\s*1024\s*\*\s*1024/);
  });

  it('fixes /split ffprobe parsing (runCmd returns string, not probe.stdout)', () => {
    assert.doesNotMatch(dockerfile, /probe\.stdout/);
    assert.match(dockerfile, /Number\.parseFloat\(String\(probeOut \|\| '60'\)\.trim\(\)\)/);
  });
});
