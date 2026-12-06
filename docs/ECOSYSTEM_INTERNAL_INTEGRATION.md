# Integrasi Internal Ekosistem `*.vz.gay` (40+ Layanan)

> **Internal Developer Doc (`/docs/`)** — Panduan integrasi internal antar-layanan ekosistem `vz.gay` menggunakan Cloudflare Service Bindings (0ms RPC), Shared R2 Buckets, dan Galbay SSO (`accounts.vz.gay`). Dokumen ini **tidak** ditampilkan pada situs publik `convert.vz.gay`.

---

## 1. Pilihan Transport Internal

1. **Cloudflare Service Binding RPC (`ConverterRPC`) — 0ms Latency (Direkomendasikan untuk layanan di CF Workers)**
   - Tidak lewat internet publik, tidak kena egress fee, dan tidak membebani batas RAM 128 MB pada Worker pemanggil.
   - Berkas besar ditulis ke Shared R2 Bucket (`vz-desk-assets`, `vzbuilder-media`, dll.), lalu hanya `r2InputKey` yang dikirim ke `vz-converter`.
2. **REST API v1 Internal + Galbay SSO Bearer Token (Untuk layanan Next.js / Angular / Non-CF)**
   - Endpoint: `https://convert.vz.gay/api/v1/convert/jobs`
   - Header wajib: `Authorization: Bearer <token>` dan `X-VZ-Source-App: <service-slug>` (CORS otomatis mengizinkan semua origin `https://*.vz.gay`).

---

## 2. VZ Desk (`desk.vz.gay` · React + Vite + CF Workers)

Repo: `github.com/nabhan-rp/vzdesk`

### `wrangler.toml` (di repo `vzdesk`)
```toml
[[services]]
binding = "VZ_CONVERT_RPC"
service = "vz-converter"
entrypoint = "ConverterRPC"

[[r2_buckets]]
binding = "DESK_R2"
bucket_name = "vz-desk-assets"
```

### `src/utils/converterClient.ts`
```ts
export interface DeskExportRequest {
  r2ObjectKey: string;
  inputFileName: string;
  sourceFormat: string;
  targetFormat: string;
  ocrEnabled?: boolean;
  ocrLanguage?: string;
  callbackDocId?: string;
}

export async function dispatchDeskConversion(
  req: DeskExportRequest,
  ssoBearerToken?: string
) {
  const res = await fetch('https://convert.vz.gay/api/v1/convert/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-VZ-Source-App': 'vz-desk',
      ...(ssoBearerToken ? { Authorization: `Bearer ${ssoBearerToken}` } : {}),
    },
    body: JSON.stringify({
      sourceApp: 'vz-desk',
      inputFileName: req.inputFileName,
      sourceFormat: req.sourceFormat,
      targetFormat: req.targetFormat,
      r2InputKey: req.r2ObjectKey,
      ocrEnabled: req.ocrEnabled ?? false,
      ocrLanguage: req.ocrLanguage ?? 'ind+eng',
      callbackMeta: { docId: req.callbackDocId },
    }),
  });
  if (!res.ok) throw new Error(`VZ Convert error: ${res.status}`);
  return res.json();
}
```

---

## 3. VZ Builder (`builder.vz.gay` · Next.js OpenNext CF Workers)

Repo: `github.com/nabhan-rp/vzbuilder`

### `wrangler.toml` (di repo `vzbuilder`)
```toml
[[services]]
binding = "VZ_CONVERT_SERVICE"
service = "vz-converter"
```

### `app/api/convert/route.ts`
```ts
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const payload = await request.json();

  const upstream = await fetch('https://convert.vz.gay/api/v1/convert/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-VZ-Source-App': 'vz-builder',
      ...(authHeader ? { Authorization: authHeader } : {}),
    },
    body: JSON.stringify({
      sourceApp: 'vz-builder',
      inputFileName: payload.inputFileName,
      sourceFormat: payload.sourceFormat,
      targetFormat: payload.targetFormat,
      r2InputKey: payload.r2InputKey,
      inputBytes: payload.inputBytes ?? 0,
      ocrEnabled: Boolean(payload.ocrEnabled),
    }),
  });

  const data = await upstream.json();
  return NextResponse.json(data, { status: upstream.status });
}
```

---

## 4. VZ Work (`work.vz.gay` · Angular) & Layanan `*.vz.gay` Lainnya

### `src/app/services/vz-convert.service.ts`
```ts
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface VzConvertJobRequest {
  inputFileName: string;
  sourceFormat: string;
  targetFormat: string;
  ocrEnabled?: boolean;
  ocrLanguage?: string;
  inputBytes?: number;
}

@Injectable({ providedIn: 'root' })
export class VzConvertService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = 'https://convert.vz.gay/api/v1';

  enqueueJob(req: VzConvertJobRequest, ssoToken: string): Observable<unknown> {
    const headers = new HttpHeaders({
      Authorization: `Bearer ${ssoToken}`,
      'X-VZ-Source-App': 'vz-work',
    });
    return this.http.post(`${this.apiBase}/convert/jobs`, {
      sourceApp: 'vz-work',
      ...req,
    }, { headers });
  }

  getJobStatus(jobId: string, ssoToken: string): Observable<unknown> {
    const headers = new HttpHeaders({ Authorization: `Bearer ${ssoToken}` });
    return this.http.get(`${this.apiBase}/convert/jobs/${encodeURIComponent(jobId)}`, { headers });
  }
}
```
