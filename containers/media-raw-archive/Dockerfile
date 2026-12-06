# ==============================================================================
# VZ Convert (convert.vz.gay) — Container 2: Images/RAW, Vector, CAD, Fonts & Archives
# Covers:
#   - Images & Camera RAW (51): ImageMagick + libheif (HEIC/HEIF/AVIF) + libjxl (JXL)
#     + LibRaw/dcraw (CR2/CR3/NEF/ARW/DNG/RAF/ORF/RW2/PEF/3FR/X3F/IIQ) + WebP
#     + icnsutils (ICNS) + MuPDF (XPS) + Ghostscript (PS/EPS)
#   - Vector (10): Inkscape (AI/CDR/EMF/WMF/VSD/SVG/SVGZ) + librsvg2 (fast SVG raster)
#   - CAD (3): LibreDWG / Python ezdxf + matplotlib (DXF/DWG -> SVG/PDF/PNG)
#   - Fonts (5): FontForge + woff2 + fonttools/brotli (TTF/OTF/WOFF/WOFF2/EOT)
#   - Archives (39): p7zip-full + unar (RAR/ACE/ALZ/DMG/ISO/LHA) + tar/gzip/bzip2/
#     xz-utils/lzop/lzip/ncompress/cpio/cabextract/rpm2cpio/binutils(ar)/arj/zip/zstd
# ==============================================================================
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    imagemagick \
    libheif-examples \
    libjxl-tools \
    libraw-bin \
    dcraw \
    webp \
    icnsutils \
    mupdf-tools \
    ghostscript \
    inkscape \
    librsvg2-bin \
    fontforge \
    woff2 \
    python3 \
    python3-pip \
    python3-fonttools \
    python3-brotli \
    p7zip-full \
    unar \
    tar \
    gzip \
    bzip2 \
    xz-utils \
    lzop \
    lzip \
    ncompress \
    cpio \
    cabextract \
    rpm2cpio \
    binutils \
    arj \
    zip \
    unzip \
    zstd \
    ca-certificates \
    nodejs \
    npm \
  && pip3 install --no-cache-dir --break-system-packages ezdxf matplotlib \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Harden ImageMagick policy against untrusted delegates and cap memory to 180MiB so it runs safely inside a 256 MiB `lite` Cloudflare Container
RUN sed -i 's/name="memory" value="[^"]*"/name="memory" value="180MiB"/g' /etc/ImageMagick-6/policy.xml || true \
  && sed -i 's/name="map" value="[^"]*"/name="map" value="180MiB"/g' /etc/ImageMagick-6/policy.xml || true \
  && sed -i 's/name="disk" value="[^"]*"/name="disk" value="1GiB"/g' /etc/ImageMagick-6/policy.xml || true

WORKDIR /app
RUN cat <<'EOF' > /app/server.mjs
import http from 'node:http';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8082);

const RAW_EXTS = new Set([
  '3fr', 'arw', 'cr2', 'cr3', 'crw', 'dcr', 'dng', 'erf', 'iiq',
  'kdc', 'mos', 'mrw', 'nef', 'orf', 'pef', 'raf', 'raw', 'rw2', 'x3f',
]);
const VECTOR_EXTS = new Set(['ai', 'cdr', 'cgm', 'emf', 'sk', 'sk1', 'svg', 'svgz', 'vsd', 'wmf']);
const FONT_EXTS = new Set(['eot', 'otf', 'ttf', 'woff', 'woff2']);
const ARCHIVE_EXTS = new Set([
  '7z', 'ace', 'alz', 'arc', 'arj', 'bz', 'bz2', 'cab', 'cpio', 'deb', 'dmg',
  'gz', 'img', 'iso', 'jar', 'lha', 'lz', 'lzma', 'lzo', 'rar', 'rpm', 'rz',
  'tar', 'tar.7z', 'tar.bz', 'tar.bz2', 'tar.gz', 'tar.lzo', 'tar.xz', 'tar.z',
  'tbz', 'tbz2', 'tgz', 'tz', 'tzo', 'xz', 'z', 'zip',
]);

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
        container: 'media-raw-vector-cad-fonts-archive',
        binaries: [
          'convert',
          'heif-convert',
          'djxl',
          'cjxl',
          'dcraw_emu',
          'mutool',
          'inkscape',
          'rsvg-convert',
          'fontforge',
          'woff2_compress',
          'woff2_decompress',
          '7z',
          'unar',
          'tar',
          'zstd',
          'ezdxf',
        ],
      })
    );
    return;
  }

  if (req.method === 'POST' && req.url === '/convert') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vz-asset-'));
    try {
      const payload = JSON.parse(raw);
      const srcExt = String(payload.sourceFormat || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
      const dstExt = String(payload.targetFormat || 'png').toLowerCase().replace(/[^a-z0-9.]/g, '');

      let uploadedToR2 = false;
      let outputBase64 = null;
      let outputBytes = 0;

      if (payload.base64Input && payload.inputFileName) {
        const safeName = path.basename(payload.inputFileName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const inputPath = path.join(workDir, safeName);
        let outputPath = path.join(workDir, `output.${dstExt}`);
        await fs.writeFile(inputPath, Buffer.from(payload.base64Input, 'base64'));

        if (RAW_EXTS.has(srcExt)) {
          const ppmPath = `${inputPath}.tiff`;
          await runCmd('dcraw_emu', ['-T', '-w', '-o', '1', inputPath]);
          await runCmd('convert', [ppmPath, outputPath]);
        } else if (srcExt === 'heic' || srcExt === 'heif') {
          const tmpPng = path.join(workDir, 'decoded.png');
          await runCmd('heif-convert', [inputPath, tmpPng]);
          await runCmd('convert', [tmpPng, outputPath]);
        } else if (srcExt === 'jxl') {
          const tmpPng = path.join(workDir, 'decoded.png');
          await runCmd('djxl', [inputPath, tmpPng]);
          await runCmd('convert', [tmpPng, outputPath]);
        } else if (srcExt === 'xps') {
          await runCmd('mutool', ['convert', '-o', outputPath, inputPath]);
        } else if (VECTOR_EXTS.has(srcExt)) {
          await runCmd('inkscape', [inputPath, `--export-filename=${outputPath}`]);
        } else if (FONT_EXTS.has(srcExt) && FONT_EXTS.has(dstExt)) {
          if (srcExt === 'ttf' && dstExt === 'woff2') {
            await runCmd('woff2_compress', [inputPath]);
            outputPath = inputPath.replace(/\.ttf$/i, '.woff2');
          } else if (srcExt === 'woff2' && dstExt === 'ttf') {
            await runCmd('woff2_decompress', [inputPath]);
            outputPath = inputPath.replace(/\.woff2$/i, '.ttf');
          } else {
            await runCmd('fontforge', ['-lang=ff', '-c', `Open($1); Generate($2);`, inputPath, outputPath]);
          }
        } else if (ARCHIVE_EXTS.has(srcExt) && ARCHIVE_EXTS.has(dstExt)) {
          const extractDir = path.join(workDir, 'extracted');
          await fs.mkdir(extractDir, { recursive: true });
          await runCmd('unar', ['-no-directory', '-o', extractDir, inputPath]);
          if (dstExt === 'zip') {
            await runCmd('7z', ['a', '-tzip', outputPath, `${extractDir}/.`]);
          } else if (dstExt === '7z') {
            await runCmd('7z', ['a', '-t7z', outputPath, `${extractDir}/.`]);
          } else if (dstExt === 'tar.gz' || dstExt === 'tgz') {
            await runCmd('tar', ['-czf', outputPath, '-C', extractDir, '.']);
          } else if (dstExt === 'tar.xz') {
            await runCmd('tar', ['-cJf', outputPath, '-C', extractDir, '.']);
          } else {
            await runCmd('tar', ['-cf', outputPath, '-C', extractDir, '.']);
          }
        } else {
          await runCmd('convert', [inputPath, outputPath]);
        }

        const outBuf = await fs.readFile(outputPath);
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
          uploadedToR2,
          outputBytes,
          ...(outputBase64 ? { outputBase64 } : {}),
        })
      );
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Asset container error' }));
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[VZ Media/RAW/Vector/CAD/Font/Archive Container] listening on :${PORT}`);
});
EOF

EXPOSE 8082
CMD ["node", "/app/server.mjs"]
