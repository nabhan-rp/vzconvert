# Panduan Arsitektur & Deployment — VZ Convert (`convert.vz.gay`)

> **Internal Developer Doc (`/docs/`)** — Hanya untuk tim pengembang internal `galbay` / `vz.gay`. Folder `/docs` tidak di-bundle oleh Vite ke `dist/` saat deploy ke Cloudflare.

---

## 1. Arsitektur 3-Tier (Cloudflare Workers Paid + Modular Containers)

VZ Convert dirancang untuk layanan SaaS publik (`convert.vz.gay`) sekaligus tulang punggung konversi untuk **40+ layanan di bawah ekosistem `*.vz.gay`**.

1. **Tier 1 — Browser WASM/JS & Cloudflare Workers Paid (Edge)**
   - Menangani konversi ringan (Markdown, HTML, TXT, CSV, TSV, XLSX, ODS, JSON, YAML, XML, PNG/JPG/WebP/SVG, PDF Merge/Split/Watermark, ekstraksi teks PPTX/EPUB, dan 20 paket `.vz*`) langsung di browser atau Edge Worker (limit CPU Workers Paid hingga 300 detik).
   - **Nol retensi berkas** di server.
2. **Tier 2 — Cloudflare Containers (Office & Asset/RAW/Archive, Scale-to-Zero `1m`)**
   - **`OfficeContainer`** (`/containers/office-pdf/Dockerfile`): **`instance_type = "basic"` (1/4 vCPU, 1 GiB RAM, 4 GB Disk)**, `sleepAfter = "1m"`. Menangani LibreOffice headless, Pandoc, DjVuLibre, Poppler, Ghostscript, Tesseract OCR (5 bahasa), OCRmyPDF, Calibre E-book.
   - **`AssetRawArchiveContainer`** (`/containers/media-raw-archive/Dockerfile`): **`instance_type = "lite"` (1/16 vCPU, 256 MiB RAM, 2 GB Disk)**, `sleepAfter = "1m"`. Menangani ImageMagick (memory policy dibatasi 180 MiB), LibHEIF, LibJXL, LibRaw/dcraw, MuPDF, Inkscape, librsvg2, FontForge/woff2, ezdxf, p7zip + unar + tar/zstd/cabextract/rpm2cpio.
3. **Tier 3 — Media Worker FFmpeg/SoX/FluidSynth (Native di Cloudflare Containers `MediaFfmpegContainer` atau Eksternal Opsional)**
   - **`MediaFfmpegContainer`** (`/containers/motion-ffmpeg/Dockerfile`): **`instance_type = "standard-2"` (1 vCPU, 6 GiB RAM, 12 GB Disk)**, `sleepAfter = "1m"`.
   - **Berjalan Native di Cloudflare Containers**: FFmpeg (`ffmpeg` + `ffprobe`), SoX (`sox` + `libsox-fmt-all`), dan FluidSynth (`fluidsynth`) berjalan native dengan 1 vCPU penuh, 6 GiB RAM, dan 12 GB Disk—cukup cepat dan aman tanpa OOM untuk video 1080p/4K hingga kuota 768 MB.
   - Jika suatu saat Anda ingin menggabungkan atau mengalihkan beban ke Azure for Students ($100/12 bln) atau VPS eksternal, cukup isi secret `MEDIA_WORKER_URL` dan pilih salah satu dari 5 mode routing hybrid.

---

## 1B. Audit Lifecycle Container, Jaminan Upload R2 & Kuota Berkas (SSO vs Guest `÷ 4`)

1. **Berapa Container yang Dibutuhkan (`create container`)?**
   - **3 Cloudflare Containers modular** yang dideploy otomatis oleh `wrangler deploy` dari `wrangler.toml` (semuanya *scale-to-zero* **1 menit** setelah idle, $0 biaya saat tidur):
     1. `OfficeContainer` (`instance_type = "basic"`, 1/4 vCPU, 1 GiB RAM, 4 GB Disk, `sleepAfter = "1m"`)
     2. `AssetRawArchiveContainer` (`instance_type = "lite"`, 1/16 vCPU, 256 MiB RAM, 2 GB Disk, `sleepAfter = "1m"`)
     3. `MediaFfmpegContainer` (`instance_type = "standard-2"`, 1 vCPU, 6 GiB RAM, 12 GB Disk, `sleepAfter = "1m"`)
2. **Tabel Kuota Ukuran per 1 Berkas & Batch (Dapat Diubah via Variabel Lingkungan)**:
   - **Login Galbay SSO (`accounts.vz.gay`)**:
     - Gambar / Camera RAW / Vektor / CAD / Fon (`MAX_MB_IMAGE_SSO`): **128 MB**
     - Office / Dokumen / Spreadsheet / Slide / E-book / Paket VZ (`MAX_MB_OFFICE_SSO`): **64 MB**
     - Arsip Kompresi (`MAX_MB_ARCHIVE_SSO`): **256 MB**
     - Video & Audio FFmpeg (`MAX_MB_MEDIA_SSO`): **768 MB** *(lega di dalam 12 GB Disk `standard-2`)*
     - Maksimum Berkas per Batch (`MAX_BATCH_FILES_SSO`): **50 berkas**
   - **Non-Login / Guest Publik (`LOGIN ÷ GUEST_QUOTA_DIVISOR = 4`)**:
     - Gambar / Camera RAW / Vektor / CAD / Fon: **32 MB**
     - Office / Dokumen / Spreadsheet / Slide / E-book / Paket VZ: **16 MB**
     - Arsip Kompresi: **64 MB**
     - Video & Audio FFmpeg: **192 MB**
     - Maksimum Berkas per Batch (`MAX_BATCH_FILES_GUEST`): **20 berkas**
3. **Kapan Container Start, Jaminan Upload R2 & Auto-Sleep (`sleepAfter = '1m'`)?**
   - Saat tidak ada trafik Tier 2/3, jumlah instance yang berjalan adalah **0 instance (`$0` biaya idle)**.
   - Ketika pengguna menjalankan konversi Tier 1 di browser, **container sama sekali TIDAK dinyalakan**.
   - **Jaminan Upload ke R2 Sebelum Tidur**: Seluruh 3 container mengeksekusi konversi dan mengunggah hasil (atau menyerahkan buffer hasil ke Worker untuk `CONVERT_TEMP_R2.put(...)`) secara **sinkron di dalam request HTTP aktif**. Timer `sleepAfter = '1m'` di Cloudflare Containers baru mulai menghitung mundur **setelah response HTTP selesai & hasil terkonfirmasi tersimpan di R2**, sehingga berkas tidak pernah hilang saat container tidur.
   - Setelah 1 menit penuh (60 detik) tanpa request aktif, Cloudflare mengirim sinyal `SIGTERM`, mematikan VM kembali ke **0 instance (scale-to-zero)**, dan menghentikan billing detik itu juga.

---

## 2. Sumber Daya Cloudflare yang Dibutuhkan

Pastikan akun Cloudflare menggunakan **Workers Paid Plan ($5/bln)** dan buat resource berikut sebelum menjalankan `wrangler deploy`:

```bash
# 1. Buat D1 Database (metadata job, rate limit audit, laporan abuse)
wrangler d1 create vz-convert-db

# 2. Buat KV Namespace (sliding rate limits & short-TTL download tokens)
wrangler kv namespace create CONVERT_KV

# 3. Buat R2 Bucket sementara (strict 3-hour / 180-minute auto-purge via Cron Trigger)
wrangler r2 bucket create vz-convert-temp
# Shared bucket ekosistem (sudah ada dari vzdesk & vzbuilder):
# - vz-desk-assets
# - vzbuilder-media

# 4. Buat Cloudflare Queue untuk antrean asinkron Tier 2 & Tier 3
wrangler queues create vz-convert-jobs
```

Salin `database_id` dan `kv namespace id` ke `/wrangler.toml`.

---

## 3. Kebijakan Retensi Server Ketat 3 Jam (180 Menit · Aman untuk Koneksi Lambat)

Native R2 Object Lifecycle hanya mendukung granularitas minimum 1 hari (24 jam). Oleh karena itu, retensi ketat **3 jam (10.800 detik / 180 menit)**—cukup longgar bagi pengguna yang mengunduh video/arsip besar di jaringan seluler lambat namun tetap jauh di bawah 24 jam—ditegakkan melalui **Cloudflare Workers Cron Trigger** di `wrangler.toml`:

```toml
[triggers]
crons = ["*/15 * * * *"]
```

Handler `scheduled()` di `/cloudflare/worker-convert.ts` berjalan tiap 15 menit untuk:
1. Menghapus semua objek di bucket `CONVERT_TEMP_R2` dengan prefix `temp/` yang usianya `> 10800` detik (`TEMP_RETENTION_SECONDS`).
2. Membersihkan kolom `r2_output_key` pada baris D1 `conversion_jobs` yang telah melewati `expires_at`.

---

## 4. Hybrid FFmpeg Routing, Auto-Rotation & Circuit Breaker (5 Mode)

Untuk 28 format Video dan 21 format Audio, `cloudflare/worker-convert.ts` dan `server.ts` mendukung **5 mode routing FFmpeg** melalui `FFMPEG_ROUTING_MODE` (default: `cf_primary_azure_fallback`) dengan **Circuit Breaker Cooldown 5 menit (`300 detik`)**:

| Mode (`FFMPEG_ROUTING_MODE`) | Urutan Eksekusi | Failover & Cooldown |
| :--- | :--- | :--- |
| `cf_primary_azure_fallback` *(Default)* | `MediaFfmpegContainer` (CF) → `Azure Worker` | Retry instan ke Azure jika CF gagal/timeout + cooldown 5m |
| `azure_primary_cf_fallback` | `Azure Worker` → `MediaFfmpegContainer` (CF) | Habiskan kredit Azure terlebih dahulu; fallback instan ke CF bila Azure habis/down |
| `auto_rotate_hybrid` | Rotasi 50:50 Round-Robin (`CF` ↔ `Azure`) | Keduanya ON bersamaan; otomatis bypass engine yang error selama 5m |
| `cf_only` | Hanya `MediaFfmpegContainer` (CF) | 100% di Cloudflare Containers |
| `azure_only` | Hanya `MEDIA_WORKER_URL` (Azure/VPS) | 100% di worker eksternal |

### Kontrol Runtime & RBAC Admin (`ADMIN_EMAILS`)
Karena Galbay SSO (`accounts.vz.gay`) terbuka untuk pendaftaran publik lintas layanan `vz.gay/services`, **pengguna Galbay SSO biasa tidak pernah mendapat akses admin**. Perubahan mode routing secara *live* (tersimpan di Cloudflare KV `CONVERT_KV`) melalui `GET/PUT /api/v1/admin/ffmpeg-routing` dan `POST /api/v1/admin/ffmpeg-routing/reset` hanya diizinkan untuk:
1. Email operator yang terdaftar di secret **`ADMIN_EMAILS`** (atau token Auth0 JWT yang membawa klaim role `admin` / `convert:admin`), atau
2. Header **`X-VZ-Admin-Secret`** yang cocok dengan `VZ_ECOSYSTEM_SHARED_SECRET`.

---

## 5. Konfigurasi Secrets (`wrangler secret put`)

Jangan pernah menyimpan secret di `wrangler.toml` atau kode frontend:

```bash
wrangler secret put ADMIN_EMAILS               # mis. "nabhanraflipratama.scout@gmail.com,admin@vz.gay"
wrangler secret put VZ_ECOSYSTEM_SHARED_SECRET
wrangler secret put AUTH0_AUDIENCE
wrangler secret put MEDIA_WORKER_URL           # https://vz-ffmpeg.<region>.azurecontainerapps.io
wrangler secret put MEDIA_WORKER_SECRET
wrangler secret put CALLBACK_HMAC_SECRET
# Opsional (hanya jika ingin fallback ke CloudConvert API v2 untuk format langka .pages/.key/.dwg):
# wrangler secret put CLOUDCONVERT_API_KEY
```

---

## 6. Build & Deploy ke Cloudflare

```bash
npm ci
npm run build
wrangler deploy
```

> Folder `/docs/`, `/containers/`, dan `/cloudflare/` tidak pernah masuk ke bundle statis `dist/` yang dilayani ke browser publik.

