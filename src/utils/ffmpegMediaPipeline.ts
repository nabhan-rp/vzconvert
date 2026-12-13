/**
 * VZ Convert (convert.vz.gay) — Pure FFmpeg Argument Builder, Timeout Planner,
 * and Error Classifier shared across unit tests, Cloudflare Worker routing,
 * and mirrored inside `containers/motion-ffmpeg/Dockerfile`.
 */

import type { ConversionOptions } from '../types/converter';

export const AUDIO_ONLY_TARGETS = new Set([
  'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus', 'wma',
  'aiff', 'aif', 'ac3', 'amr', 'mka', 'alac', 'caf', 'mp2', 'wv',
]);

export const LOSSLESS_AUDIO_TARGETS = new Set(['wav', 'flac', 'aiff', 'aif', 'alac', 'caf', 'wv']);

/**
 * Containers that natively support Variable Frame Rate (VFR) timestamps without
 * duplicating frames to 1000 FPS on Chrome MediaRecorder WebM (`1000 tbn`) inputs.
 */
export const VFR_SAFE_VIDEO_TARGETS = new Set([
  'mp4', 'mov', 'mkv', 'm4v', 'webm', 'flv', 'ts', 'm2ts', 'mts',
]);

/**
 * Legacy containers that expect Constant Frame Rate (CFR) and must cap FPS (default 30)
 * when the user leaves FPS on "Original" so 1000 tbn WebM inputs never explode frame counts.
 */
export const CFR_LEGACY_VIDEO_TARGETS = new Set([
  'avi', 'wmv', 'asf', 'mpg', 'mpeg', 'vob', '3gp', '3g2', 'ogv',
]);

const VCODEC_MAP: Record<string, string> = {
  h264: 'libx264',
  h265: 'libx265',
  mpeg4: 'mpeg4',
  mpeg2: 'mpeg2video',
  vp9: 'libvpx-vp9',
  vp8: 'libvpx',
  av1: 'libaom-av1',
  copy: 'copy',
};

const ACODEC_MAP: Record<string, string> = {
  aac: 'aac',
  mp3: 'libmp3lame',
  opus: 'libopus',
  flac: 'flac',
  pcm: 'pcm_s16le',
  ac3: 'ac3',
  vorbis: 'libvorbis',
  copy: 'copy',
};

const RES_H: Record<string, number> = {
  '2160p': 2160,
  '1440p': 1440,
  '1080p': 1080,
  '720p': 720,
  '480p': 480,
  '360p': 360,
  '240p': 240,
  '144p': 144,
  '96p': 96,
};

const SCALE_FLAGS = new Set(['lanczos', 'bicubic', 'bilinear']);
const AR_MAP: Record<string, string> = {
  '16:9': '16/9',
  '9:16': '9/16',
  '4:3': '4/3',
  '3:4': '3/4',
  '1:1': '1',
  '21:9': '21/9',
  '3:2': '3/2',
  '4:5': '4/5',
};
const ALLOWED_VBR = new Set([
  '500k', '1000k', '1500k', '2500k', '4000k', '6000k', '8000k', '12000k', '20000k',
]);
const ALLOWED_ABR = new Set(['64k', '96k', '128k', '160k', '192k', '256k', '320k']);
const ALLOWED_FPS = new Set([12, 15, 24, 25, 30, 48, 50, 60, 120]);
const ALLOWED_SLOWMO = new Set(['0.75x', '0.5x', '0.25x']);
const ALLOWED_SR = new Set([16000, 22050, 44100, 48000, 96000]);

export const LARGE_MEDIA_FAST_PRESET_BYTES = 64 * 1024 * 1024; // >= 64 MiB switches to faster encode preset
export const LARGE_GIF_COMPACT_WIDTH_BYTES = 100 * 1024 * 1024; // >= 100 MiB caps auto GIF width to 480px
export const WORKER_SAFE_INLINE_BASE64_BYTES = 4 * 1024 * 1024; // Keep Worker isolate RAM safe under 5x parallel batches

/**
 * Computes safe size-aware dispatch timeouts for Cloudflare Containers vs Azure Container Apps:
 * - Cloudflare `MediaFfmpegContainer` (`standard-2`, internal DO `tcpPort.fetch`): no 240s Envoy cap,
 *   scales from 240s (normal files) up to 540s (9 min) for large 64–768 MB videos.
 * - Azure Container Apps (`vzconvert-media` Consumption): Envoy ingress hard-drops requests at 240s,
 *   so cap synchronous Azure wait at 225s to enable clean automatic failover to Cloudflare before 504!
 */
export function resolveMediaContainerTimeoutMs(params: {
  provider: 'cf_container' | 'azure_worker';
  inputBytes?: number | null;
  configuredTimeoutMs?: number | null;
}): number {
  const bytes = Math.max(0, Number(params.inputBytes || 0));
  const baseMs = Math.max(0, Number(params.configuredTimeoutMs || 0));

  if (params.provider === 'azure_worker') {
    // Stay safely below Azure Container Apps Consumption's 240s Envoy ingress hard request timeout
    const target = bytes >= 32 * 1024 * 1024 ? 225_000 : 195_000;
    return Math.min(225_000, Math.max(baseMs, target));
  }

  // Cloudflare Container internal DO tcpPort.fetch has no 240s public ingress cap
  if (bytes >= 256 * 1024 * 1024) {
    return Math.max(baseMs, 540_000); // 9 minutes for 256–768 MB videos
  }
  if (bytes >= 64 * 1024 * 1024) {
    return Math.max(baseMs, 420_000); // 7 minutes for 64–256 MB videos
  }
  return Math.max(baseMs, 240_000); // 4 minutes baseline (up from 180s)
}

/**
 * Determines whether a conversion error was caused by deterministic invalid/corrupt user media
 * (which must NOT poison a healthy Cloudflare/Azure engine's circuit breaker or trigger wasteful retries)
 * versus a transient engine, timeout, OOM, or network infrastructure fault.
 */
export function isNonInfraMediaInputError(errorMessage: string): boolean {
  const msg = String(errorMessage || '').toLowerCase();
  if (!msg) return false;

  // Infrastructure / timeout / availability faults ALWAYS count as engine faults
  if (
    msg.includes('aborted') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('http 502') ||
    msg.includes('http 503') ||
    msg.includes('http 504') ||
    msg.includes('http 429') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('failed downloading input from r2') ||
    msg.includes('failed uploading converted output to r2') ||
    msg.includes('belum terkonfigurasi') ||
    msg.includes('tidak tersedia') ||
    msg.includes('out of memory') ||
    msg.includes('cannot allocate memory') ||
    msg.includes('killed')
  ) {
    return false;
  }

  return (
    msg.includes('invalid data found when processing input') ||
    msg.includes('moov atom not found') ||
    msg.includes('does not contain any stream') ||
    msg.includes('output file does not contain any stream') ||
    msg.includes('invalid argument') ||
    msg.includes('could not find codec parameters') ||
    msg.includes('unsupported codec') ||
    msg.includes('http 400') ||
    msg.includes('http 413') ||
    msg.includes('http 415') ||
    msg.includes('http 422') ||
    msg.includes('payload exceeds') ||
    msg.includes('invalid json body')
  );
}

/**
 * Formats a compact, diagnostic failure summary that preserves BOTH Cloudflare and Azure
 * error reasons inside D1's notes column without letting one verbose message clip the other.
 */
export function formatCompactHybridError(
  attempts: Array<{ engine: string; error?: string }>,
  maxTotalLen = 260
): string {
  if (attempts.length === 0) return 'Semua engine FFmpeg gagal merespons.';
  const perEngineMax = Math.max(60, Math.floor((maxTotalLen - 16) / attempts.length));
  const parts = attempts.map((a) => {
    const label = a.engine === 'cf_container' ? 'CF' : a.engine === 'azure_worker' ? 'Azure' : a.engine;
    const raw = String(a.error || 'failed').replace(/\s+/g, ' ').trim();
    const short = raw.length > perEngineMax ? `${raw.slice(0, perEngineMax - 1)}…` : raw;
    return `${label}: ${short}`;
  });
  return parts.join(' | ').slice(0, maxTotalLen);
}

export interface BuildFfmpegArgsInput {
  inputPath: string;
  outputPath: string;
  targetFormat: string;
  inputBytes?: number;
  cpuCount?: number;
  options?: ConversionOptions & Record<string, unknown>;
}

/**
 * Pure deterministic FFmpeg CLI argument builder designed for 1–2 vCPU containers:
 * - Prevents Chrome MediaRecorder WebM (`1000 tbn`) 1000 FPS frame duplication via `-fps_mode vfr`
 *   (or `-r 30` cap on legacy CFR containers like AVI/WMV/MPG/3GP/OGV).
 * - Prevents `Too many packets buffered` crashes via `-max_muxing_queue_size 4096`.
 * - Prevents subtitle / iPhone `tmcd` / GoPro `gpmd` / cover-art stream crashes via `-map 0:v:0? -map 0:a:0? -sn -dn`.
 * - Applies fast encoding presets for large videos (`>= 64 MiB`) and safe thread capping.
 */
export function buildFfmpegTranscodeArgs(params: BuildFfmpegArgsInput): string[] {
  const dstExt = String(params.targetFormat || 'mp4')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'mp4';
  const opts = (params.options && typeof params.options === 'object' ? params.options : {}) as Record<string, unknown>;
  const inputBytes = Math.max(0, Number(params.inputBytes || 0));
  const isLargeInput = inputBytes >= LARGE_MEDIA_FAST_PRESET_BYTES;
  const safeThreads = Math.min(4, Math.max(1, Math.floor(Number(params.cpuCount || 2))));
  const cleanMeta = (v: unknown, max = 160): string =>
    typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

  const ffArgs: string[] = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-fflags',
    '+genpts+discardcorrupt',
    '-i',
    params.inputPath,
    '-threads',
    String(safeThreads),
    '-max_muxing_queue_size',
    '4096',
  ];

  if (AUDIO_ONLY_TARGETS.has(dstExt)) {
    ffArgs.push('-map', '0:a:0?', '-vn', '-sn', '-dn');
    const reqAc = typeof opts.audioCodec === 'string' && ACODEC_MAP[opts.audioCodec] ? ACODEC_MAP[opts.audioCodec] : null;
    if (reqAc) ffArgs.push('-c:a', reqAc);
    else if (dstExt === 'mp3') ffArgs.push('-c:a', 'libmp3lame');
    else if (dstExt === 'aac' || dstExt === 'm4a') ffArgs.push('-c:a', 'aac');
    else if (dstExt === 'flac') ffArgs.push('-c:a', 'flac');
    else if (dstExt === 'opus') ffArgs.push('-c:a', 'libopus');
    else if (dstExt === 'ogg' || dstExt === 'oga') ffArgs.push('-c:a', 'libvorbis');
    else if (dstExt === 'wav') ffArgs.push('-c:a', 'pcm_s16le');
    else if (dstExt === 'ac3') ffArgs.push('-c:a', 'ac3');
    else if (dstExt === 'amr') ffArgs.push('-c:a', 'libopencore_amrnb', '-ar', '8000', '-ac', '1');

    if (
      typeof opts.audioBitrate === 'string' &&
      ALLOWED_ABR.has(opts.audioBitrate) &&
      !LOSSLESS_AUDIO_TARGETS.has(dstExt) &&
      dstExt !== 'amr'
    ) {
      ffArgs.push('-b:a', opts.audioBitrate);
    }
    const compLvl = Number(opts.audioCompressionLevel);
    if (Number.isFinite(compLvl) && compLvl >= 0 && compLvl <= 12) {
      if (dstExt === 'flac') ffArgs.push('-compression_level', String(Math.round(compLvl)));
      else if (dstExt === 'mp3' || dstExt === 'ogg' || dstExt === 'oga') {
        ffArgs.push('-q:a', String(Math.min(9, Math.round(compLvl))));
      }
    }
    const sr = Number(opts.sampleRate);
    if (ALLOWED_SR.has(sr) && dstExt !== 'amr') ffArgs.push('-ar', String(sr));
    if (dstExt !== 'amr') {
      if (opts.audioChannels === 'mono' || opts.mono === true) ffArgs.push('-ac', '1');
      else if (opts.audioChannels === 'stereo') ffArgs.push('-ac', '2');
    }
  } else {
    ffArgs.push('-map', '0:v:0?');
    if (dstExt !== 'gif') {
      ffArgs.push('-map', '0:a:0?');
    }
    ffArgs.push('-sn', '-dn');

    const filters: string[] = [];
    const slowMo =
      typeof opts.videoSlowMotion === 'string' && ALLOWED_SLOWMO.has(opts.videoSlowMotion)
        ? opts.videoSlowMotion
        : null;
    if (slowMo === '0.75x') filters.push('setpts=1.3333*PTS');
    else if (slowMo === '0.5x') filters.push('setpts=2.0*PTS');
    else if (slowMo === '0.25x') filters.push('setpts=4.0*PTS');

    const rot = Number(opts.rotate);
    if (rot === 90) filters.push('transpose=1');
    else if (rot === 180) filters.push('transpose=1,transpose=1');
    else if (rot === 270) filters.push('transpose=2');

    if (opts.cropRect && typeof opts.cropRect === 'object') {
      const rect = opts.cropRect as Record<string, unknown>;
      const cx = Number(rect.x);
      const cy = Number(rect.y);
      const cw = Number(rect.w);
      const ch = Number(rect.h);
      if ([cx, cy, cw, ch].every((n) => Number.isFinite(n)) && cw >= 0.02 && ch >= 0.02) {
        const safeX = Math.max(0, Math.min(0.98, cx)).toFixed(5);
        const safeY = Math.max(0, Math.min(0.98, cy)).toFixed(5);
        const safeW = Math.max(0.02, Math.min(1 - Number(safeX), cw)).toFixed(5);
        const safeH = Math.max(0.02, Math.min(1 - Number(safeY), ch)).toFixed(5);
        filters.push(
          `crop='max(2,trunc(iw*${safeW}/2)*2)':'max(2,trunc(ih*${safeH}/2)*2)':'trunc(iw*${safeX}/2)*2':'trunc(ih*${safeY}/2)*2'`
        );
      }
    }

    if (typeof opts.aspectRatio === 'string') {
      let ar: string | number | null = AR_MAP[opts.aspectRatio] || null;
      if (!ar && opts.aspectRatio === 'custom') {
        const arW = Number(opts.customAspectWidth);
        const arH = Number(opts.customAspectHeight);
        if (Number.isFinite(arW) && arW >= 1 && arW <= 999 && Number.isFinite(arH) && arH >= 1 && arH <= 999) {
          ar = Number((arW / arH).toFixed(6));
        }
      }
      if (ar && (typeof ar === 'string' || (ar >= 0.05 && ar <= 20))) {
        filters.push(
          `crop='if(gt(iw/ih,${ar}),trunc(ih*(${ar})/2)*2,trunc(iw/2)*2)':'if(gt(iw/ih,${ar}),trunc(ih/2)*2,trunc(iw/(${ar})/2)*2)'`
        );
      }
    }

    const resolvedFilter =
      typeof opts.videoScaleFilter === 'string' &&
      (SCALE_FLAGS.has(opts.videoScaleFilter) || opts.videoScaleFilter === 'neighbor')
        ? opts.videoScaleFilter
        : opts.upscaleMode === 'pixel'
          ? 'neighbor'
          : isLargeInput
            ? 'bilinear'
            : 'lanczos';
    const sFlag = `:flags=${resolvedFilter}`;
    const vResizeMode = ['contain', 'cover', 'pad', 'stretch'].includes(String(opts.resizeMode))
      ? String(opts.resizeMode)
      : 'contain';

    if (opts.resolution === 'custom') {
      const cw = Number(opts.videoCustomWidth);
      const ch = Number(opts.videoCustomHeight);
      const safeW = Number.isFinite(cw) && cw >= 32 && cw <= 7680 ? Math.max(32, Math.floor(cw / 2) * 2) : -2;
      const safeH = Number.isFinite(ch) && ch >= 32 && ch <= 4320 ? Math.max(32, Math.floor(ch / 2) * 2) : -2;
      if (safeW !== -2 && safeH !== -2) {
        if (vResizeMode === 'cover') {
          filters.push(`scale=${safeW}:${safeH}:force_original_aspect_ratio=increase${sFlag},crop=${safeW}:${safeH}`);
        } else if (vResizeMode === 'pad') {
          const padColor =
            typeof opts.backgroundHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(opts.backgroundHex)
              ? opts.backgroundHex.replace('#', '0x')
              : 'black';
          filters.push(
            `scale=${safeW}:${safeH}:force_original_aspect_ratio=decrease${sFlag},pad=${safeW}:${safeH}:(ow-iw)/2:(oh-ih)/2:color=${padColor}`
          );
        } else if (vResizeMode === 'contain') {
          filters.push(`scale=${safeW}:${safeH}:force_original_aspect_ratio=decrease${sFlag},scale=trunc(iw/2)*2:trunc(ih/2)*2`);
        } else {
          filters.push(`scale=${safeW}:${safeH}${sFlag}`);
        }
      } else if (safeW !== -2 || safeH !== -2) {
        filters.push(`scale=${safeW}:${safeH}${sFlag}`);
      }
    } else if (typeof opts.resolution === 'string' && RES_H[opts.resolution]) {
      filters.push(`scale=-2:${RES_H[opts.resolution]}${sFlag}`);
    } else if (dstExt !== 'gif' && ['3gp', '3g2', 'mp4', 'mov', 'mkv', 'm4v', 'webm'].includes(dstExt)) {
      filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }

    if (opts.videoSharpen === true) {
      filters.push('unsharp=3:3:0.8:3:3:0.0');
    }

    if (dstExt === 'gif') {
      const fpsNum = Number(opts.videoFps);
      const gifFps = ALLOWED_FPS.has(fpsNum) ? Math.min(fpsNum, 30) : isLargeInput ? 10 : 12;
      filters.push(`fps=${gifFps}`);
      if (!opts.resolution || opts.resolution === 'original') {
        const maxW = inputBytes >= LARGE_GIF_COMPACT_WIDTH_BYTES ? 480 : 640;
        filters.push(`scale=min(${maxW}\\,iw):-2:flags=${isLargeInput ? 'bilinear' : 'lanczos'}`);
      }
      ffArgs.push('-an', '-vf', filters.join(','), '-loop', '0');
    } else {
      const reqVc = typeof opts.videoCodec === 'string' && VCODEC_MAP[opts.videoCodec] ? opts.videoCodec : 'auto';
      const crfNum = Number(opts.videoCrf);
      const hasCrf = Number.isFinite(crfNum) && crfNum >= 14 && crfNum <= 42;
      const hasVbr = typeof opts.videoBitrate === 'string' && ALLOWED_VBR.has(opts.videoBitrate);
      const fpsNum = Number(opts.videoFps);
      const hasFps = ALLOWED_FPS.has(fpsNum);

      if (reqVc === 'copy' && !slowMo && filters.length === 0 && !hasFps && !hasVbr && !hasCrf) {
        ffArgs.push('-c:v', 'copy');
      } else {
        let vEnc = reqVc !== 'auto' && reqVc !== 'copy' ? VCODEC_MAP[reqVc] : null;
        if (!vEnc) {
          if (dstExt === 'webm') vEnc = 'libvpx-vp9';
          else if (dstExt === 'ogv') vEnc = 'libvpx';
          else if (dstExt === 'avi' || dstExt === 'wmv' || dstExt === 'asf') vEnc = 'mpeg4';
          else if (dstExt === 'mpg' || dstExt === 'mpeg' || dstExt === 'vob') vEnc = 'mpeg2video';
          else vEnc = 'libx264';
        }
        ffArgs.push('-c:v', vEnc);
        if (vEnc === 'libx264') {
          ffArgs.push('-preset', isLargeInput ? 'superfast' : 'veryfast', '-pix_fmt', 'yuv420p');
          if (!hasVbr) ffArgs.push('-crf', String(hasCrf ? Math.round(crfNum) : 23));
        } else if (vEnc === 'libx265') {
          ffArgs.push('-preset', isLargeInput ? 'ultrafast' : 'veryfast', '-pix_fmt', 'yuv420p');
          if (!hasVbr) ffArgs.push('-crf', String(hasCrf ? Math.round(crfNum) : 26));
        } else if (vEnc === 'mpeg4') {
          ffArgs.push('-pix_fmt', 'yuv420p');
          if (!hasVbr) ffArgs.push('-q:v', '5');
        } else if (vEnc === 'libvpx-vp9') {
          ffArgs.push('-b:v', hasVbr ? String(opts.videoBitrate) : '0');
          if (!hasVbr) ffArgs.push('-crf', String(hasCrf ? Math.round(crfNum) : 32));
          ffArgs.push('-deadline', 'realtime', '-cpu-used', isLargeInput ? '7' : '6', '-row-mt', '1');
        } else if (vEnc === 'libvpx') {
          ffArgs.push('-b:v', hasVbr ? String(opts.videoBitrate) : '1500k', '-deadline', 'realtime', '-cpu-used', '6');
        } else if (vEnc === 'libaom-av1') {
          ffArgs.push('-b:v', hasVbr ? String(opts.videoBitrate) : '0');
          if (!hasVbr) ffArgs.push('-crf', String(hasCrf ? Math.round(crfNum) : 32));
          ffArgs.push('-cpu-used', '8', '-row-mt', '1');
        }

        if (hasVbr && vEnc !== 'libvpx-vp9' && vEnc !== 'libvpx' && vEnc !== 'libaom-av1') {
          ffArgs.push('-b:v', String(opts.videoBitrate));
        }
        if (filters.length > 0) ffArgs.push('-vf', filters.join(','));

        // Critical VFR fix:
        // - If user selected explicit FPS, enforce CFR at that exact FPS.
        // - Otherwise for VFR-safe containers (mp4/mkv/mov/webm/flv/ts), use `-fps_mode vfr`
        //   so Chrome MediaRecorder WebM (`1000 tbn`) NEVER duplicates frames to 1000 FPS!
        // - For legacy CFR containers (avi/wmv/mpg/vob/3gp/ogv), cap FPS at 30 when unspecified.
        if (hasFps) {
          ffArgs.push('-fps_mode', 'cfr', '-r', String(fpsNum));
        } else if (VFR_SAFE_VIDEO_TARGETS.has(dstExt)) {
          ffArgs.push('-fps_mode', 'vfr');
        } else if (CFR_LEGACY_VIDEO_TARGETS.has(dstExt)) {
          ffArgs.push('-fps_mode', 'cfr', '-r', '30');
        }
      }

      const reqAc =
        typeof opts.audioCodec === 'string' &&
        ACODEC_MAP[opts.audioCodec] &&
        !(slowMo && opts.audioCodec === 'copy')
          ? ACODEC_MAP[opts.audioCodec]
          : null;
      let aEnc = reqAc;
      if (!aEnc) {
        if (dstExt === 'webm') aEnc = 'libopus';
        else if (dstExt === 'ogv') aEnc = 'libvorbis';
        else if (dstExt === 'avi') aEnc = 'libmp3lame';
        else if (dstExt === 'vob') aEnc = 'ac3';
        else aEnc = 'aac';
      }
      ffArgs.push('-c:a', aEnc);
      if (aEnc !== 'copy') {
        if (slowMo === '0.75x') ffArgs.push('-af', 'atempo=0.75');
        else if (slowMo === '0.5x') ffArgs.push('-af', 'atempo=0.5');
        else if (slowMo === '0.25x') ffArgs.push('-af', 'atempo=0.5,atempo=0.5');
        if (typeof opts.audioBitrate === 'string' && ALLOWED_ABR.has(opts.audioBitrate)) {
          ffArgs.push('-b:a', opts.audioBitrate);
        } else if (dstExt === '3gp' || dstExt === '3g2' || dstExt === 'flv') {
          ffArgs.push('-b:a', '128k');
        }
        const sr = Number(opts.sampleRate);
        if (ALLOWED_SR.has(sr)) ffArgs.push('-ar', String(sr));
        else if (dstExt === '3gp' || dstExt === '3g2' || dstExt === 'flv') ffArgs.push('-ar', '44100');
        if (opts.audioChannels === 'mono' || opts.mono === true) ffArgs.push('-ac', '1');
        else if (opts.audioChannels === 'stereo') ffArgs.push('-ac', '2');
        else if (dstExt === 'flv' || dstExt === '3gp' || dstExt === '3g2') ffArgs.push('-ac', '2');
      }
      if (['mp4', 'mov', 'm4v', '3gp', '3g2'].includes(dstExt)) {
        ffArgs.push('-movflags', '+faststart');
      }
    }
  }

  if (opts.stripMetadata === true) {
    ffArgs.push('-map_metadata', '-1');
  } else {
    const mTitle = cleanMeta(opts.metaTitle);
    const mArtist = cleanMeta(opts.metaArtist);
    const mAlbum = cleanMeta(opts.metaAlbum);
    const mYear = cleanMeta(opts.metaYear, 10);
    const mGenre = cleanMeta(opts.metaGenre, 80);
    const mComment = cleanMeta(opts.metaComment, 240);
    const mTrack = cleanMeta(opts.metaTrack, 16);
    const mCopyright = cleanMeta(opts.metaCopyright, 160);
    const mComposer = cleanMeta(opts.metaComposer, 160);
    const mLang = cleanMeta(opts.metaLanguage, 12).toLowerCase();
    if (mTitle) ffArgs.push('-metadata', `title=${mTitle}`);
    if (mArtist) ffArgs.push('-metadata', `artist=${mArtist}`);
    if (mAlbum) ffArgs.push('-metadata', `album=${mAlbum}`);
    if (mYear && /^\d{4}$/.test(mYear)) ffArgs.push('-metadata', `date=${mYear}`);
    if (mGenre) ffArgs.push('-metadata', `genre=${mGenre}`);
    if (mComment) ffArgs.push('-metadata', `comment=${mComment}`);
    if (mTrack && /^\d{1,4}(?:\/\d{1,4})?$/.test(mTrack)) ffArgs.push('-metadata', `track=${mTrack}`);
    if (mCopyright) ffArgs.push('-metadata', `copyright=${mCopyright}`);
    if (mComposer) ffArgs.push('-metadata', `composer=${mComposer}`);
    if (mLang && /^[a-z]{3}$/.test(mLang)) ffArgs.push('-metadata:s:a:0', `language=${mLang}`);
  }

  ffArgs.push(params.outputPath);
  return ffArgs;
}
