# Panduan Arsitektur & Setup Smart Hybrid Multi-Pool (`Cloudflare Containers` ↔ `Azure Container Apps`)

> **Dokumen Internal Repositori (Tidak Ditampilkan di UI Publik `convert.vz.gay`).**  
> Untuk simulasi biaya, kalkulator pagu multi-aplikasi (`vzconvert`, `vzforum`, `rtc.vz.gay`, `unul.dev`), dan generator perintah CLI interaktif, buka file lokal [`docs/interactive-architecture-calculator.html`](./interactive-architecture-calculator.html) di browser Anda.

---

## 1. Mengapa Smart Hybrid + Pagu Multi-Aplikasi Bersama?

Akun **Cloudflare Workers Paid ($5/bulan)** dan langganan **Azure for Students ($100 kredit/tahun + Always-Free Container Apps)** dipakai bersama oleh beberapa layanan di ekosistem `vz.gay`:

| Layanan Ekosistem | Sumber Daya Bersama yang Dipakai | Risiko Jika Tanpa Pagu |
| :--- | :--- | :--- |
| **`convert.vz.gay`** | 4 Pool Cloudflare Containers + R2 + Queues + D1 + Azure Container Apps | Konversi video/niche masif bisa menghabiskan 100% jatah gratis CF ($5) |
| **`vzforum`** | Cloudflare Containers + Workers | Terkena overage jika `convert.vz.gay` memakan habis 22.500 vCPU-s CF |
| **`rtc.vz.gay`** | Cloudflare Workers & Durable Objects (beban tinggi realtime) | Membutuhkan headroom akun Cloudflare yang sehat |
| **`games.vz.gay` (Azure Speech) & `unul.dev`** | Azure for Students ($100) + Always-Free Container Apps | Jangan sampai kredit $100 terkuras oleh Azure Container Registry (ACR) atau container `minReplicas: 1` |

### Alokasi Pagu Aman (`wrangler.toml`)

`SmartQuotaEgressGuard` (`src/utils/hybridQuotaGuard.ts`) secara default **tidak pernah** menganggap 100% jatah akun milik `convert.vz.gay`:

| Cloud Provider | Jatah Gratis Akun / Bulan | Alokasi Default `convert.vz.gay` | Sisa Dicadangkan untuk App Lain | Ambang Auto-Shift (`85%`) |
| :--- | :--- | :--- | :--- | :--- |
| **Cloudflare Containers** ($5 Paid) | `22.500 vCPU-s` · `90.000 GiB-s` · `$0` Egress R2 | **45%** (`10.125 vCPU-s` · `40.500 GiB-s`) | **55%** (`vzforum` & `rtc.vz.gay`) | `8.606 vCPU-s` / `34.425 GiB-s` |
| **Azure Container Apps** (`minReplicas: 0`) | `180.000 vCPU-s` · `360.000 GiB-s` · `100 GiB` Egress | **50%** (`90.000 vCPU-s` · `180.000 GiB-s` · `50 GiB`) | **50%** (`unul.dev` Cloud IDE, dll.) | `76.500 vCPU-s` / `153.000 GiB-s` / `42.5 GiB` |

Anda bisa mengubah proporsi ini kapan saja tanpa ubah kode lewat `[vars]` di `wrangler.toml`:

```toml
HYBRID_CF_BUDGET_SHARE = "0.45"
HYBRID_AZURE_BUDGET_SHARE = "0.50"
HYBRID_SOFT_CAP_RATIO = "0.85"
```

---

## 2. Strategi Routing Per Pool (4 Container Modular)

Semua 4 `Dockerfile` di folder `/containers/*` sudah mendukung kedua lingkungan sekaligus:
- **Cloudflare Containers**: menerima header internal `X-VZ-Internal-Container: 1` (otomatis `sleepAfter` scale-to-zero).
- **Azure Container Apps**: jalankan dengan `ALLOW_CF_INTERNAL_CONTAINER=0` + verifikasi constant-time `Authorization: Bearer <MEDIA_WORKER_SECRET>` + `minReplicas: 0`.

| Pool | Container App Azure | Strategi Default (`cf_primary_*`) | Mode Uji 50:50 (`auto_rotate_hybrid`) | Endpoint & Fitur v0.8.0 |
| :--- | :--- | :--- | :--- | :--- |
| **Media & FFmpeg** (`:8081`) | `vzconvert-media` (`2.0 vCPU / 4 GiB`) | **Smart Hybrid Rotasi CF ↔ Azure** | **50:50 Round-Robin + Failover** | `/transcode`, `/split` (ZIP), `/merge` lintas ekstensi, 144p/96p, `.f4v` |
| **Niche (Calibre/CAD/Inkscape)** (`:8083`) | `vzconvert-niche` (`1.0 vCPU / 2 GiB`) | **Smart Hybrid Rotasi CF ↔ Azure** | **50:50 Round-Robin + Failover** | `/convert` 286 format termasuk Adobe (`indd/idml/ait/xd`) & Corel (`cdr/cdt/cmx/cpt/wpg`) |
| **Office & 2-Mode OCR PDF** (`:8080`) | `vzconvert-office` (`0.5 vCPU / 1 GiB`) | **CF Utama (4/4) + Auto-Overflow Azure** | **50:50 Round-Robin + Failover** | `/convert` LibreOffice, OCR Ekstrak Teks + Searchable PDF (`dual_layer` & `reflowed_clean`) + `qpdf` Anti-Copy PIN |
| **Asset, RAW & Arsip** (`:8082`) | `vzconvert-asset` (`0.25 vCPU / 0.5 GiB`) | **CF Utama (4/4) + Auto-Overflow Azure** | **50:50 Round-Robin + Failover** | `/convert`, `/merge-archive` (ZIP-in-ZIP / Flat), `.zst`/`.lz4`/`.br`, ekstrak `.rar` (input-only) |

> **Mode Pengujian Azure 50:50 (`FFMPEG_ROUTING_MODE = "auto_rotate_hybrid"`):** Saat variabel ini aktif di `wrangler.toml`, seluruh 4 pool (`media`, `office`, `asset`, `niche`) termasuk endpoint `POST /api/v1/convert/batch-merge` akan bergantian 50:50 antara Cloudflare Containers dan Azure Container Apps (tetap mematuhi batas aman `85%` soft-cap kuota & egress).

---

## 3. Aturan Emas Agar Kredit $100 Azure Edu Tidak Bocor

1. **NOL Azure Container Registry (ACR):** ACR Basic memakan ~$5/bulan (~$60/tahun) walau tidak dipakai. Gunakan **GitHub Container Registry (`ghcr.io`)** yang **100% gratis** untuk image publik maupun paket repositori.
2. **Wajib `minReplicas: 0` di Consumption Plan:** Semua 4 Container App di `infra/azure/container-apps.bicep` memakai Consumption workload profile murni dengan `minReplicas: 0` (idle = **$0**).
3. **Region `indonesiacentral` (Jakarta) sesuai Policy Azure for Students (`sys.regionrestriction`):** Region `southeastasia` (Singapura) diblokir oleh kebijakan langganan Azure for Students. Gunakan **`indonesiacentral`** (Jakarta — mendukung Azure Container Apps 3 AZ dengan latensi terendah ~5–15 ms ke user Indonesia & PoP Cloudflare Jakarta), atau opsi cadangan yang juga diizinkan: `malaysiawest`, `eastasia`, `japaneast`, `indiasouthcentral`.
4. **R2 Zero-Egress di Input:** Saat Azure menarik berkas input dari Cloudflare R2, biaya egress R2 = `$0`. Egress Azure hanya dihitung saat mengirim hasil balik ke Worker/R2, dan dipantau ketat oleh `SmartQuotaEgressGuard` (berhenti di 85% dari alokasi 50 GiB).
5. **Alarm Anggaran $1/Bulan:** Skrip `setup-azure-edu.sh` otomatis memasang Azure Cost Management Budget alert pada ambang **$1/bulan** (notifikasi email di 50% & 80%) sehingga kredit untuk Azure AI Speech (`games.vz.gay`) tetap aman.

---

## 4. Langkah Setup Cepat (Azure CLI + GHCR + Wrangler)

### Prasyarat
- Login Azure CLI (`az login`) pada langganan **Azure for Students**.
- Repository GitHub telah menjalankan workflow `.github/workflows/deploy-hybrid-containers.yml` minimal sekali agar 4 image tersedia di `ghcr.io/<owner>/<repo>-*` (pastikan visibility package GHCR = Public atau siapkan token baca GHCR).

### Langkah 1 — Jalankan Skrip Provisioning Otomatis
```bash
chmod +x infra/azure/setup-azure-edu.sh

GITHUB_OWNER="nabhan-rp" \
GITHUB_REPO="vzconvert" \
AZURE_LOCATION="indonesiacentral" \
ALERT_EMAIL="admin@vz.gay" \
./infra/azure/setup-azure-edu.sh
```

> Jika suatu saat kapasitas kuota di `indonesiacentral` sedang penuh, cukup ganti `AZURE_LOCATION="malaysiawest"` atau `AZURE_LOCATION="eastasia"` (keduanya masuk daftar putih `sys.regionrestriction` dan mendukung Azure Container Apps).

Skrip ini akan otomatis:
1. Memvalidasi region terhadap daftar putih policy Azure for Students (`indonesiacentral`, `malaysiawest`, `japaneast`, `eastasia`, `indiasouthcentral`).
2. Mendaftarkan resource provider `Microsoft.App` dan `Microsoft.OperationalInsights`.
3. Membuat Resource Group `rg-vzconvert-hybrid-id` di Jakarta (`indonesiacentral`).
4. Menghasilkan secret acak aman (`MEDIA_WORKER_SECRET` & `CALLBACK_HMAC_SECRET`) jika belum disetel via env var.
5. Men-deploy `infra/azure/container-apps.bicep` (Log Analytics hemat + Consumption Environment + 4 Container Apps `minReplicas: 0` menarik image dari `ghcr.io`).
6. Memasang Cost Budget alert **$1/bulan** di langganan Azure Anda.
7. Mencetak 4 FQDN HTTPS (`https://vzconvert-*.indonesiacentral.azurecontainerapps.io`) beserta perintah `wrangler secret put` yang tinggal salin-tempel.

### Langkah 2 — Bind Secret ke Cloudflare Worker
```bash
wrangler secret put MEDIA_WORKER_SECRET
wrangler secret put CALLBACK_HMAC_SECRET
wrangler secret put MEDIA_WORKER_URL        # https://vzconvert-media.<env>.indonesiacentral.azurecontainerapps.io
wrangler secret put AZURE_NICHE_WORKER_URL  # https://vzconvert-niche.<env>.indonesiacentral.azurecontainerapps.io
wrangler secret put AZURE_OFFICE_WORKER_URL # (Opsional overflow) https://vzconvert-office.<env>.indonesiacentral.azurecontainerapps.io
wrangler secret put AZURE_ASSET_WORKER_URL  # (Opsional overflow) https://vzconvert-asset.<env>.indonesiacentral.azurecontainerapps.io
```

> **Tip Minimalis:** Jika Anda hanya ingin mengaktifkan Azure untuk beban terberat terlebih dahulu, cukup pasang `MEDIA_WORKER_URL` dan `AZURE_NICHE_WORKER_URL`. Pool `office` dan `asset` akan tetap berjalan normal 100% di Cloudflare Containers sampai URL overflow-nya Anda tambahkan.

### Langkah 3 — Pantau di Panel Admin (`ADMIN_EMAILS`)
Masuk ke `convert.vz.gay` menggunakan akun Galbay SSO yang terdaftar di `ADMIN_EMAILS` → buka menu **API & Pengembang** → lihat bagian **Smart Quota & Egress Guard** untuk memantau pemakaian bulanan vCPU-detik, GiB-detik, egress keluar Azure, dan hitungan overflow/shift per pool secara langsung.
