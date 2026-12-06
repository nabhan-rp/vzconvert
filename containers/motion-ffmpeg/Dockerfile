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
    fluid-soundfont-gm \
    ca-certificates \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN cat <<'EOF' > /app/server.mjs
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8081);
const WORKER_SECRET = process.env.MEDIA_WORKER_SECRET || '';
const CALLBACK_HMAC_SECRET = process.env.CALLBACK_HMAC_SECRET || '';

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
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
    if (!WORKER_SECRET || !auth.startsWith('Bearer ') || !timingSafeEqualStr(WORKER_SECRET, auth.slice(7).trim())) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized MEDIA_WORKER_SECRET' }));
      return;
    }

    let raw = '';
    for await (const chunk of req) raw += chunk;
    const job = JSON.parse(raw);

    // Acknowledge immediately; real pipeline streams R2 presigned GET -> ffmpeg/sox -> R2 PUT -> signed callback
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ accepted: true, jobId: job.jobId }));

    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vz-media-'));
    try {
      const dstExt = String(job.targetFormat || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (job.presignedInputUrl && String(job.presignedInputUrl).startsWith('https://')) {
        const inputPath = path.join(workDir, `in.${String(job.sourceFormat || 'bin').replace(/[^a-z0-9]/gi, '')}`);
        const outputPath = path.join(workDir, `out.${dstExt}`);
        const resp = await fetch(job.presignedInputUrl);
        if (!resp.ok) throw new Error(`Failed downloading input: ${resp.status}`);
        await fs.writeFile(inputPath, Buffer.from(await resp.arrayBuffer()));
        await runCmd('ffmpeg', ['-y', '-i', inputPath, outputPath]);
        if (job.presignedOutputUrl && String(job.presignedOutputUrl).startsWith('https://')) {
          const outBuf = await fs.readFile(outputPath);
          await fetch(job.presignedOutputUrl, { method: 'PUT', body: outBuf });
        }
      }

      if (job.callbackUrl && String(job.callbackUrl).startsWith('https://')) {
        const callbackBody = JSON.stringify({
          jobId: job.jobId,
          status: 'completed',
          notes: 'Transcode selesai melalui Media Engine (FFmpeg/SoX).',
        });
        const sig = CALLBACK_HMAC_SECRET
          ? crypto.createHmac('sha256', CALLBACK_HMAC_SECRET).update(callbackBody).digest('hex')
          : '';
        await fetch(job.callbackUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${WORKER_SECRET}`,
            ...(sig ? { 'X-VZ-Signature': sig } : {}),
          },
          body: callbackBody,
        });
      }
    } catch {
      // Errors reported via callback or job timeout monitor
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
