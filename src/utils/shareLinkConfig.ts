/**
 * Temporary 3-Hour Share Link & Cloudflare R2 Custom Domain CDN utilities.
 * Supports both:
 *  1. Share Page Link (`https://convert.vz.gay/s/<token>`) with instant TTL enforcement, live countdown, QR code & HTTP 404 on expiry.
 *  2. Direct R2 CDN Link (`https://convert.vz.cdn.jajanserver.biz.id/temp/shares/<token>/<safeFileName>`) for zero-egress edge download.
 */
import { sanitizeR2ObjectKey } from './vzAuthVerify';

export const DEFAULT_R2_CDN_DOMAIN = 'convert.vz.cdn.jajanserver.biz.id';
export const DEFAULT_SHARE_TTL_SECONDS = 10_800; // Strict 3 hours (180 minutes)
export const MAX_BROWSER_SHARE_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB direct browser upload cap
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{12,48}$/;

export function isValidShareToken(token: string | null | undefined): token is string {
  return Boolean(token && SHARE_TOKEN_RE.test(token));
}

export function normalizeR2CdnBaseUrl(raw?: string | null): string {
  const fallback = `https://${DEFAULT_R2_CDN_DOMAIN}`;
  if (!raw || !raw.trim()) return fallback;
  const trimmed = raw.trim().replace(/\/+$/, '');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return fallback;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return fallback;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return fallback;
  }
}

/**
 * Sanitizes a filename for safe R2 storage and HTTP Content-Disposition headers.
 */
export function sanitizeShareFileName(raw: string | null | undefined, fallbackExt = 'bin'): string {
  const base = String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  const cleaned = base
    .replace(/[\r\n\0"<>|:*?]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+/, '')
    .slice(0, 140);
  if (cleaned && cleaned.includes('.')) {
    return cleaned;
  }
  const safeExt = String(fallbackExt || 'bin').toLowerCase().replace(/[^a-z0-9.]/g, '') || 'bin';
  return `${cleaned || 'vz-converted'}.${safeExt}`;
}

/**
 * Confines all shared files under `temp/shares/<token>/<safeFileName>` so the
 * existing 15-minute `temp/` Cron purge automatically sweeps expired files too.
 */
export function buildShareR2ObjectKey(token: string, fileName: string): string {
  const safeToken = token.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48) || 'share';
  const safeFile = sanitizeShareFileName(fileName);
  const candidate = `temp/shares/${safeToken}/${safeFile}`;
  return sanitizeR2ObjectKey(candidate) || `temp/shares/${safeToken}/file.bin`;
}

export function buildShareUrls(params: {
  appOrigin: string;
  r2CdnUrl?: string | null;
  token: string;
  r2Key: string;
}): {
  shareUrl: string;
  downloadUrl: string;
  cdnDirectUrl: string;
} {
  const origin = params.appOrigin.replace(/\/+$/, '');
  const cdnBase = normalizeR2CdnBaseUrl(params.r2CdnUrl);
  const encodedKey = params.r2Key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return {
    shareUrl: `${origin}/s/${encodeURIComponent(params.token)}`,
    downloadUrl: `${origin}/api/v1/shares/${encodeURIComponent(params.token)}/download`,
    cdnDirectUrl: `${cdnBase}/${encodedKey}`,
  };
}

export function extractShareTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/s\/([A-Za-z0-9_-]{4,64})\/?$/);
  if (!match) return null;
  return match[1];
}

export function isShareExpired(expiresAtIso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAtIso) return true;
  const parsed = Date.parse(expiresAtIso);
  if (!Number.isFinite(parsed)) return true;
  return nowMs >= parsed;
}

export function formatRemainingCountdown(
  expiresAtIso: string,
  lang: 'id' | 'en',
  nowMs = Date.now()
): { expired: boolean; text: string; remainingSec: number } {
  const targetMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(targetMs) || nowMs >= targetMs) {
    return {
      expired: true,
      text: lang === 'id' ? 'Kedaluwarsa (404)' : 'Expired (404)',
      remainingSec: 0,
    };
  }
  const remainingSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const h = Math.floor(remainingSec / 3600);
  const m = Math.floor((remainingSec % 3600) / 60);
  const s = remainingSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const text =
    lang === 'id'
      ? `${h}j ${pad(m)}m ${pad(s)}d`
      : `${h}h ${pad(m)}m ${pad(s)}s`;
  return { expired: false, text, remainingSec };
}

export function generateUrlSafeShareToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
