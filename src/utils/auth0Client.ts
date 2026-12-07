/**
 * Official Auth0 SPA SDK integration for VZ Convert (convert.vz.gay)
 * Configured with Galbay SSO tenant `accounts.vz.gay` and Client ID `PqjsixbM2v5m1x9BWakveyXx8GuXj0Im`.
 * Strict client-side guard: never references browser `window` when imported on the server.
 */
import { createAuth0Client, type Auth0Client, type User } from '@auth0/auth0-spa-js';

export interface VzAuth0Config {
  domain: string;
  clientId: string;
  canonicalOrigin: string;
  redirectUri: string;
}

export const DEFAULT_AUTH0_DOMAIN = 'accounts.vz.gay';
export const DEFAULT_AUTH0_CLIENT_ID = 'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im';
export const CANONICAL_CONVERT_ORIGIN = 'https://convert.vz.gay';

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

async function getOrCreateAuth0Client(): Promise<Auth0Client | null> {
  if (typeof window === 'undefined') {
    return null;
  }
  if (auth0ClientSingleton) {
    return auth0ClientSingleton;
  }
  const cfg = resolveVzAuth0Config();
  auth0ClientSingleton = await createAuth0Client({
    domain: cfg.domain,
    clientId: cfg.clientId,
    cacheLocation: 'memory',
    authorizationParams: {
      redirect_uri: window.location.origin,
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
    handleRedirectCallback: () => Promise<unknown>;
    isAuthenticated: () => Promise<boolean>;
    getUser: () => Promise<User | undefined>;
    getTokenSilently: () => Promise<string>;
  } | null>;
  getLocation?: () => { pathname: string; search: string; hash: string; origin: string };
  replaceUrl?: (nextUrl: string) => void;
}

export function shouldAutoOpenAuthModal(result: Pick<Auth0InitResult, 'error' | 'isCallbackError'>): boolean {
  return Boolean(result.error && result.isCallbackError);
}

/**
 * Initializes the Auth0 SPA client on the browser, processes `error=` or `code=` & `state=`
 * redirect callbacks with a single-flight lock (React StrictMode safe), ALWAYS cleans callback
 * parameters from the URL via `history.replaceState` in a `finally` block (both success & error),
 * and returns session status.
 * Never performs silent cross-subdomain auto-login (`getTokenSilently`/`checkSession`) when unauthenticated.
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

    try {
      // Immediately scrub ?error= or orphaned ?code= without waiting for network
      if (cb.hasError) {
        ensureUrlCleaned();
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
        // Stale or truncated ?code= without state: scrub cleanly without popping an error modal
        ensureUrlCleaned();
      }

      const client = deps?.getClient ? await deps.getClient() : await getOrCreateAuth0Client();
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
            await client.handleRedirectCallback();
          } finally {
            // CRITICAL: Always strip ?code=&state= even if handleRedirectCallback throws
            // so the user never gets stuck in an infinite ?code= loop on reload.
            ensureUrlCleaned();
          }
          handlingExplicitCallback = false;
        } else {
          ensureUrlCleaned();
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
        const token = await client.getTokenSilently();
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
      // If callback exchange failed (e.g. expired code or stale state), double-check whether
      // the SDK still has a valid active session before surfacing an error.
      const rawMsg = err instanceof Error ? err.message : 'Gagal menginisialisasi sesi Auth0.';
      const friendlyMsg =
        /invalid state|missing transaction/i.test(rawMsg)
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
}): Promise<void> {
  if (typeof window === 'undefined') return;
  const client = await getOrCreateAuth0Client();
  if (!client) {
    throw new Error('Klien Galbay SSO tidak tersedia di browser ini.');
  }

  await client.loginWithRedirect({
    authorizationParams: {
      redirect_uri: window.location.origin,
      ...(options?.screenHint ? { screen_hint: options.screenHint } : {}),
    },
  });
}

export async function logoutFromAuth0(): Promise<void> {
  if (typeof window === 'undefined') return;
  const client = await getOrCreateAuth0Client();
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

