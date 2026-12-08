/**
 * Official Auth0 SPA SDK integration for VZ Convert (convert.vz.gay)
 * Configured with Galbay SSO tenant `accounts.vz.gay` and Client ID `PqjsixbM2v5m1x9BWakveyXx8GuXj0Im`.
 * Strict client-side guard: never references browser `window` when imported on the server.
 */
import { Auth0Client, type User } from '@auth0/auth0-spa-js';

export interface VzAuth0Config {
  domain: string;
  clientId: string;
  canonicalOrigin: string;
  redirectUri: string;
}

export const DEFAULT_AUTH0_DOMAIN = 'accounts.vz.gay';
export const DEFAULT_AUTH0_CLIENT_ID = 'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im';
export const CANONICAL_CONVERT_ORIGIN = 'https://convert.vz.gay';
const AUTH0_TX_PREFIX = 'a0.spajs.txs.';
const VZ_SSO_OPT_IN_KEY = 'vz_sso_opt_in';

export function resolveVzAuth0Config(runtimeOrigin?: string): VzAuth0Config {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const domain = (metaEnv.VITE_AUTH0_DOMAIN || DEFAULT_AUTH0_DOMAIN).trim();
  const clientId = (metaEnv.VITE_AUTH0_CLIENT_ID || DEFAULT_AUTH0_CLIENT_ID).trim();
  const origin =
    runtimeOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : CANONICAL_CONVERT_ORIGIN);

  return {
    domain,
    clientId,
    canonicalOrigin: CANONICAL_CONVERT_ORIGIN,
    redirectUri: origin,
  };
}

/**
 * Strict open-redirect guard for post-login `returnTo` paths (aligned with vzrtc/src/utils/ssoSecurity.ts).
 * Rejects protocol-relative URLs (`//evil.com`), external origins, `javascript:`/`data:` schemes,
 * backslash tricks (`/\evil.com`), and control characters.
 */
export function sanitizeSsoReturnTo(
  rawReturnTo: string | null | undefined,
  currentOrigin = CANONICAL_CONVERT_ORIGIN
): string {
  if (!rawReturnTo || typeof rawReturnTo !== 'string') return '/';
  const trimmed = rawReturnTo.trim();
  if (!trimmed) return '/';

  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) {
    return '/';
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }

  try {
    const base = new URL(currentOrigin);
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base.origin) {
      return '/';
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return '/';
    }
    const cleanPath = stripAuth0CallbackParamsFromUrl(resolved.pathname, resolved.search, resolved.hash);
    return cleanPath.startsWith('/') && !cleanPath.startsWith('//') ? cleanPath : '/';
  } catch {
    return '/';
  }
}

/**
 * Prunes stale or orphaned Auth0 PKCE transaction entries (`a0.spajs.txs.*` and `_legacy_a0.spajs.txs.*`)
 * from sessionStorage, localStorage, and first-party cookies so leftover transaction states never collide.
 */
export function pruneStaleAuth0Transactions(clientId = DEFAULT_AUTH0_CLIENT_ID): number {
  if (typeof window === 'undefined') return 0;
  let removed = 0;

  const cleanStorage = (storage: Storage | undefined) => {
    if (!storage) return;
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && (key.startsWith(AUTH0_TX_PREFIX) || key.startsWith(`_legacy_${AUTH0_TX_PREFIX}`))) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        storage.removeItem(key);
        removed += 1;
      }
    } catch {
      // Ignore storage access errors in restricted privacy contexts
    }
  };

  cleanStorage(window.sessionStorage);
  cleanStorage(window.localStorage);

  if (typeof document !== 'undefined' && typeof document.cookie === 'string') {
    try {
      const cookies = document.cookie.split(';');
      for (const entry of cookies) {
        const eqIdx = entry.indexOf('=');
        const rawName = (eqIdx >= 0 ? entry.slice(0, eqIdx) : entry).trim();
        if (
          rawName.startsWith(AUTH0_TX_PREFIX) ||
          rawName.startsWith(`_legacy_${AUTH0_TX_PREFIX}`) ||
          rawName === `${AUTH0_TX_PREFIX}${clientId}`
        ) {
          document.cookie = `${rawName}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
          removed += 1;
        }
      }
    } catch {
      // Ignore cookie access errors
    }
  }

  return removed;
}

function hasAuth0SessionHintCookie(clientId = DEFAULT_AUTH0_CLIENT_ID): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const cookieStr = document.cookie || '';
    if (
      cookieStr.includes(`auth0.${clientId}.is.authenticated=true`) ||
      cookieStr.includes(`_legacy_auth0.${clientId}.is.authenticated=true`) ||
      cookieStr.includes('auth0.is.authenticated=true')
    ) {
      return true;
    }
    return window.localStorage?.getItem(VZ_SSO_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function clearAuth0SessionHint(clientId = DEFAULT_AUTH0_CLIENT_ID): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(VZ_SSO_OPT_IN_KEY);
  } catch {
    // Ignore
  }
  if (typeof document !== 'undefined') {
    try {
      document.cookie = `auth0.${clientId}.is.authenticated=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      document.cookie = `_legacy_auth0.${clientId}.is.authenticated=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    } catch {
      // Ignore
    }
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'Auth0 operation timed out'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(label));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function isLocalPreviewHostAllowed(options?: {
  hostname?: string;
  isProd?: boolean;
}): boolean {
  const metaEnv = (import.meta as unknown as { env?: { PROD?: boolean } }).env;
  const isProd = options?.isProd !== undefined ? options.isProd : Boolean(metaEnv?.PROD);
  if (isProd) {
    return false;
  }

  const rawHost =
    options?.hostname !== undefined
      ? options.hostname
      : typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : '';

  const normalized = rawHost.trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]' || normalized === '::1';
}

export function hasAuth0CallbackParams(search: string): {
  hasError: boolean;
  errorDescription: string | null;
  hasCodeAndState: boolean;
  hasOrphanCode: boolean;
  hasAnyCallbackParam: boolean;
} {
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const error = params.get('error');
  const errorDesc = params.get('error_description');
  const code = params.get('code');
  const state = params.get('state');
  const hasError = Boolean(error);
  const hasCodeAndState = Boolean(code && state);
  const hasOrphanCode = Boolean((code && !state) || (!code && state));

  return {
    hasError,
    errorDescription: hasError ? errorDesc || error || 'Gagal memproses callback Auth0.' : null,
    hasCodeAndState,
    hasOrphanCode,
    hasAnyCallbackParam: hasError || hasCodeAndState || hasOrphanCode,
  };
}

/**
 * Pure helper that strips Auth0 OAuth callback parameters (`code`, `state`, `error`,
 * `error_description`, `session_state`) from a URL while preserving unrelated query params and hash.
 */
export function stripAuth0CallbackParamsFromUrl(
  pathname: string,
  search: string,
  hash = ''
): string {
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  for (const key of ['code', 'state', 'error', 'error_description', 'session_state']) {
    params.delete(key);
  }
  const remaining = params.toString();
  const cleanPath = pathname || '/';
  return `${cleanPath}${remaining ? `?${remaining}` : ''}${hash || ''}`;
}

let auth0ClientSingleton: Auth0Client | null = null;
let inFlightInitPromise: Promise<Auth0InitResult> | null = null;
let lastConsumedCallbackKey: string | null = null;

export function resetAuth0InitForTest(): void {
  auth0ClientSingleton = null;
  inFlightInitPromise = null;
  lastConsumedCallbackKey = null;
}

/**
 * Synchronously constructs (or returns the cached) `Auth0Client` instance WITHOUT calling
 * `createAuth0Client()` (which internally runs `await client.checkSession()` and can block for 60s
 * before returning the client instance). Matches `vzdesk`, `vzrtc`, `vzbuilder`, and `vzfithealth`.
 */
function getOrCreateAuth0ClientSync(): Auth0Client | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (auth0ClientSingleton) {
    return auth0ClientSingleton;
  }
  const cfg = resolveVzAuth0Config();
  auth0ClientSingleton = new Auth0Client({
    domain: cfg.domain,
    clientId: cfg.clientId,
    cacheLocation: 'memory',
    useRefreshTokens: true,
    useRefreshTokensFallback: true,
    authorizeTimeoutInSeconds: 6,
    authorizationParams: {
      redirect_uri: window.location.origin,
      scope: 'openid profile email',
    },
  });
  return auth0ClientSingleton;
}

export interface Auth0InitResult {
  isAuthenticated: boolean;
  user: User | null;
  accessToken: string | null;
  error: string | null;
  /**
   * True ONLY when the current URL explicitly carried an OAuth redirect callback error
   * (`?error=...` or failed `code`/`state` exchange). Background init failures (e.g. offline PWA,
   * restricted storage, insecure local preview) set this to false so the login modal NEVER pops up
   * unprompted on initial page load.
   */
  isCallbackError: boolean;
  cleanedUrl?: string | null;
}

export interface Auth0InitRuntimeDeps {
  getClient?: () => Promise<{
    handleRedirectCallback: (url?: string) => Promise<unknown>;
    isAuthenticated: () => Promise<boolean>;
    getUser: () => Promise<User | undefined>;
    getTokenSilently: () => Promise<string>;
    checkSession?: () => Promise<void>;
  } | null>;
  getLocation?: () => { pathname: string; search: string; hash: string; origin: string };
  replaceUrl?: (nextUrl: string) => void;
}

export function shouldAutoOpenAuthModal(result: Pick<Auth0InitResult, 'error' | 'isCallbackError'>): boolean {
  return Boolean(result.error && result.isCallbackError);
}

/**
 * Initializes the Auth0 SPA client on the browser, synchronously scrubs `error=`, `code=`, and `state=`
 * from the browser address bar on millisecond 0 BEFORE any async operation, passes the captured
 * callback URL explicitly to `client.handleRedirectCallback(fullCallbackUrl)` with a single-flight lock,
 * and returns session status.
 */
export async function initVzAuth0Client(deps?: Auth0InitRuntimeDeps): Promise<Auth0InitResult> {
  if (!deps && typeof window === 'undefined') {
    return { isAuthenticated: false, user: null, accessToken: null, error: null, isCallbackError: false };
  }

  if (inFlightInitPromise && !deps) {
    return inFlightInitPromise;
  }

  const run = async (): Promise<Auth0InitResult> => {
    const loc = deps?.getLocation
      ? deps.getLocation()
      : {
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
          origin: window.location.origin,
        };

    const fullCallbackUrl = `${loc.origin}${loc.pathname || '/'}${loc.search || ''}${loc.hash || ''}`;

    const replaceUrl =
      deps?.replaceUrl ||
      ((nextUrl: string) => {
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState({}, document.title, nextUrl);
        }
      });

    const cb = hasAuth0CallbackParams(loc.search);
    const cleanedUrl = cb.hasAnyCallbackParam
      ? stripAuth0CallbackParamsFromUrl(loc.pathname, loc.search, loc.hash)
      : null;

    let handlingExplicitCallback = false;
    let urlCleaned = false;
    const ensureUrlCleaned = () => {
      if (cleanedUrl && !urlCleaned) {
        urlCleaned = true;
        try {
          replaceUrl(cleanedUrl);
        } catch {
          // Ignore restricted history API contexts
        }
      }
    };

    // CRITICAL: Scrub ?code=&state=, ?error=, or orphan ?code= synchronously on millisecond 0
    // before ANY async call so callback parameters never remain stuck in the browser address bar.
    if (cb.hasAnyCallbackParam) {
      ensureUrlCleaned();
    }

    try {
      if (cb.hasError) {
        pruneStaleAuth0Transactions();
        return {
          isAuthenticated: false,
          user: null,
          accessToken: null,
          error: cb.errorDescription,
          isCallbackError: true,
          cleanedUrl,
        };
      }

      if (cb.hasOrphanCode) {
        pruneStaleAuth0Transactions();
      }

      const client = deps?.getClient ? await deps.getClient() : getOrCreateAuth0ClientSync();
      if (!client) {
        return {
          isAuthenticated: false,
          user: null,
          accessToken: null,
          error: null,
          isCallbackError: false,
          cleanedUrl: urlCleaned ? cleanedUrl : null,
        };
      }

      if (cb.hasCodeAndState) {
        const callbackKey = `${loc.pathname}${loc.search}`;
        if (lastConsumedCallbackKey !== callbackKey) {
          lastConsumedCallbackKey = callbackKey;
          handlingExplicitCallback = true;
          try {
            await withTimeout(
              client.handleRedirectCallback(fullCallbackUrl),
              10_000,
              'Pertukaran token callback Galbay SSO melampaui batas waktu.'
            );
            try {
              if (typeof window !== 'undefined') {
                window.localStorage?.setItem(VZ_SSO_OPT_IN_KEY, '1');
              }
            } catch {
              // Ignore storage quota errors
            }
          } catch (cbErr) {
            pruneStaleAuth0Transactions();
            // Attempt fast silent session recovery in case accounts.vz.gay already established an active session
            if (typeof client.checkSession === 'function') {
              try {
                await withTimeout(client.checkSession(), 4500, 'Silent session recovery timed out');
              } catch {
                // Ignore silent recovery error
              }
            }
            const recovered = await client.isAuthenticated();
            if (!recovered) {
              throw cbErr;
            }
          } finally {
            ensureUrlCleaned();
          }
          handlingExplicitCallback = false;
        }
      } else if (!deps?.getClient && hasAuth0SessionHintCookie() && typeof client.checkSession === 'function') {
        // Restore active Galbay SSO session on normal page load with a strict 4.5s timeout guard
        try {
          await withTimeout(client.checkSession(), 4500, 'Pemeriksaan sesi Galbay SSO melampaui batas waktu.');
        } catch {
          clearAuth0SessionHint();
        }
      }

      const isAuthenticated = await client.isAuthenticated();
      if (!isAuthenticated) {
        return {
          isAuthenticated: false,
          user: null,
          accessToken: null,
          error: null,
          isCallbackError: false,
          cleanedUrl: urlCleaned ? cleanedUrl : null,
        };
      }

      const user = (await client.getUser()) || null;
      let accessToken: string | null = null;
      try {
        const token = await withTimeout(client.getTokenSilently(), 4500, 'Pengambilan token gagal.');
        accessToken = token || null;
      } catch {
        accessToken = null;
      }

      return {
        isAuthenticated: true,
        user,
        accessToken,
        error: null,
        isCallbackError: false,
        cleanedUrl: urlCleaned ? cleanedUrl : null,
      };
    } catch (err) {
      ensureUrlCleaned();
      const rawMsg = err instanceof Error ? err.message : 'Gagal menginisialisasi sesi Auth0.';
      const friendlyMsg =
        /invalid state|missing transaction|state_mismatch/i.test(rawMsg)
          ? 'Sesi callback Galbay SSO sudah kedaluwarsa atau terbuka di tab lain. Silakan klik Masuk kembali.'
          : rawMsg;
      return {
        isAuthenticated: false,
        user: null,
        accessToken: null,
        error: friendlyMsg,
        isCallbackError: handlingExplicitCallback,
        cleanedUrl: urlCleaned ? cleanedUrl : null,
      };
    } finally {
      ensureUrlCleaned();
    }
  };

  if (deps) {
    return run();
  }

  inFlightInitPromise = run().finally(() => {
    inFlightInitPromise = null;
  });
  return inFlightInitPromise;
}

export async function loginWithAuth0Redirect(options?: {
  screenHint?: 'login' | 'signup';
  returnTo?: string;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  pruneStaleAuth0Transactions();
  const client = getOrCreateAuth0ClientSync();
  if (!client) {
    throw new Error('Klien Galbay SSO tidak tersedia di browser ini.');
  }

  try {
    window.localStorage?.setItem(VZ_SSO_OPT_IN_KEY, '1');
  } catch {
    // Ignore storage errors
  }

  const safeReturnTo = sanitizeSsoReturnTo(
    options?.returnTo || `${window.location.pathname}${window.location.search}${window.location.hash}`,
    window.location.origin
  );

  await client.loginWithRedirect({
    appState: { returnTo: safeReturnTo },
    authorizationParams: {
      redirect_uri: window.location.origin,
      scope: 'openid profile email',
      ...(options?.screenHint ? { screen_hint: options.screenHint } : {}),
    },
    openUrl: (url: string) => {
      window.location.assign(url);
    },
  });
}

export async function logoutFromAuth0(): Promise<void> {
  if (typeof window === 'undefined') return;
  pruneStaleAuth0Transactions();
  clearAuth0SessionHint();
  const client = getOrCreateAuth0ClientSync();
  if (!client) return;

  await client.logout({
    logoutParams: {
      returnTo: window.location.origin,
    },
  });
}

/**
 * Computes a deterministic FNV-1a 32-bit integrity checksum for non-sensitive client preferences
 * stored in localStorage (`vz_theme`, `vz_lang`) so tampered storage values are rejected.
 * Note: Auth0 Bearer tokens are NEVER stored in localStorage (kept strictly in React memory).
 */
export function computeStorageChecksum(key: string, value: string): string {
  const payload = `vzconvert:v1:${key}:${value}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function writeVerifiedLocalStorage(key: string, value: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const checksum = computeStorageChecksum(key, value);
    window.localStorage.setItem(key, value);
    window.localStorage.setItem(`${key}__sig`, checksum);
  } catch {
    // Ignore storage quota errors
  }
}

export function readVerifiedLocalStorage<T extends string>(
  key: string,
  allowedValues: readonly T[],
  fallback: T
): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || !allowedValues.includes(raw as T)) {
      return fallback;
    }
    const storedSig = window.localStorage.getItem(`${key}__sig`);
    const expectedSig = computeStorageChecksum(key, raw);
    if (storedSig && storedSig !== expectedSig) {
      // Tampered checksum detected: reset to clean value + checksum
      writeVerifiedLocalStorage(key, fallback);
      return fallback;
    }
    if (!storedSig) {
      // Upgrade legacy un-check-summed value in place
      writeVerifiedLocalStorage(key, raw);
    }
    return raw as T;
  } catch {
    return fallback;
  }
}

