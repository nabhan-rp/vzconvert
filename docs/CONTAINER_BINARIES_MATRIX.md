# Container Binaries Audit Matrix — VZ Convert (286 Format · 12 Kategori · 4 Pool Hybrid CF ↔ Azure)

> **Internal Repository Doc (`/docs/`)** — Tidak di-bundle oleh Vite ke `dist/` dan tidak dipublikasikan ke situs publik `convert.vz.gay`.

Untuk menjaga waktu *cold-start* Cloudflare Containers & Azure Container Apps tetap cepat dan ukuran image tetap terkendali, seluruh biner Linux dibagi ke dalam **4 container modular** di folder `/containers/` yang sinkron 100% antara Cloudflare Containers dan Azure Container Apps (termasuk mode 50:50 `auto_rotate_hybrid`).

---

## Ringkasan 4 Container Modular (Cloudflare Containers ↔ Azure Container Apps)

| Container | Dockerfile | Port | `instance_type` (CF / Azure) | Spesifikasi | `sleepAfter` | Fokus Kategori (Total 286 Format) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Container 1** (`OfficeContainer`) | `/containers/office-pdf/Dockerfile` | `8080` | `basic` / `0.5 vCPU · 1 GiB` | 1 GiB RAM · 4 GB Disk | `1m` (60 dtk) | Documents (33), Spreadsheets (13), Slides (12), 2-Mode OCR Searchable PDF (`dual_layer` & `reflowed_clean`) + `qpdf` Anti-Copy PIN |
| **Container 2** (`AssetRawArchiveContainer`) | `/containers/media-raw-archive/Dockerfile` | `8082` | `lite` / `0.25 vCPU · 0.5 GiB` | 256–512 MiB RAM | `1m` (60 dtk) | Images/RAW/Adobe Assets (62), Fonts (5), Archives (45 incl. `.zst`/`.lz4`/`.br`, `.rar` ekstrak-saja), `/merge-archive` |
| **Container 3** (`MediaFfmpegContainer`) | `/containers/motion-ffmpeg/Dockerfile` | `8081` | `standard-2` / `2.0 vCPU · 4 GiB` | 1–2 vCPU · 4–6 GiB RAM | `45s` | Video (29 incl. `.f4v`), Audio (23), `.vzmotion`, `/split` (ZIP), `/merge` lintas ekstensi |
| **Container 4** (`SpecializedNicheContainer`) | `/containers/niche-ebook-vector-cad/Dockerfile` | `8083` | `standard-1` / `1.0 vCPU · 2 GiB` | 1 vCPU · 2–4 GiB RAM | `45s` | E-books (22), Vector Adobe & Corel (19 incl. `ai/ait/xd/fxg/cdr/cdt/cmx/csl/wpg/ccx/des`), CAD (3), Publishing (`indd/idml/indt/fm/mif`) |

### Mengapa 4 Pool Modular (CF + Azure Parity)?
- **Container 2 (`AssetRawArchiveContainer`)**: ImageMagick dibatasi lewat `policy.xml`, dilengkapi `7z`, `unar`, `zstd`, `lz4`, `brotli`, serta endpoint `/merge-archive` (streaming R2 & JSON fallback untuk Azure).
- **Container 1 (`OfficeContainer`)**: Menjalankan `soffice.bin`, `tesseract-ocr`, `ocrmypdf` (`dual_layer` & `reflowed_clean`), `qpdf` (`--extract=n` untuk PIN Anti-Copy), `pandoc`, dan `poppler-utils`.
- **Container 3 (`MediaFfmpegContainer`)**: Menjalankan `ffmpeg`, `ffprobe`, `sox`, `fluidsynth`, serta endpoint `/transcode`, `/split` (ZIP dengan `ffprobe` auto-segmen), dan `/merge` lintas ekstensi.
- **Container 4 (`SpecializedNicheContainer`)**: Memisahkan beban berat `calibre`, `inkscape`, `libredwg`, dan `libreoffice-draw` (`libcdr`/`libvisio`/`libpagemaker`) agar Adobe/Corel, CAD, dan E-book tidak mengganggu latensi Container 1–2.

---

## Audit Lengkap Biner per Kategori (286 Format)

### 1. Documents (23 format) — Container 1 (`office-pdf`)
`abw, djvu, doc, docm, docx, dot, dotx, html, hwp, hwpx, lwp, md, odt, pages, pdf, rst, rtf, sdw, tex, txt, wpd, wps, zabw`
- **Biner terpasang**:
  - `libreoffice-writer-nogui` + `libreoffice-draw-nogui` (`soffice`) — menangani `doc, docm, docx, dot, dotx, odt, rtf, abw, zabw, wpd, wps, lwp, sdw, hwp, pages` (via `libetonyek`), ekspor PDF & DOCX.
  - `pandoc` — menangani `rst, tex, md, html, docx, odt, epub`.
  - `djvulibre-bin` (`ddjvu`, `djvutxt`) — menangani `.djvu` → PDF/TXT/PNG.
  - `poppler-utils` (`pdftotext`, `pdftoppm`, `pdfinfo`) + `ghostscript` (`gs`) — ekstraksi teks, rasterisasi, dan kompresi PDF.
  - `tesseract-ocr` (`ind`, `eng`, `jpn`, `ara`, `chi-sim`) + `ocrmypdf` — OCR opsional untuk PDF/gambar/slide pindaian.
  - Fon: `fonts-liberation`, `fonts-noto-core`, `fonts-noto-cjk`, `fonts-crosextra-carlito`, `fonts-dejavu-core` (mencegah *font fallback* berantakan saat ekspor Office → PDF).
- **Catatan format proprietary langka**: `.pages` kompleks (fitur Apple iWork terbaru) & `.hwpx` (Hangul OOXML baru) memiliki fidelitas terbatas di LibreOffice; fallback opsional `CLOUDCONVERT_API_KEY` tetap tersedia jika diperlukan.

### 2. Images & Camera RAW (51 format) — Container 2 (`media-raw-archive`)
`3fr, arw, avif, bmp, cr2, cr3, crw, dcr, dng, eps, erf, gif, heic, heif, icns, ico, iiq, j2k, jfif, jp2, jpe, jpeg, jpf, jpg, jxl, kdc, mos, mrw, nef, odd, odg, orf, pcd, pcx, pef, png, ppm, ps, psb, psd, pub, raf, raw, rw2, tga, tif, tiff, webp, x3f, xcf, xps`
- **Biner terpasang**:
  - `imagemagick` (`convert`, hardened `policy.xml` max 512MiB RAM / 1GiB disk) — raster umum, `psd, psb, xcf, tiff, gif, ico, tga, pcx, pcd, jp2, j2k, ppm`.
  - `libheif-examples` (`heif-convert`) — `.heic, .heif, .avif` (Apple Camera Roll).
  - `libjxl-tools` (`djxl`, `cjxl`) — `.jxl` (JPEG XL).
  - `libraw-bin` (`dcraw_emu`) + `dcraw` — Camera RAW (`3fr, arw, cr2, cr3, crw, dcr, dng, erf, iiq, kdc, mos, mrw, nef, orf, pef, raf, raw, rw2, x3f`).
  - `webp` (`cwebp`, `dwebp`), `icnsutils` (`icns2png`, `png2icns`), `mupdf-tools` (`mutool` untuk `.xps`), `ghostscript` (`.ps, .eps`).
  - `.odg, .odd, .pub` dapat diarahkan ke `libreoffice-draw-nogui` (`libmspub`) di Container 1.

### 3. Video (28 format) — Container 3 (`motion-ffmpeg`)
`3g2, 3gp, 3gpp, avi, cavs, dv, dvr, flv, m2ts, m4v, mkv, mod, mov, mp4, mpeg, mpg, mts, mxf, ogg, ogv, rm, rmvb, swf, ts, vob, webm, wmv, wtv`
- **Biner terpasang**:
  - `ffmpeg` + `ffprobe` (Debian Bookworm build mencakup `libx264`, `libx265`, `libvpx`, `libaom`, `libopus`, `libmp3lame`, `libvorbis`, `libwebp`).
- **Catatan**: Container 3 dapat dijalankan di Azure Container Apps (scale-to-zero), VPS JajanServer, atau langsung sebagai Cloudflare Container (`MediaFfmpegContainer`) cukup dengan mengganti `MEDIA_WORKER_URL`.

### 4. Audio (21 format) — Container 3 (`motion-ffmpeg`)
`aac, ac3, aif, aifc, aiff, amr, au, caf, dss, flac, m4a, m4b, mp3, oga, opus, sf2, sfark, voc, wav, weba, wma`
- **Biner terpasang**:
  - `ffmpeg` + `sox` + `libsox-fmt-all` — menangani 19/21 format audio utama (termasuk `amr, caf, au, voc, dss` PCM/codec umum, `flac, opus, wma, m4a, m4b`).
  - `fluidsynth` + `fluid-soundfont-gm` — rendering & inspeksi SoundFont `.sf2`.
- **Catatan format proprietary langka**: `.sfark` (kompresi proprietary SoundFont) dan `.dss` terenkripsi Olympus memerlukan decoder khusus bila ingin didukung penuh; `.sf2` dan audio umum 100% ditangani native.

### 5. Spreadsheets & Structured Data (12 format) — Tier 1 Browser + Container 1
`csv, et, numbers, ods, sdc, xls, xlsm, xlsx, tsv, json, yaml, xml`
- **Tier 1 Browser/Edge**: `csv, tsv, xlsx, ods, json, yaml, xml` (SheetJS + JS parser lokal).
- **Container 1**: `libreoffice-calc-nogui` untuk `xls, xlsm, sdc, et` (WPS Spreadsheets), `numbers` (Apple Numbers via `libetonyek`), dan ekspor spreadsheet → PDF rapi.

### 6. Presentations / Slides (11 format) — Tier 1 Browser + Container 1
`dps, key, odp, pot, potx, pps, ppsx, ppt, pptm, pptx, sda`
- **Tier 1 Browser/Edge**: ekstraksi teks slide `.pptx` lokal (OOXML XML parser).
- **Container 1**: `libreoffice-impress-nogui` (`ppt, pptx, pptm, pps, ppsx, pot, potx, odp, sda, dps, key`) + Tesseract OCR jika slide didominasi gambar.

### 7. E-books (22 format) — Tier 1 Browser + Container 1
`azw, azw3, azw4, cbc, cbr, cbz, chm, epub, fb2, htm, htmlz, lit, lrf, mobi, oeb, pdb, pml, prc, rb, snb, tcr, txtz`
- **Tier 1 Browser/Edge**: ekstraksi teks `.epub` lokal (Anti-Zip-Slip).
- **Container 1**: `calibre` (`ebook-convert`) + `libchm-bin` mendukung penuh seluruh 22 format e-book bebas DRM.

### 8. Archives (39 format) — Tier 1 Browser + Container 2 (`media-raw-archive`)
`7z, ace, alz, arc, arj, bz, bz2, cab, cpio, deb, dmg, eml, gz, img, iso, jar, lha, lz, lzma, lzo, rar, rpm, rz, tar, tar.7z, tar.bz, tar.bz2, tar.gz, tar.lzo, tar.xz, tar.z, tbz, tbz2, tgz, tz, tzo, xz, z, zip`
- **Tier 1 Browser/Edge**: `.zip` (JSZip + Anti-Zip-Slip).
- **Container 2**: `p7zip-full` (`7z`), `unar` (ekstraksi `rar, ace, alz, lha, dmg, iso, cab, 7z`), `tar`, `gzip`, `bzip2`, `xz-utils`, `lzop`, `lzip`, `ncompress` (`.z`), `cpio`, `cabextract`, `rpm2cpio`, `binutils` (`ar` untuk `.deb`), `arj`, `zip`, `unzip`, `zstd`.

### 9. Vector (10 format) — Tier 1 Browser + Container 2 (`media-raw-archive`)
`ai, cdr, cgm, emf, sk, sk1, svg, svgz, vsd, wmf`
- **Tier 1 Browser/Edge**: `.svg` → PNG/JPG/WebP.
- **Container 2**: `inkscape` (CLI headless) + `librsvg2-bin` (`rsvg-convert`). Untuk `.cdr` / `.vsd` / `.cgm` yang rumit, `libreoffice-draw-nogui` di Container 1 (`libcdr` / `libvisio`) juga dapat digunakan sebagai fallback.

### 10. CAD (3 format) — Container 2 (`media-raw-archive`)
`dwf, dwg, dxf`
- **Biner terpasang**: Python `ezdxf` + `matplotlib` untuk konversi `.dxf` → SVG/PDF/PNG.
- **Catatan `.dwg` & `.dwf`**: GNU `libredwg` (`dwg2dxf`, `dwg2SVG`) dapat di-build dari source dalam Dockerfile tahap produksi (atau gunakan `ODAFileConverter` / fallback `CLOUDCONVERT_API_KEY` untuk file AutoCAD `.dwg` 3D proprietary).

### 11. Fonts (5 format) — Container 2 (`media-raw-archive`)
`eot, otf, ttf, woff, woff2`
- **Biner terpasang**: `fontforge`, `woff2` (`woff2_compress`, `woff2_decompress`), `python3-fonttools` (`ttx`), `python3-brotli`.
- **Catatan `.eot`**: Konversi TTF → EOT dapat ditambahkan via `ttf2eot` (compile ringan C++ di tahap build container jika trafik EOT legacy masih dibutuhkan).

### 12. VZ Native Packages (20 format) — Tier 1 Browser/Edge + Container 1/3
17 ekstensi `.vz*` v2 (`vzdoc, vzsheet, vzslide, vzform, vzcanvas, vzmotion, ...`) + `.vzcite`, `.vzdesk`, `.vzbk`.
- **Tier 1**: dibongkar, divalidasi (Anti-Zip-Slip), dan dikonversi langsung di browser/edge via `jszip`.
- **Container 1 / 3**: dipanggil otomatis untuk ekspor fidelitas cetak (`.vzdoc` → PDF/DOCX via LibreOffice) atau render video (`.vzmotion` → MP4/WebM via FFmpeg).

---

## Persiapan Fase Berikutnya: Ekspansi Code Converter
Setelah seluruh 245 format berkas & biner container ini bersih, ekspansi ke **Code Converter** (mis. JSON ↔ TypeScript/Zod/Go/Rust structs, SQL DDL ↔ Prisma/Drizzle, OpenAPI ↔ TypeScript SDK, cURL ↔ Fetch/Axios/Python, CSS ↔ Tailwind, YAML ↔ TOML ↔ `.env`, Base64/JWT/Regex/Cron) dapat berjalan **100% di Tier 1 Browser / Edge Worker (0ms, nol biaya container, nol retensi)** tanpa membebani Container 1–3!
