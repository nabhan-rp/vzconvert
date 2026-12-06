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
 * Validates that a server-configured MEDIA_WORKER_URL is safe and well-formed (SSRF defense).
 * This value MUST only originate from server environment variables, never user requests.
 */
export function validateConfiguredMediaWorkerUrl(rawUrl: string | undefined, allowLocalDev = false): URL | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:') {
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
  allowLocalDevFallback?: boolean;
}

/**
 * Verifies a Galbay SSO (accounts.vz.gay) Bearer JWT cryptographically via Auth0 JWKS (RS256),
 * falling back to /userinfo for opaque Auth0 access tokens.
 */
export async function verifyGalbayBearerToken(
  authHeader: string | null | undefined,
  options: AuthVerifyOptions
): Promise<AuthSessionUser> {
  const guest: AuthSessionUser = {
    isAuthenticated: false,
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

  // Explicit local preview session token (ONLY permitted in non-production local dev)
  if (options.allowLocalDevFallback && token === 'vz-local-dev-preview') {
    return {
      isAuthenticated: true,
      email: 'developer@vz.gay',
      name: 'VZ Ecosystem Developer (Preview)',
      provider: 'auth0',
      authMethod: 'local-dev-fallback',
    };
  }

  const domain = (options.auth0Domain || 'accounts.vz.gay').replace(/^https?:\/\//, '');
  const parts = token.split('.');

  if (parts.length === 3) {
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
    const payload = decodeBase64UrlJson<{
      iss?: string;
      aud?: string | string[];
      exp?: number;
      email?: string;
      name?: string;
      sub?: string;
    }>(parts[1]);

    if (header?.alg === 'RS256' && payload) {
      const nowSec = Math.floor(Date.now() / 1000);
      if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
        return guest;
      }
      const expectedIssuer = `https://${domain}/`;
      if (payload.iss && payload.iss !== expectedIssuer) {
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
            return {
              isAuthenticated: true,
              email: payload.email || `${payload.sub || 'user'}@accounts.vz.gay`,
              name: payload.name || payload.email || 'Pengguna Galbay SSO',
              provider: 'auth0',
              authMethod: 'jwt-jwks',
            };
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
      const info = (await res.json()) as { email?: string; name?: string; sub?: string };
      return {
        isAuthenticated: true,
        email: info.email || `${info.sub || 'user'}@accounts.vz.gay`,
        name: info.name || info.email || 'Pengguna Galbay SSO',
        provider: 'auth0',
        authMethod: 'userinfo',
      };
    }
  } catch {
    // Ignore network failure and return guest
  }

  return guest;
}
