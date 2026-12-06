# ==============================================================================
# VZ Convert (convert.vz.gay) — Container 1: Office, Slides, OCR & E-book Engine
# Covers:
#   - Documents (23): LibreOffice Writer/Draw, Pandoc (RST/TeX/MD), DjVuLibre (.djvu),
#     Poppler + Ghostscript (.pdf/.ps), Tesseract OCR (ind/eng/jpn/ara/chi_sim) + OCRmyPDF
#   - Spreadsheets (12): LibreOffice Calc (.xls/.xlsx/.xlsm/.ods/.sdc/.et/.numbers)
#   - Presentations / Slides (11): LibreOffice Impress (.ppt/.pptx/.odp/.key/.dps/.sda)
#   - E-books (22): Calibre ebook-convert (.epub/.mobi/.azw/.azw3/.fb2/.lit/.lrf/.pdb/.chm)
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
    calibre \
    libchm-bin \
    fonts-liberation \
    fonts-noto-core \
    fonts-noto-cjk \
    fonts-crosextra-carlito \
    fonts-dejavu-core \
    ca-certificates \
    nodejs \
    npm \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN cat <<'EOF' > /app/server.mjs
import http from 'node:http';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8080);

const EBOOK_EXTS = new Set([
  'azw', 'azw3', 'azw4', 'cbc', 'cbr', 'cbz', 'chm', 'epub', 'fb2',
  'htmlz', 'lit', 'lrf', 'mobi', 'oeb', 'pdb', 'pml', 'prc', 'rb', 'snb', 'tcr', 'txtz',
]);
const PANDOC_EXTS = new Set(['rst', 'tex', 'md']);
const ALLOWED_OCR_LANGS = new Set(['ind+eng', 'ind', 'eng', 'jpn', 'ara', 'chi_sim']);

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
          'ebook-convert',
        ],
      })
    );
    return;
  }

  if (req.method === 'POST' && req.url === '/convert') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vz-office-'));
    try {
      const payload = JSON.parse(raw);
      const srcExt = String(payload.sourceFormat || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const dstExt = String(payload.targetFormat || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
      const ocrEnabled = Boolean(payload.ocrEnabled);
      const ocrLang = ALLOWED_OCR_LANGS.has(payload.ocrLanguage) ? payload.ocrLanguage : 'ind+eng';

      let uploadedToR2 = false;
      let outputBase64 = null;
      let outputBytes = 0;

      if (payload.base64Input && payload.inputFileName) {
        const safeName = path.basename(payload.inputFileName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const inputPath = path.join(workDir, safeName);
        const outputBase = path.join(workDir, 'output');
        let expectedOutputPath = `${outputBase}.${dstExt}`;
        await fs.writeFile(inputPath, Buffer.from(payload.base64Input, 'base64'));

        if (srcExt === 'djvu') {
          if (dstExt === 'txt') {
            expectedOutputPath = `${outputBase}.txt`;
            await runCmd('djvutxt', [inputPath, expectedOutputPath]);
          } else {
            expectedOutputPath = `${outputBase}.pdf`;
            await runCmd('ddjvu', ['-format=pdf', inputPath, expectedOutputPath]);
          }
        } else if (EBOOK_EXTS.has(srcExt) || EBOOK_EXTS.has(dstExt)) {
          await runCmd('ebook-convert', [inputPath, expectedOutputPath]);
        } else if (PANDOC_EXTS.has(srcExt) && ['docx', 'odt', 'rtf', 'html', 'rst', 'tex', 'epub', 'txt'].includes(dstExt)) {
          await runCmd('pandoc', [inputPath, '-o', expectedOutputPath]);
        } else if (ocrEnabled && srcExt === 'pdf' && dstExt === 'pdf') {
          expectedOutputPath = `${outputBase}.pdf`;
          await runCmd('ocrmypdf', ['-l', ocrLang, '--skip-text', inputPath, expectedOutputPath]);
        } else if (ocrEnabled && srcExt === 'pdf' && dstExt === 'txt') {
          const ocrPdf = path.join(workDir, 'ocr-temp.pdf');
          expectedOutputPath = `${outputBase}.txt`;
          await runCmd('ocrmypdf', ['-l', ocrLang, '--skip-text', inputPath, ocrPdf]);
          await runCmd('pdftotext', [ocrPdf, expectedOutputPath]);
        } else {
          await runCmd('soffice', ['--headless', '--convert-to', dstExt, '--outdir', workDir, inputPath]);
          const baseStem = safeName.replace(/\.[^.]+$/, '');
          expectedOutputPath = path.join(workDir, `${baseStem}.${dstExt}`);
        }

        const outBuf = await fs.readFile(expectedOutputPath);
        outputBytes = outBuf.byteLength;
        if (payload.presignedOutputUrl && String(payload.presignedOutputUrl).startsWith('https://')) {
          const putRes = await fetch(payload.presignedOutputUrl, { method: 'PUT', body: outBuf });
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
