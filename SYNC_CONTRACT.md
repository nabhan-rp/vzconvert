# VZ Convert (`convert.vz.gay`) — Cross-Ecosystem Sync Contract

Dokumen ini menjadi kontrak resmi integrasi antara **`vz-converter` (`convert.vz.gay`)** dengan seluruh layanan aktif dan mendatang pada ekosistem **`vz.gay`** (dioperasikan oleh **PT Galeri Langkah Bahagia Yuwana / "galbay"**).

## 1. Arsitektur 3-Tier (Cloudflare Workers Paid + Opsional Azure Edu)

| Tier | Runtime | Tugas Utama | Batas & Retensi |
| :--- | :--- | :--- | :--- |
| **Tier 1** | Browser / CF Workers Paid (`cpu_ms = 30000`) | Markdown, HTML, TXT, RTF, CSV, TSV, XLSX, ODS, JSON, YAML, XML, PPTX/EPUB ekstrak lokal, WebP/AVIF/PNG/JPG/BMP/ICO/SVG, PDF Studio, Paket `.vz*` v2 | Pemrosesan lokal zero-upload; tidak ada retensi permanen |
| **Tier 2** | Cloudflare Containers (`OfficeContainer`) | 245 format lintas 12 kategori: Office (LibreOffice), **Tesseract OCR (`ind+eng`) & OCRmyPDF** untuk PDF/PPT/DjVu/Gambar pindaian, E-book (Calibre), Arsip 7z/RAR/TAR, Camera RAW/HEIC/PSD (ImageMagick) | Shared R2 `vz-convert-temp` — **Auto-hapus ketat 1 jam** (Cron Trigger tiap 15 menit) |
| **Tier 3** | Vendor-Agnostic HTTP Adapter (`MEDIA_WORKER_URL`) | Transcode video & audio berat (28 format video, 21 audio, `.vzmotion`) memakai FFmpeg di **Azure for Students Container Apps** (scale-to-zero) atau VPS portabel | Autentikasi Bearer + HMAC-SHA256 Callback (`/api/v1/callbacks/media-worker`) · Retensi 1 jam |

> **Catatan CloudConvert API (Opsional)**: Paket gratis CloudConvert API hanya 10 kredit/hari (PDF→DOCX memakan 4 kredit) dan paket berbayar mulai $9/bln untuk 1.000 kredit. Oleh karena itu VZ Convert mengutamakan mesin *self-hosted* Tier 1–3, namun tetap menyediakan env `CLOUDCONVERT_API_KEY` opsional khusus jika suatu saat dibutuhkan fallback format proprietary langka (Apple `.pages`/`.key`/`.numbers` atau AutoCAD `.dwg`).

## 2. Kontrak Integrasi per Layanan

### A. VZ Desk (`desk.vz.gay` · `github.com/nabhan-rp/vzdesk` · React + Vite)
- **Transport**: Cloudflare Service Binding (`[[services]] binding = "VZ_CONVERT_RPC" service = "vz-converter" entrypoint = "ConverterRPC"`) + Shared R2 Bucket (`vz-desk-assets`).
- **Format Native**: Mendukung penuh **VZ Open Package v2.0.0** (`vz-desk-package-v2`: `.vzdoc`, `.vzsheet`, `.vzslide`, `.vzform`, `.vzdiary`, `.vzpress`, `.vzflow`, `.vzdraw`, `.vzcraft`, `.vzmotion`, `.vzcode`, `.vzplan`, `.vzekon`, `.vzmath`, `.vzmetric`, `.vzcanvas`, `.vztutor`, `.vzcite`) dan `.vzdesk`.
- **Auth**: Galbay SSO (`accounts.vz.gay`) RS256 JWKS / `/userinfo`.

### B. VZ Builder (`builder.vz.gay` / `business.vz.gay` / `go-blog.vz.gay` · `github.com/nabhan-rp/vzbuilder` · Next.js OpenNext)
- **Transport**: Next.js App Router Proxy (`POST /api/convert`) → `VZ_CONVERT_SERVICE` atau `https://convert.vz.gay/api/v1/convert/jobs` + Shared R2 Bucket (`vzbuilder-media`).
- **Use Case**: Optimasi aset gambar ke WebP/AVIF, konversi katalog produk CSV/XLSX ↔ JSON/YAML untuk VZ Business, serta inspeksi & konversi cadangan `.vzbk` dan artikel Go-Blog.

### C. VZ Work (`work.vz.gay` · Segera Hadir · Angular)
- **Transport**: Open REST API v1 (`POST /api/v1/convert/jobs`, `GET /api/v1/convert/jobs/:id`) menggunakan Angular `HttpClient` dengan header `Authorization: Bearer <Galbay SSO Token>` dan `X-VZ-Source-App: vz-work`.
- **CORS**: Origin `https://work.vz.gay` dan seluruh `https://*.vz.gay` diizinkan secara eksplisit dengan `Vary: Origin`.

## 3. Ringkasan Endpoint REST v1

- `GET /api/health` — Cek status layanan & runtime aktif.
- `GET /api/v1/capabilities` — Status 3-Tier, bindings Cloudflare, dan konfigurasi Auth0.
- `GET /api/auth/session` — Verifikasi Galbay SSO Bearer token (`accounts.vz.gay`).
- `GET /api/v1/convert/jobs` — Daftar antrean & riwayat job (mendukung filter `sourceApp`, `status`, `q`).
- `POST /api/v1/convert/jobs` — Mendaftarkan atau mengeksekusi job konversi ekosistem.
- `POST /api/v1/convert/record` — Mencatat metadata konversi lokal browser (tanpa mengunggah isi berkas).
- `POST /api/v1/callbacks/media-worker` — Webhook callback terverifikasi HMAC-SHA256 dari Tier 3 FFmpeg Worker.
- `POST /api/v1/legal/abuse-report` — Pelaporan penyalahgunaan / DMCA (`abuse@imy.li`).
