# ==============================================================================
# VZ Convert (convert.vz.gay) — Container 1: Office, Slides, OCR & E-book Engine
# Slimmed (<1.2 GB unpacked) to fit Cloudflare Containers `basic` 2000 MB image
# limit and speed up Docker builds:
#   - Documents (23): LibreOffice Writer/Draw (nogui), Pandoc (EPUB/FB2/RST/TeX/MD),
#     DjVuLibre (.djvu), Poppler + Ghostscript (.pdf/.ps), Tesseract OCR
#     (ind/eng/jpn/ara/chi_sim) + OCRmyPDF, libchm-bin (.chm)
#   - Spreadsheets (12): LibreOffice Calc (.xls/.xlsx/.xlsm/.ods/.sdc/.et/.numbers)
#   - Presentations / Slides (11): LibreOffice Impress (.ppt/.pptx/.odp/.key/.dps/.sda)
# ==============================================================================
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer-nogui \
    libreoffice-calc-nogui \
    libreoffice-impress-nogui \
    libreoffice-draw-nogui \
    pandoc \
    poppler-utils \
    ghostscript \
    djvulibre-bin \
    tesseract-ocr \
    tesseract-ocr-ind \
    tesseract-ocr-eng \
    tesseract-ocr-jpn \
    tesseract-ocr-ara \
    tesseract-ocr-chi-sim \
    ocrmypdf \
    libchm-bin \
    fonts-liberation \
    fonts-crosextra-carlito \
    fonts-dejavu-core \
    fonts-wqy-microhei \
    ca-certificates \
    nodejs \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* /usr/share/doc/* /usr/share/man/* /usr/share/info/* /usr/share/libreoffice/help/*

WORKDIR /app
RUN cat <<'EOF' > /app/server.mjs
import crypto from 'node:crypto';
import http from 'node:http';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8080);
const ALLOW_CF_INTERNAL = process.env.ALLOW_CF_INTERNAL_CONTAINER === '1';
const SHARED_SECRET = process.env.CONTAINER_SHARED_SECRET || process.env.MEDIA_WORKER_SECRET || '';
const MAX_BODY_BYTES = 96 * 1024 * 1024;

const PANDOC_EXTS = new Set(['rst', 'tex', 'md', 'epub', 'fb2', 'org']);
const PANDOC_OFFICE_TO_EBOOK_INPUTS = new Set(['docx', 'odt', 'html', 'htm', 'rtf', 'txt', 'md', 'rst', 'tex', 'epub', 'fb2', 'org']);
const PANDOC_ONLY_TARGETS = new Set(['epub', 'fb2', 'rst', 'tex', 'md']);
const PANDOC_TARGETS = new Set(['docx', 'odt', 'rtf', 'html', 'rst', 'tex', 'epub', 'fb2', 'md', 'txt']);
const ALLOWED_OCR_LANGS = new Set(['ind+eng', 'ind', 'eng', 'jpn', 'ara', 'chi_sim']);

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

function isAllowedR2PresignedUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    return u.hostname.toLowerCase().endsWith('.r2.cloudflarestorage.com');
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

function runCmd(bin, args, timeoutMs = 120_000) {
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
        container: 'office-ocr-ebook',
        binaries: [
          'soffice',
          'pandoc',
          'pdftotext',
          'gs',
          'ddjvu',
          'djvutxt',
          'tesseract',
          'ocrmypdf',
        ],
      })
    );
    return;
  }

  if (req.method === 'POST' && req.url === '/convert') {
    const auth = req.headers.authorization || '';
    const isInternalCf = ALLOW_CF_INTERNAL && req.headers['x-vz-internal-container'] === '1';
    const hasValidBearer =
      Boolean(SHARED_SECRET) && auth.startsWith('Bearer ') && timingSafeEqualStr(SHARED_SECRET, auth.slice(7).trim());
    if (!isInternalCf && !hasValidBearer) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized container call' }));
      return;
    }

    let payload;
    try {
      const raw = await readBodyWithLimit(req, MAX_BODY_BYTES);
      payload = JSON.parse(raw);
    } catch (err) {
      const status = err && err.statusCode === 413 ? 413 : 400;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: status === 413 ? 'Payload exceeds 48 MB limit' : 'Invalid JSON body' }));
      return;
    }

    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vz-office-'));
    try {
      const srcExt = String(payload.sourceFormat || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const dstExt = String(payload.targetFormat || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf';
      const ocrEnabled = Boolean(payload.ocrEnabled);
      const ocrLang = ALLOWED_OCR_LANGS.has(payload.ocrLanguage) ? payload.ocrLanguage : 'ind+eng';

      let uploadedToR2 = false;
      let outputBase64 = null;
      let outputBytes = 0;

      if (payload.base64Input && payload.inputFileName) {
        const safeName = (path.basename(String(payload.inputFileName)).replace(/[^a-zA-Z0-9._-]/g, '_') || 'input.bin').replace(/^\.+/, '');
        const inputPath = assertConfinedPath(workDir, path.join(workDir, safeName));
        const outputBase = assertConfinedPath(workDir, path.join(workDir, 'output'));
        let expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.${dstExt}`);
        await fs.writeFile(inputPath, Buffer.from(String(payload.base64Input), 'base64'));

        if (srcExt === 'djvu') {
          if (dstExt === 'txt') {
            expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.txt`);
            await runCmd('djvutxt', [inputPath, expectedOutputPath]);
          } else {
            expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.pdf`);
            await runCmd('ddjvu', ['-format=pdf', inputPath, expectedOutputPath]);
          }
        } else if (
          (PANDOC_EXTS.has(srcExt) && PANDOC_TARGETS.has(dstExt)) ||
          (PANDOC_OFFICE_TO_EBOOK_INPUTS.has(srcExt) && PANDOC_ONLY_TARGETS.has(dstExt))
        ) {
          await runCmd('pandoc', [inputPath, '-o', expectedOutputPath]);
        } else if (PANDOC_EXTS.has(srcExt) && dstExt === 'pdf') {
          const tmpHtml = assertConfinedPath(workDir, `${outputBase}.html`);
          await runCmd('pandoc', [inputPath, '-o', tmpHtml]);
          await runCmd('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', workDir, tmpHtml]);
          expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.pdf`);
        } else if (ocrEnabled && srcExt === 'pdf' && dstExt === 'pdf') {
          expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.pdf`);
          await runCmd('ocrmypdf', ['-l', ocrLang, '--skip-text', inputPath, expectedOutputPath]);
        } else if (ocrEnabled && srcExt === 'pdf' && dstExt === 'txt') {
          const ocrPdf = assertConfinedPath(workDir, path.join(workDir, 'ocr-temp.pdf'));
          expectedOutputPath = assertConfinedPath(workDir, `${outputBase}.txt`);
          await runCmd('ocrmypdf', ['-l', ocrLang, '--skip-text', inputPath, ocrPdf]);
          await runCmd('pdftotext', [ocrPdf, expectedOutputPath]);
        } else {
          await runCmd('soffice', ['--headless', '--convert-to', dstExt, '--outdir', workDir, inputPath]);
          const baseStem = safeName.replace(/\.[^.]+$/, '') || 'output';
          expectedOutputPath = assertConfinedPath(workDir, path.join(workDir, `${baseStem}.${dstExt}`));
        }

        const outBuf = await fs.readFile(expectedOutputPath);
        outputBytes = outBuf.byteLength;
        if (payload.presignedOutputUrl) {
          if (!isAllowedR2PresignedUrl(payload.presignedOutputUrl)) {
            throw new Error('Blocked untrusted presignedOutputUrl host');
          }
          const putRes = await fetch(payload.presignedOutputUrl, { method: 'PUT', body: outBuf, redirect: 'error' });
          if (!putRes.ok) throw new Error(`R2 output upload failed: HTTP ${putRes.status}`);
          uploadedToR2 = true;
        } else {
          outputBase64 = outBuf.toString('base64');
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          jobId: payload.jobId,
          status: 'completed',
          ocrEnabled,
          ocrLang,
          uploadedToR2,
          outputBytes,
          ...(outputBase64 ? { outputBase64 } : {}),
        })
      );
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Container error' }));
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[VZ Office/OCR/E-book Container] listening on :${PORT}`);
});
EOF

EXPOSE 8080
CMD ["node", "/app/server.mjs"]
