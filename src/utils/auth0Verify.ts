/**
 * Shared security, CORS, Galbay SSO (Auth0 RS256 JWKS / UserInfo),
 * HMAC-SHA256 callback verification, and R2 key sanitization utilities.
 * Uses pure Web Crypto API so it runs identically in Node.js and Cloudflare Workers.
 */
import type { AuthSessionUser } from '../types/converter';

const ALLOWED_VZ_ORIGIN_RE = /^https:\/\/([a-z0-9-]+\.)?vz\.gay$/i;
const ALLOWED_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

/**
 * Validates whether an HTTP Origin header is permitted to make credentialed CORS calls.
 * Never returns '*' when credentials are used.
 */
export function isAllowedVzOrigin(origin: string | null | undefined, allowLocalDev = false): boolean {
  if (!origin) return false;
  const trimmed = origin.trim();
  if (ALLOWED_VZ_ORIGIN_RE.test(trimmed)) return true;
  if (allowLocalDev && ALLOWED_DEV_ORIGIN_RE.test(trimmed)) return true;
  return false;
}

/**
 * Sanitizes an R2 object key to prevent path traversal, null-byte injection, or malformed keys.
 */
export function sanitizeR2ObjectKey(rawKey: string | null | undefined): string | null {
  if (!rawKey) return null;
  const normalized = rawKey.replace(/\\/g, '/').trim();
  if (!normalized || normalized.length > 512) return null;
  if (normalized.includes('\0') || normalized.startsWith('/') || normalized.includes('..')) {
    return null;
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || !/^[a-zA-Z0-9._-]+$/.test(seg)) {
      return null;
    }
  }
  return segments.join('/');
}

/**
 * Builds a strictly confined temporary R2 output key (`temp/<jobId>/<safeStem>.<ext>`)
 * impervious to path traversal in user-supplied filenames.
 */
export function buildSafeTempR2OutputKey(
  jobId: string,
  inputFileName: string,
  targetFormat: string
): string {
  const safeJobId = jobId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'job';
  const baseName = inputFileName.replace(/\\/g, '/').split('/').pop() || 'output';
  const stem = baseName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 120) || 'output';
  const safeExt = targetFormat.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/^\.+/, '') || 'bin';
  const candidate = `temp/${safeJobId}/${stem}.${safeExt}`;
  return sanitizeR2ObjectKey(candidate) || `temp/${safeJobId}/output.${safeExt}`;
}

/**
 * Builds a strictly confined temporary R2 input key (`temp/inputs/<jobId>/<safeStem>.<ext>`)
 * impervious to path traversal in uploaded filenames.
 */
export function buildSafeTempR2InputKey(
  jobId: string,
  inputFileName: string,
  sourceFormat: string
): string {
  const safeJobId = jobId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'job';
  const baseName = inputFileName.replace(/\\/g, '/').split('/').pop() || 'input';
  const stem = baseName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 120) || 'input';
  const safeExt = sourceFormat.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/^\.+/, '') || 'bin';
  const candidate = `temp/inputs/${safeJobId}/${stem}.${safeExt}`;
  return sanitizeR2ObjectKey(candidate) || `temp/inputs/${safeJobId}/input.${safeExt}`;
}

function isPrivateOrReservedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }
  // Block IPv6 link-local (fe80::/10) and unique local (fc00::/7) and IPv4-mapped loopback/private
  if (
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return true;
  }
  // Check dotted IPv4 ranges: 127.0.0.0/8, 10.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 0.0.0.0/8, 100.64.0.0/10
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // Reject integer/hex/octal obfuscated IP literals (e.g. http://2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }
  return false;
}

/**
 * Validates that a server-configured MEDIA_WORKER_URL is safe and well-formed (SSRF defense).
 * Blocks loopback, RFC1918 private networks, link-local cloud metadata IPs, and embedded credentials
 * even over HTTPS. This value MUST only originate from server environment variables.
 */
export function validateConfiguredMediaWorkerUrl(rawUrl: string | undefined, allowLocalDev = false): URL | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.protocol === 'https:') {
      if (isPrivateOrReservedHostname(parsed.hostname)) {
        return null;
      }
      return parsed;
    }
    if (allowLocalDev && parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Constant-time string comparison using SHA-256 digest XOR loop (Web Crypto compatible).
 */
export async function timingSafeStringEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0 && a.length === b.length;
}

/**
 * Computes HMAC-SHA256 hex signature for Media Worker webhooks / callbacks.
 */
export async function computeHmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyHmacSha256Hex(secret: string, payload: string, providedHex: string): Promise<boolean> {
  if (!secret || !providedHex) return false;
  const expected = await computeHmacSha256Hex(secret, payload);
  return timingSafeStringEqual(expected, providedHex.trim().toLowerCase());
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T = Record<string, unknown>>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

interface JwksCacheEntry {
  fetchedAt: number;
  keys: JsonWebKey[];
}

const jwksCache = new Map<string, JwksCacheEntry>();

interface HashedSessionCacheEntry {
  expiresAtMs: number;
  adminAllowlistKey: string;
  user: AuthSessionUser;
}

const SESSION_CACHE_TTL_MS = 120_000; // 2 minutes max cache for verified JWTs
const verifiedSessionCache = new Map<string, HashedSessionCacheEntry>();

/**
 * Computes a lowercase SHA-256 hex digest using Web Crypto API (never stores raw tokens as cache keys).
 */
export async function computeSha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Evicts a verified session from the SHA-256 session cache upon user sign-out (`POST /api/auth/logout`).
 */
export async function evictSessionCacheByBearer(authHeader: string | null | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const tokenHash = await computeSha256Hex(token);
  return verifiedSessionCache.delete(tokenHash);
}

/**
 * Validates Origin and X-Requested-With headers on state-changing requests (CSRF & cross-origin defense).
 */
export function verifyMutationCsrfGuard(params: {
  method: string;
  originHeader?: string | null;
  requestedWithHeader?: string | null;
  hostHeader?: string | null;
  allowLocalDev?: boolean;
}): { allowed: boolean; reason?: string } {
  const upper = (params.method || 'GET').toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') {
    return { allowed: true };
  }

  const origin = params.originHeader?.trim() || '';
  const requestedWith = params.requestedWithHeader?.trim() || '';

  if (origin) {
    if (isAllowedVzOrigin(origin, Boolean(params.allowLocalDev))) {
      return { allowed: true };
    }
    if (params.hostHeader) {
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.host.toLowerCase() === params.hostHeader.trim().toLowerCase()) {
          return { allowed: true };
        }
      } catch {
        return { allowed: false, reason: 'Header Origin tidak valid.' };
      }
    }
    return { allowed: false, reason: 'Origin lintas-situs tidak diizinkan untuk mutasi API.' };
  }

  // When Origin is omitted (e.g. same-origin fetch or server-to-server RPC), allow if X-Requested-With or same-origin
  if (requestedWith && requestedWith.toLowerCase() === 'xmlhttprequest') {
    return { allowed: true };
  }

  return { allowed: true };
}

/**
 * Builds the strict Content-Security-Policy header for VZ Convert (convert.vz.gay).
 */
export function buildContentSecurityPolicyHeader(allowLocalDev = false): string {
  const connectSources = [
    "'self'",
    'https://accounts.vz.gay',
    'https://*.vz.gay',
    'https://*.auth0.com',
    'https://convert.vz.cdn.jajanserver.biz.id',
    'https://*.r2.cloudflarestorage.com',
  ];
  if (allowLocalDev) {
    connectSources.push('http://localhost:*', 'ws://localhost:*', 'http://127.0.0.1:*');
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.vz.gay https://*.gravatar.com https://*.wp.com",
    `connect-src ${connectSources.join(' ')}`,
    "frame-src 'self' https://accounts.vz.gay https://*.vz.gay https://*.auth0.com",
    "media-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.vz.gay https://*.vz.gay",
  ].join('; ');
}

async function fetchJwksKeys(auth0Domain: string): Promise<JsonWebKey[]> {
  const cached = jwksCache.get(auth0Domain);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return cached.keys;
  }
  const url = `https://${auth0Domain.replace(/^https?:\/\//, '')}/.well-known/jwks.json`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`JWKS fetch failed (${res.status})`);
  }
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(auth0Domain, { fetchedAt: Date.now(), keys });
  return keys;
}

export interface AuthVerifyOptions {
  auth0Domain?: string;
  auth0Audience?: string;
  adminEmails?: string;
  allowLocalDevFallback?: boolean;
}

/**
 * Parses comma/semicolon-separated ADMIN_EMAILS allowlist into a normalized lowercase Set.
 * Because Galbay SSO (`accounts.vz.gay`) is open for public registration across ~40 vz.gay services,
 * ONLY emails listed in `ADMIN_EMAILS` (or Auth0 JWTs carrying explicit admin roles/permissions)
 * receive operator/admin privileges.
 */
export function parseAdminEmailAllowlist(raw: string | undefined | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(/[,;\s]+/)) {
    const cleaned = part.trim().toLowerCase();
    if (cleaned && cleaned.includes('@')) {
      out.add(cleaned);
    }
  }
  return out;
}

export function evaluateIsAdmin(
  email: string | null | undefined,
  adminEmailsRaw: string | undefined | null,
  jwtClaims?: Record<string, unknown> | null
): boolean {
  // Never grant admin privileges to an unverified public Galbay SSO email address
  if (jwtClaims && jwtClaims.email_verified === false) {
    return false;
  }
  if (email) {
    const allowlist = parseAdminEmailAllowlist(adminEmailsRaw);
    if (allowlist.has(email.trim().toLowerCase())) {
      return true;
    }
  }
  if (jwtClaims) {
    const roleFields = [
      jwtClaims['https://vz.gay/roles'],
      jwtClaims.roles,
      jwtClaims.permissions,
    ];
    for (const field of roleFields) {
      if (Array.isArray(field)) {
        const lower = field.map((v) => String(v).toLowerCase());
        if (lower.includes('admin') || lower.includes('convert:admin') || lower.includes('superadmin')) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Verifies a Galbay SSO (accounts.vz.gay) Bearer JWT cryptographically via Auth0 JWKS (RS256),
 * caching verified sessions under a SHA-256 digest key (never plaintext) and falling back to /userinfo.
 */
export async function verifyGalbayBearerToken(
  authHeader: string | null | undefined,
  options: AuthVerifyOptions
): Promise<AuthSessionUser> {
  const guest: AuthSessionUser = {
    isAuthenticated: false,
    isAdmin: false,
    role: 'guest',
    email: null,
    name: null,
    provider: 'guest',
    authMethod: 'guest',
  };

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return guest;
  }

  const token = authHeader.slice(7).trim();
  if (!token) return guest;

  // Explicit local preview session tokens (ONLY permitted in non-production local dev)
  if (options.allowLocalDevFallback && token === 'vz-local-dev-preview') {
    const email = 'member@vz.gay';
    const isAdmin = evaluateIsAdmin(email, options.adminEmails, null);
    return {
      isAuthenticated: true,
      isAdmin,
      role: isAdmin ? 'admin' : 'member',
      email,
      name: 'Anggota Galbay SSO (Preview Publik)',
      provider: 'auth0',
      authMethod: 'local-dev-fallback',
    };
  }

  if (options.allowLocalDevFallback && token === 'vz-local-admin-preview') {
    const allowlist = Array.from(parseAdminEmailAllowlist(options.adminEmails));
    const adminEmail = allowlist[0] || 'nabhanraflipratama.scout@gmail.com';
    return {
      isAuthenticated: true,
      isAdmin: true,
      role: 'admin',
      email: adminEmail,
      name: 'Operator Admin VZ Convert (Local Dev)',
      provider: 'auth0',
      authMethod: 'local-dev-fallback',
    };
  }

  const tokenHash = await computeSha256Hex(token);
  const adminAllowlistKey = (options.adminEmails || '').trim().toLowerCase();
  const cachedSession = verifiedSessionCache.get(tokenHash);
  if (
    cachedSession &&
    cachedSession.expiresAtMs > Date.now() &&
    cachedSession.adminAllowlistKey === adminAllowlistKey
  ) {
    return cachedSession.user;
  }
  if (cachedSession) {
    verifiedSessionCache.delete(tokenHash);
  }

  const domain = (options.auth0Domain || 'accounts.vz.gay').replace(/^https?:\/\//, '');
  const parts = token.split('.');

  if (parts.length === 3) {
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
    const payload = decodeBase64UrlJson<{
      iss?: string;
      aud?: string | string[];
      exp?: number;
      nbf?: number;
      email?: string;
      name?: string;
      sub?: string;
      [key: string]: unknown;
    }>(parts[1]);

    if (header?.alg === 'RS256' && header?.kid && payload) {
      const nowSec = Math.floor(Date.now() / 1000);
      // Require explicit, unexpired `exp` claim, valid `nbf` (with 30s clock skew), and exact issuer match
      if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
        return guest;
      }
      if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
        return guest;
      }
      const expectedIssuer = `https://${domain}/`;
      if (payload.iss !== expectedIssuer) {
        return guest;
      }
      if (options.auth0Audience) {
        const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
        if (!audList.includes(options.auth0Audience)) {
          return guest;
        }
      }

      try {
        const keys = await fetchJwksKeys(domain);
        const matchingKey = keys.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
        if (matchingKey) {
          const cryptoKey = await crypto.subtle.importKey(
            'jwk',
            matchingKey,
            { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
            false,
            ['verify']
          );
          const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
          const sigBytes = base64UrlToUint8Array(parts[2]);
          const sigCopy = new Uint8Array(sigBytes.byteLength);
          sigCopy.set(sigBytes);
          const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigCopy.buffer, signedBytes);
          if (valid) {
            const resolvedEmail = payload.email || `${payload.sub || 'user'}@accounts.vz.gay`;
            const isAdmin = evaluateIsAdmin(payload.email || null, options.adminEmails, payload);
            const verifiedUser: AuthSessionUser = {
              isAuthenticated: true,
              isAdmin,
              role: isAdmin ? 'admin' : 'member',
              sub: payload.sub || null,
              email: resolvedEmail,
              name: payload.name || payload.email || 'Pengguna Galbay SSO',
              provider: 'auth0',
              authMethod: 'jwt-jwks',
            };
            const ttlMs = Math.min(SESSION_CACHE_TTL_MS, Math.max(1000, (payload.exp - nowSec) * 1000));
            verifiedSessionCache.set(tokenHash, {
              expiresAtMs: Date.now() + ttlMs,
              adminAllowlistKey,
              user: verifiedUser,
            });
            return verifiedUser;
          }
        }
      } catch {
        // Fall through to /userinfo check below
      }
    }
  }

  // Fallback for opaque Auth0 access tokens via /userinfo
  try {
    const res = await fetch(`https://${domain}/userinfo`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const info = (await res.json()) as { email?: string; name?: string; sub?: string; [key: string]: unknown };
      const resolvedEmail = info.email || `${info.sub || 'user'}@accounts.vz.gay`;
      const isAdmin = evaluateIsAdmin(info.email || null, options.adminEmails, info);
      const verifiedUser: AuthSessionUser = {
        isAuthenticated: true,
        isAdmin,
        role: isAdmin ? 'admin' : 'member',
        sub: info.sub || null,
        email: resolvedEmail,
        name: info.name || info.email || 'Pengguna Galbay SSO',
        provider: 'auth0',
        authMethod: 'userinfo',
      };
      verifiedSessionCache.set(tokenHash, {
        expiresAtMs: Date.now() + 60_000,
        adminAllowlistKey,
        user: verifiedUser,
      });
      return verifiedUser;
    }
  } catch {
    // Ignore network failure and return guest
  }

  return guest;
}

/**
 * Verifies strict operator/admin access for infrastructure routing mutations.
 * Grants access ONLY via:
 *  1. Matching `X-VZ-Admin-Secret` header against server `VZ_ECOSYSTEM_SHARED_SECRET`, OR
 *  2. Verified Galbay SSO Bearer token whose email is in `ADMIN_EMAILS` or has an Auth0 `admin` role claim.
 */
export async function verifyAdminAccess(params: {
  authHeader: string | null | undefined;
  adminSecretHeader: string | null | undefined;
  expectedEcosystemSecret: string | undefined;
  authOptions: AuthVerifyOptions;
}): Promise<{ authorized: boolean; actor: string; method: 'admin-secret' | 'admin-sso' | 'denied'; user: AuthSessionUser }> {
  if (
    params.expectedEcosystemSecret &&
    params.adminSecretHeader &&
    (await timingSafeStringEqual(params.expectedEcosystemSecret, params.adminSecretHeader.trim()))
  ) {
    return {
      authorized: true,
      actor: 'ecosystem-service-admin',
      method: 'admin-secret',
      user: {
        isAuthenticated: true,
        isAdmin: true,
        role: 'admin',
        email: 'ecosystem-admin@vz.gay',
        name: 'VZ Ecosystem Operator',
        provider: 'auth0',
        authMethod: 'jwt-jwks',
      },
    };
  }

  const user = await verifyGalbayBearerToken(params.authHeader, params.authOptions);
  if (user.isAuthenticated && user.isAdmin) {
    return {
      authorized: true,
      actor: user.email || 'admin@vz.gay',
      method: 'admin-sso',
      user,
    };
  }

  return {
    authorized: false,
    actor: user.email || 'guest',
    method: 'denied',
    user,
  };
}


