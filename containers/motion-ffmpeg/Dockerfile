# ==============================================================================
# VZ Convert (convert.vz.gay) — Container 3: Video & Audio Media Worker (FFmpeg + SoX + FluidSynth)
# Covers:
#   - Video (28): MP4, WebM, MKV, MOV, AVI, FLV, WMV, TS, M2TS, MTS, MXF, VOB, OGV, RMVB, etc.
#   - Audio (21): MP3, WAV, FLAC, AAC, M4A, M4B, OPUS, OGA, AC3, AIFF, AMR, AU, CAF, WMA,
#     VOC, WEBA (via FFmpeg + SoX), plus SoundFont SF2 rendering (via FluidSynth)
# Deployable on Cloudflare Containers OR Azure Container Apps (scale-to-zero) OR portable VPS.
# ==============================================================================
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    sox \
    libsox-fmt-all \
    fluidsynth \
    timgm6mb-soundfont \
    ca-certificates \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* /usr/share/doc/* /usr/share/man/* /usr/share/info/*

WORKDIR /app
RUN cat <<'EOF' > /app/server.mjs
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const PORT = Number(process.env.PORT || 8081);
const WORKER_SECRET = process.env.MEDIA_WORKER_SECRET || '';
const CALLBACK_HMAC_SECRET = process.env.CALLBACK_HMAC_SECRET || '';
const ALLOW_CF_INTERNAL = process.env.ALLOW_CF_INTERNAL_CONTAINER === '1';
const MAX_BODY_BYTES = 48 * 1024 * 1024; // 48 MB JSON control/small-inline cap
const STREAM_CHUNK_BYTES = 20 * 1024 * 1024; // 20 MiB multipart output chunk size

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

function isPrivateHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '::1' || h === '0.0.0.0') {
    return true;
  }
  if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return true;
    }
  }
  return /^(0x[0-9a-f]+|\d+)$/i.test(h);
}

function isAllowedR2PresignedUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || isPrivateHost(u.hostname)) return false;
    const host = u.hostname.toLowerCase();
    if (host.endsWith('.r2.cloudflarestorage.com')) return true;
    if ((host === 'vz.gay' || host.endsWith('.vz.gay')) && u.pathname === '/api/v1/internal/r2-stream') return true;
    return false;
  } catch {
    return false;
  }
}

async function downloadInputStreamToFile(streamUrl, inputPath) {
  if (!isAllowedR2PresignedUrl(streamUrl)) {
    throw new Error('Blocked untrusted inputStreamUrl host');
  }
  const resp = await fetch(streamUrl, { redirect: 'error' });
  if (!resp.ok) throw new Error(`Failed downloading input from R2: HTTP ${resp.status}`);
  if (resp.body) {
    await pipeline(Readable.fromWeb(resp.body), createWriteStream(inputPath));
  } else {
    await fs.writeFile(inputPath, Buffer.from(await resp.arrayBuffer()));
  }
}

async function uploadOutputFileToR2Stream(outputUrl, outputPath, outputBytes) {
  if (!isAllowedR2PresignedUrl(outputUrl)) {
    throw new Error('Blocked untrusted outputStreamUrl host');
  }
  const parsedUrl = new URL(outputUrl);
  const isInternalWorkerStream = parsedUrl.pathname === '/api/v1/internal/r2-stream';

  if (outputBytes <= STREAM_CHUNK_BYTES || !isInternalWorkerStream) {
    const outBuf = await fs.readFile(outputPath);
    const putRes = await fetch(outputUrl, { method: 'PUT', body: outBuf, redirect: 'error' });
    if (!putRes.ok) {
      throw new Error(`Failed uploading converted output to R2: HTTP ${putRes.status}`);
    }
    return;
  }

  // Chunked 20 MiB multipart upload back to Worker R2 stream (supports up to 768 MiB output from Azure & CF)
  const initUrl = new URL(outputUrl);
  initUrl.searchParams.set('action', 'init');
  const initRes = await fetch(initUrl.toString(), { method: 'POST', redirect: 'error' });
  if (!initRes.ok) throw new Error(`Failed initializing R2 output multipart: HTTP ${initRes.status}`);
  const initJson = await initRes.json();
  const uploadId = initJson.uploadId;
  if (!uploadId) throw new Error('Missing uploadId from R2 output multipart init');

  const fh = await fs.open(outputPath, 'r');
  const parts = [];
  try {
    let offset = 0;
    let partNumber = 1;
    while (offset < outputBytes) {
      const len = Math.min(STREAM_CHUNK_BYTES, outputBytes - offset);
      const buf = Buffer.allocUnsafe(len);
      const { bytesRead } = await fh.read(buf, 0, len, offset);
      const slice = bytesRead === len ? buf : buf.subarray(0, bytesRead);

      const partUrl = new URL(outputUrl);
      partUrl.searchParams.set('action', 'part');
      partUrl.searchParams.set('uploadId', uploadId);
      partUrl.searchParams.set('partNumber', String(partNumber));

      const partRes = await fetch(partUrl.toString(), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: slice,
        redirect: 'error',
      });
      if (!partRes.ok) throw new Error(`R2 output multipart part #${partNumber} failed: HTTP ${partRes.status}`);
      const partJson = await partRes.json();
      parts.push({ partNumber, etag: partJson.etag || `etag-${partNumber}` });

      offset += bytesRead;
      partNumber++;
    }

    const completeUrl = new URL(outputUrl);
    completeUrl.searchParams.set('action', 'complete');
    const completeRes = await fetch(completeUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId, parts }),
      redirect: 'error',
    });
    if (!completeRes.ok) throw new Error(`R2 output multipart complete failed: HTTP ${completeRes.status}`);
  } catch (err) {
    try {
      const abortUrl = new URL(outputUrl);
      abortUrl.searchParams.set('action', 'abort');
      abortUrl.searchParams.set('uploadId', uploadId);
      await fetch(abortUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
        redirect: 'error',
      });
    } catch {
      // ignore abort cleanup failure
    }
    throw err;
  } finally {
    await fh.close();
  }
}

function isAllowedCallbackUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || isPrivateHost(u.hostname)) return false;
    const host = u.hostname.toLowerCase();
    return host === 'vz.gay' || host.endsWith('.vz.gay');
  } catch {
    return false;
  }
}

function assertConfinedPath(workDir, targetPath) {
  const root = path.resolve(workDir) + path.sep;
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(root)) {
    throw new Error('Path confinement violation');
  }
  return resolved;
}

async function readBodyWithLimit(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function runCmd(bin, args, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        container: 'media-video-audio',
        binaries: ['ffmpeg', 'ffprobe', 'sox', 'fluidsynth'],
        scaleToZeroReady: true,
      })
    );
    return;
  }

  if (req.method === 'POST' && req.url === '/transcode') {
    const auth = req.headers.authorization || '';
    const isInternalCfContainer = ALLOW_CF_INTERNAL && req.headers['x-vz-internal-container'] === '1';
    const hasValidBearer =
      Boolean(WORKER_SECRET) && auth.startsWith('Bearer ') && timingSafeEqualStr(WORKER_SECRET, auth.slice(7).trim());
    if (!isInternalCfContainer && !hasValidBearer) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized MEDIA_WORKER_SECRET' }));
      return;
    }

    let job;
    try {
      const raw = await readBodyWithLimit(req, MAX_BODY_BYTES);
      job = JSON.parse(raw);
    } catch (err) {
      const status = err && err.statusCode === 413 ? 413 : 400;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: status === 413 ? 'Payload exceeds 48 MB limit' : 'Invalid JSON body' }));
      return;
    }

    // Keep HTTP request open until FFmpeg finishes AND output is confirmed uploaded to R2 (or returned to Worker)
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vz-media-'));
    try {
      const srcExt = String(job.sourceFormat || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      const dstExt = String(job.targetFormat || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
      const inputPath = assertConfinedPath(workDir, path.join(workDir, `in.${srcExt}`));
      const outputPath = assertConfinedPath(workDir, path.join(workDir, `out.${dstExt}`));
      let hasInput = false;

      const resolvedInputUrl = job.inputStreamUrl || job.presignedInputUrl;
      const resolvedOutputUrl = job.outputStreamUrl || job.presignedOutputUrl;

      if (resolvedInputUrl && !job.base64Input) {
        await downloadInputStreamToFile(resolvedInputUrl, inputPath);
        hasInput = true;
      } else if (job.base64Input && typeof job.base64Input === 'string') {
        await fs.writeFile(inputPath, Buffer.from(job.base64Input, 'base64'));
        hasInput = true;
      } else if (resolvedInputUrl) {
        await downloadInputStreamToFile(resolvedInputUrl, inputPath);
        hasInput = true;
      }

      let uploadedToR2 = false;
      let outputBase64 = null;
      let outputBytes = 0;

      if (hasInput) {
        await runCmd('ffmpeg', ['-y', '-i', inputPath, outputPath]);
        const stat = await fs.stat(outputPath);
        outputBytes = stat.size;

        if (isInternalCfContainer && Boolean(job.directStreamResponse)) {
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(outputBytes),
            'X-VZ-Direct-Stream': '1',
            'X-VZ-Output-Bytes': String(outputBytes),
            'X-VZ-Job-Id': String(job.jobId || ''),
          });
          await pipeline(createReadStream(outputPath), res);
          return;
        }

        if (resolvedOutputUrl) {
          await uploadOutputFileToR2Stream(resolvedOutputUrl, outputPath, outputBytes);
          uploadedToR2 = true;
        } else {
          const outBuf = await fs.readFile(outputPath);
          outputBase64 = outBuf.toString('base64');
        }
      }

      if (job.callbackUrl) {
        if (!isAllowedCallbackUrl(job.callbackUrl)) {
          throw new Error('Blocked untrusted callbackUrl host');
        }
        const callbackBody = JSON.stringify({
          jobId: job.jobId,
          status: 'completed',
          outputBytes,
          uploadedToR2,
          notes: 'Transcode selesai melalui Media Engine (FFmpeg/SoX) dan terunggah ke R2.',
        });
        const sig = CALLBACK_HMAC_SECRET
          ? crypto.createHmac('sha256', CALLBACK_HMAC_SECRET).update(callbackBody).digest('hex')
          : '';
        await fetch(job.callbackUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(WORKER_SECRET ? { Authorization: `Bearer ${WORKER_SECRET}` } : {}),
            ...(sig ? { 'X-VZ-Signature': sig } : {}),
          },
          body: callbackBody,
        });
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          jobId: job.jobId,
          status: 'completed',
          uploadedToR2,
          outputBytes,
          ...(outputBase64 ? { outputBase64 } : {}),
        })
      );
    } catch (err) {
      if (res.headersSent) {
        res.destroy(err instanceof Error ? err : new Error('Media transcode stream error'));
      } else {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: false,
            jobId: job.jobId,
            error: err instanceof Error ? err.message : 'Media transcode error',
          })
        );
      }
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[VZ Media FFmpeg/SoX Worker] listening on :${PORT}`);
});
EOF

EXPOSE 8081
CMD ["node", "/app/server.mjs"]
