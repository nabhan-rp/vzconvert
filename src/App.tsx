/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthSsoModal } from './components/AuthSsoModal';
import { BrandFooter } from './components/BrandFooter';
import { ChangelogView } from './components/ChangelogView';
import { ConverterWorkspace } from './components/ConverterWorkspace';
import { EcosystemIntegrationView } from './components/EcosystemIntegrationView';
import { GuestClaimBanner } from './components/GuestClaimBanner';
import { JobsHistoryView } from './components/JobsHistoryView';
import { LegalAndReleaseView } from './components/LegalAndReleaseView';
import { MediaStudioLiteView } from './components/MediaStudioLiteView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PdfStudioView } from './components/PdfStudioView';
import { ShareDownloadView } from './components/ShareDownloadView';
import { ShareLinkModal } from './components/ShareLinkModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VzPackageView } from './components/VzPackageView';
import type { QueuedRemoteUrlDraft } from './components/UrlIngestPanel';
import {
  detectFormatFromFileName,
  getCategorySeoSlug,
  getSupportedTargets,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
} from './data/formats';
import { buildRouteJsonLd } from './utils/seoAndCrawlerAssets';
import type {
  AppView,
  AuthSessionUser,
  ConversionOptions,
  ConversionQueueItem,
  FormatCategory,
  JobQueueTelemetry,
  Language,
  PendingGuestClaimSummary,
  QueueStatusResponse,
  ServerConversionJob,
  ShareLinkRecord,
  SystemCapabilitiesResponse,
  ThemeMode,
} from './types/converter';
import {
  CloudContainerRequiredError,
  createSampleFile,
  executeClientConversion,
  packCompletedBatchIntoZip,
  triggerBlobDownload,
  triggerStreamingFileDownload,
  type SampleFileKind,
} from './utils/browserMediaEngine';
import {
  broadcastAuthSyncEvent,
  clearVolatileAuthSessionStorage,
  initVzAccountsClient,
  loginWithVzAccountsRedirect,
  logoutFromVzAccounts,
  readLastActiveAccountSub,
  readVerifiedLocalStorage,
  resolveVzAccountsConfig,
  shouldAutoOpenAuthModal,
  subscribeAuthSyncEvents,
  writeLastActiveAccountSub,
  writeVerifiedLocalStorage,
} from './utils/vzAccountsClient';
import {
  getMaxBatchFiles,
  resolveQuotaPolicy,
  validateFileAgainstQuota,
} from './utils/quotaConfig';
import {
  extractShareTokenFromPath,
  isShareExpired,
} from './utils/shareLinkConfig';
import { parseApiJsonResponse } from './utils/apiResponse';
import { uploadCloudJobWithProgressAndMultipart } from './utils/r2MultipartAndStream';
import { PWAInstallGuideModal } from './components/PWAInstallGuideModal';
import { isConversionPairSupportedOffline } from './utils/pwaDeviceCapabilities';
import { usePwaInstallAndOffline } from './utils/usePwaInstallAndOffline';
import { mergePdfDocuments } from './utils/documentEngine';
import {
  classifyBatchMergeSelection,
  mergeArchivesLocally,
  mergePcmWavBytes,
  packMultiFileSplitBundlesToZip,
  parsePcmWavBytes,
  planMediaSplitSegments,
  splitWavIntoZip,
} from './utils/mediaSplitMergeEngine';
import { validateInputFormatExtension } from './utils/remoteUrlIngestion';
import {
  createAsyncConcurrencyLimiter,
  isTrackableRemoteQueueItem,
  MAX_CONCURRENT_CLOUD_UPLOADS,
  MAX_INLINE_BLOB_DOWNLOAD_BYTES,
  reconcileQueueItemWithServerJob,
  reconcileQueueItemWithTelemetry,
  resolveCloudJobPollBudgetMs,
} from './utils/cloudJobSync';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const defaultTheme: ThemeMode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return readVerifiedLocalStorage<ThemeMode>('vz_theme', ['light', 'dark'], defaultTheme);
}

function getInitialLang(): Language {
  if (typeof window === 'undefined') return 'id';
  try {
    const queryLang = new URLSearchParams(window.location.search).get('lang')?.toLowerCase();
    if (queryLang === 'en' || queryLang === 'id') {
      return queryLang;
    }
  } catch {
    // ignore malformed search query
  }
  return readVerifiedLocalStorage<Language>('vz_lang', ['id', 'en'], 'id');
}

function resolveViewFromPath(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/changelog') return 'changelog';
  if (clean === '/pdf-studio') return 'pdf-studio';
  if (clean === '/media-studio') return 'media-studio';
  if (clean === '/vz-package') return 'vz-package';
  if (clean === '/jobs') return 'jobs';
  if (clean === '/api-docs' || clean === '/ecosystem') return 'ecosystem';
  if (clean === '/legal') return 'legal';
  return 'converter';
}

function resolvePathForView(view: AppView): string {
  switch (view) {
    case 'changelog':
      return '/changelog';
    case 'pdf-studio':
      return '/pdf-studio';
    case 'media-studio':
      return '/media-studio';
    case 'vz-package':
      return '/vz-package';
    case 'jobs':
      return '/jobs';
    case 'ecosystem':
      return '/api-docs';
    case 'legal':
      return '/legal';
    default:
      return '/';
  }
}

function syncClientSeoHead(pathname: string): void {
  if (typeof document === 'undefined') return;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const isPrivateRoute = cleanPath.startsWith('/s/') || cleanPath === '/jobs';
  const seo = resolveDynamicSeoMeta(cleanPath);
  const canonicalUrl = `https://convert.vz.gay${seo.canonicalPath === '/' ? '/' : seo.canonicalPath}`;

  document.title = seo.title;

  const setMetaContent = (selector: string, content: string) => {
    const el = document.querySelector<HTMLMetaElement>(selector);
    if (el) el.setAttribute('content', content);
  };

  setMetaContent(
    'meta[name="robots"]',
    isPrivateRoute
      ? 'noindex, nofollow, noarchive'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  setMetaContent('meta[name="description"]', seo.description);
  setMetaContent('meta[name="keywords"]', seo.keywords);
  setMetaContent('meta[property="og:title"]', seo.title);
  setMetaContent('meta[property="og:description"]', seo.description);
  setMetaContent('meta[property="og:url"]', canonicalUrl);
  setMetaContent('meta[property="og:image"]', seo.ogImageUrl);
  setMetaContent('meta[property="og:image:secure_url"]', seo.ogImageUrl);
  setMetaContent('meta[name="twitter:title"]', seo.title);
  setMetaContent('meta[name="twitter:description"]', seo.description);
  setMetaContent('meta[name="twitter:url"]', canonicalUrl);
  setMetaContent('meta[name="twitter:image"]', seo.ogImageUrl);

  const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalLink) canonicalLink.setAttribute('href', canonicalUrl);

  document
    .querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')
    .forEach((linkEl) => {
      const langAttr = linkEl.getAttribute('hreflang');
      linkEl.setAttribute('href', langAttr === 'en' ? `${canonicalUrl}?lang=en` : canonicalUrl);
    });

  const jsonLdEl = document.getElementById('vz-jsonld');
  if (jsonLdEl) {
    jsonLdEl.textContent = isPrivateRoute ? '' : buildRouteJsonLd(cleanPath);
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>(() =>
    typeof window !== 'undefined' ? resolveViewFromPath(window.location.pathname) : 'converter'
  );
  const [lang, setLang] = useState<Language>(getInitialLang);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [pwaOfflineGateNotice, setPwaOfflineGateNotice] = useState<string | null>(null);
  const pwa = usePwaInstallAndOffline();

  // In-memory Akun VZ access token (never written to localStorage/sessionStorage)
  const [authBearerToken, setAuthBearerToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthSessionUser>({
    isAuthenticated: false,
    isAdmin: false,
    role: 'guest',
    email: null,
    name: null,
    provider: 'guest',
    authMethod: 'guest',
  });

  const [capabilities, setCapabilities] = useState<SystemCapabilitiesResponse | null>(null);
  const [jobs, setJobs] = useState<ServerConversionJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [queueStatus, setQueueStatus] = useState<QueueStatusResponse | null>(null);
  const [queue, setQueue] = useState<ConversionQueueItem[]>([]);
  const [seoPairBanner, setSeoPairBanner] = useState<{ sourceExt: string; targetExt: string } | null>(null);
  const [formatDirectoryMeta, setFormatDirectoryMeta] = useState<{
    h1: string;
    subtitle: string;
    isDirectory: boolean;
  } | null>(null);
  const [requestedCatalogCategory, setRequestedCatalogCategory] = useState<{
    category: FormatCategory;
    seq: number;
  } | null>(null);
  const [preferredSourceExt, setPreferredSourceExt] = useState<string>('auto');
  const [preferredTargetExt, setPreferredTargetExt] = useState<string>('pdf');
  const [quotaNotices, setQuotaNotices] = useState<string[]>([]);
  const [zipBundling, setZipBundling] = useState(false);
  const [mergeRunning, setMergeRunning] = useState(false);
  const [downloadingItemId, setDownloadingItemId] = useState<string | null>(null);
  const [pendingGuestClaim, setPendingGuestClaim] = useState<PendingGuestClaimSummary | null>(null);
  const [guestClaimBusy, setGuestClaimBusy] = useState<'claim' | 'discard' | null>(null);
  const [guestClaimError, setGuestClaimError] = useState<string | null>(null);
  const [recoveredLegacyCount, setRecoveredLegacyCount] = useState(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [studioResetKey, setStudioResetKey] = useState(0);

  // Share link state (3-hour temporary download links & /s/:token route)
  const [activeShareRouteToken, setActiveShareRouteToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractShareTokenFromPath(window.location.pathname) : null
  );
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareModalRecord, setShareModalRecord] = useState<ShareLinkRecord | null>(null);
  const [shareModalLoading, setShareModalLoading] = useState(false);
  const [shareModalError, setShareModalError] = useState<string | null>(null);
  const [shareRevoking, setShareRevoking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const inFlightConvertIdsRef = useRef<Set<string>>(new Set());
  const cloudUploadLimiterRef = useRef(createAsyncConcurrencyLimiter(MAX_CONCURRENT_CLOUD_UPLOADS));
  const queueRef = useRef<ConversionQueueItem[]>(queue);
  const suppressAutoFetchRef = useRef(false);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const wipeAllSessionClientState = useCallback(() => {
    for (const ctrl of activeUploadControllersRef.current.values()) {
      try {
        ctrl.abort();
      } catch {
        // ignore abort error
      }
    }
    activeUploadControllersRef.current.clear();
    inFlightConvertIdsRef.current.clear();

    for (const item of queueRef.current) {
      if (item.result?.previewDataUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(item.result.previewDataUrl);
        } catch {
          // ignore revoke error
        }
      }
    }

    setJobs([]);
    setQueue([]);
    setQueueStatus(null);
    setQuotaNotices([]);
    setPendingGuestClaim(null);
    setGuestClaimBusy(null);
    setGuestClaimError(null);
    setRecoveredLegacyCount(0);
    setShareModalOpen(false);
    setShareModalRecord(null);
    setShareModalError(null);
    setStudioResetKey((k) => k + 1);
    clearVolatileAuthSessionStorage();
  }, []);

  // Sync dark mode class & checksum-verified vz_theme localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    writeVerifiedLocalStorage('vz_theme', theme);
  }, [theme]);

  useEffect(() => {
    writeVerifiedLocalStorage('vz_lang', lang);
  }, [lang]);

  // Reset scroll to top on view switch so users always land at the page header
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeView]);

  // Detect dynamic SEO format-pair path (e.g. /docx-ke-pdf), /formats directory, /changelog, and browser history changes for /s/:token
  useEffect(() => {
    const syncRoute = () => {
      const cleanPath = window.location.pathname;
      const shareTok = extractShareTokenFromPath(cleanPath);
      setActiveShareRouteToken(shareTok);
      syncClientSeoHead(cleanPath);
      if (!shareTok) {
        const nextView = resolveViewFromPath(cleanPath);
        setActiveView(nextView);
        const seo = resolveDynamicSeoMeta(cleanPath);
        if (seo.sourceExt && seo.targetExt) {
          setSeoPairBanner({ sourceExt: seo.sourceExt, targetExt: seo.targetExt });
          setPreferredSourceExt(seo.sourceExt);
          setPreferredTargetExt(seo.targetExt);
          setFormatDirectoryMeta(null);
        } else if (seo.canonicalPath === '/formats' || seo.categoryId) {
          setSeoPairBanner(null);
          setFormatDirectoryMeta({
            h1: seo.h1,
            subtitle: seo.subtitle,
            isDirectory: true,
          });
          setRequestedCatalogCategory((prev) => ({
            category: seo.categoryId ?? 'document',
            seq: (prev?.seq ?? 0) + 1,
          }));
        } else {
          setSeoPairBanner(null);
          setFormatDirectoryMeta(null);
        }
      }
    };
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const fetchCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/capabilities');
      if (res.ok) {
        const data = (await res.json()) as SystemCapabilitiesResponse;
        setCapabilities(data);
      }
    } catch {
      // Offline / static fallback gracefully handled
    }
  }, []);

  const fetchJobs = useCallback(async () => {
    if (suppressAutoFetchRef.current) return;
    setJobsLoading(true);
    try {
      const res = await fetch('/api/v1/convert/jobs', {
        credentials: 'same-origin',
        headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          jobs: ServerConversionJob[];
          authenticated?: boolean;
        };
        if (authUser.isAuthenticated && data.authenticated === false) {
          if (authBearerToken) {
            setAuthBearerToken(null);
          }
          setSessionNotice(
            lang === 'id'
              ? 'Sesi Akun VZ berakhir — berkas hasil konversi di sesi ini tetap dapat diunduh & dibagikan. Silakan Masuk kembali untuk menyinkronkan ke akun Anda.'
              : 'Your VZ Account session expired — completed files in this session remain downloadable and shareable. Sign in again to sync them to your account.'
          );
        }
        const nextJobs = Array.isArray(data.jobs) ? data.jobs : [];
        setJobs(nextJobs);
        if (nextJobs.length > 0) {
          const byId = new Map(nextJobs.map((j) => [j.id, j]));
          setQueue((prev) => {
            let changed = false;
            const next = prev.map((item) => {
              if (!isTrackableRemoteQueueItem(item) || !item.remoteJobId) return item;
              const srv = byId.get(item.remoteJobId);
              if (!srv) return item;
              const reconciled = reconcileQueueItemWithServerJob(item, srv);
              if (reconciled !== item) {
                changed = true;
              }
              return reconciled;
            });
            return changed ? next : prev;
          });
        }
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setJobsLoading(false);
    }
  }, [authBearerToken, authUser.isAuthenticated, authUser.sub, lang]);

  const fetchQueueStatus = useCallback(
    async (explicitJobIds?: string[]) => {
      if (suppressAutoFetchRef.current) return;
      try {
        const ids = Array.from(
          new Set((explicitJobIds ?? []).filter((id) => typeof id === 'string' && id.trim().length > 0))
        ).slice(0, 25);
        const query = ids.length > 0 ? `?jobIds=${encodeURIComponent(ids.join(','))}` : '';
        const res = await fetch(`/api/v1/queue/status${query}`, {
          credentials: 'same-origin',
          headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as QueueStatusResponse;
        if (!data || !data.pools) return;
        setQueueStatus(data);

        if (data.jobs && Object.keys(data.jobs).length > 0) {
          const shouldRefreshJobs = queueRef.current.some((item) => {
            if (!item.remoteJobId) return false;
            const live = data.jobs[item.remoteJobId];
            if (!live) return false;
            if (live.status === 'completed' && item.lifecyclePhase !== 'completed') return true;
            if (live.status === 'failed' && item.lifecyclePhase !== 'process_failed') return true;
            return false;
          });

          setQueue((prev) => {
            let changed = false;
            const next = prev.map((item) => {
              if (!item.remoteJobId) return item;
              const live = data.jobs[item.remoteJobId];
              if (!live) return item;
              if (
                (item.status === 'offloaded' || item.status === 'completed') &&
                item.lifecyclePhase === 'completed' &&
                live.status === 'completed'
              ) {
                return item;
              }
              const reconciled = reconcileQueueItemWithTelemetry(item, live);
              if (reconciled !== item) {
                changed = true;
              }
              return reconciled;
            });
            return changed ? next : prev;
          });

          if (shouldRefreshJobs) {
            void fetchJobs();
          }
        }
      } catch {
        // Ignore transient offline / polling errors
      }
    },
    [authBearerToken, authUser.isAuthenticated, authUser.sub, fetchJobs]
  );

  useEffect(() => {
    fetchCapabilities();
    fetchJobs();
    fetchQueueStatus();
  }, [fetchCapabilities, fetchJobs, fetchQueueStatus]);

  // Live queue status polling when cloud jobs (including offloaded in-flight jobs) are active or while inspecting Riwayat & Antrean Job
  const activeRemoteJobIdsKey = queue
    .filter((q) => isTrackableRemoteQueueItem(q) && q.remoteJobId)
    .map((q) => q.remoteJobId as string)
    .concat(
      jobs
        .filter((j) => j.status === 'queued' || j.status === 'processing')
        .map((j) => j.id)
    )
    .slice(0, 25)
    .join(',');

  const hasActiveCloudQueue = queue.some(
    (q) =>
      isTrackableRemoteQueueItem(q) &&
      (q.tier !== 'browser_edge' || Boolean(q.remoteJobId))
  );

  useEffect(() => {
    if (pwa.effectiveIsOffline) return;
    const shouldPoll = hasActiveCloudQueue || activeView === 'jobs';
    if (!shouldPoll) return;

    const jobIds = activeRemoteJobIdsKey ? activeRemoteJobIdsKey.split(',').filter(Boolean) : [];
    const intervalMs = hasActiveCloudQueue ? 1500 : 3000;

    fetchQueueStatus(jobIds);
    const timer = window.setInterval(() => {
      fetchQueueStatus(jobIds);
      if (activeView === 'jobs' && jobIds.length > 0) {
        fetchJobs();
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    pwa.effectiveIsOffline,
    hasActiveCloudQueue,
    activeView,
    activeRemoteJobIdsKey,
    fetchQueueStatus,
    fetchJobs,
  ]);

  // Cross-tab instant wipe listener: logging out or switching accounts in one tab wipes all open tabs immediately
  useEffect(() => {
    return subscribeAuthSyncEvents((evt) => {
      if (evt.type === 'logout' || (evt.type === 'account_switch' && evt.nextSub !== authUser.sub)) {
        wipeAllSessionClientState();
        setAuthBearerToken(null);
        setAuthModalOpen(false);
        setAuthUser({
          isAuthenticated: false,
          isAdmin: false,
          role: 'guest',
          sub: null,
          legacyAuth0Sub: null,
          email: null,
          name: null,
          provider: 'guest',
          authMethod: 'guest',
        });
        setSessionNotice(
          lang === 'id'
            ? 'Sesi dibersihkan otomatis karena akun keluar atau berganti di tab lain.'
            : 'Session cleared automatically after signing out or switching accounts in another tab.'
        );
      }
    });
  }, [authUser.sub, lang, wipeAllSessionClientState]);

  // Initialize native Akun VZ OIDC PKCE (S256) client for accounts.vz.gay on client mount
  useEffect(() => {
    let active = true;
    initVzAccountsClient().then(async (res) => {
      if (!active) return;
      if (res.error) {
        setAuthError(res.error);
        if (shouldAutoOpenAuthModal(res)) {
          setAuthModalOpen(true);
        }
        return;
      }
      if (res.isAuthenticated && res.user) {
        const prevSub = readLastActiveAccountSub();
        const nextSub = res.user.sub || null;
        if (prevSub && nextSub && prevSub !== nextSub) {
          wipeAllSessionClientState();
          broadcastAuthSyncEvent('account_switch', nextSub);
        }
        writeLastActiveAccountSub(nextSub);

        setAuthError(null);
        setAuthModalOpen(false);
        setAuthBearerToken(res.accessToken);
        // Verify authoritative server-side admin allowlist, legacy Auth0 recovery & pending guest history
        let serverRole: AuthSessionUser['role'] = 'member';
        let serverIsAdmin = false;
        let serverAuthMethod: AuthSessionUser['authMethod'] = 'jwt-jwks';
        let serverLegacySub = res.user.legacyAuth0Sub || null;
        let serverVzMail = res.user.vzMail || null;
        let serverUsername = res.user.username || null;
        let serverHasLegacyLink = false;
        let serverRecoveredCount = 0;
        let serverPendingClaim: PendingGuestClaimSummary | null = null;
        if (res.accessToken) {
          try {
            const verifyRes = await fetch('/api/auth/session', {
              credentials: 'same-origin',
              headers: {
                Authorization: `Bearer ${res.accessToken}`,
                'X-Requested-With': 'XMLHttpRequest',
              },
            });
            if (verifyRes.ok) {
              const verified = (await verifyRes.json()) as AuthSessionUser & {
                pendingGuestClaim?: PendingGuestClaimSummary;
              };
              if (verified.isAuthenticated) {
                serverIsAdmin = Boolean(verified.isAdmin);
                serverRole = verified.role || (serverIsAdmin ? 'admin' : 'member');
                serverAuthMethod = verified.authMethod || 'jwt-jwks';
                serverLegacySub = verified.legacyAuth0Sub || serverLegacySub;
                serverVzMail = verified.vzMail || serverVzMail;
                serverUsername = verified.username || serverUsername;
                serverHasLegacyLink = Boolean(verified.hasLegacyAuth0Link);
                serverRecoveredCount = Number(verified.recoveredLegacyCount || 0);
                if (verified.pendingGuestClaim && verified.pendingGuestClaim.count > 0) {
                  serverPendingClaim = verified.pendingGuestClaim;
                }
              }
            }
          } catch {
            // Default safely to regular non-admin member on network error
          }
        }
        if (!active) return;
        setRecoveredLegacyCount(serverRecoveredCount);
        setPendingGuestClaim(serverPendingClaim);
        setAuthUser({
          isAuthenticated: true,
          isAdmin: serverIsAdmin,
          role: serverRole,
          sub: nextSub,
          legacyAuth0Sub: serverLegacySub,
          hasLegacyAuth0Link: serverHasLegacyLink,
          recoveredLegacyCount: serverRecoveredCount,
          pendingGuestClaimCount: serverPendingClaim?.count || 0,
          email: res.user.email || serverVzMail || 'user@vz.gay',
          vzMail: serverVzMail,
          username: serverUsername,
          name: res.user.name || res.user.username || res.user.email || 'Pengguna Akun VZ',
          provider: 'vzaccounts',
          authMethod: serverAuthMethod,
        });
        return;
      }

      // No in-memory OIDC callback token: restore persistent HttpOnly sealed session cookie if present
      try {
        const cookieSessionRes = await fetch('/api/auth/session', {
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (!active || !cookieSessionRes.ok) return;
        const verified = (await cookieSessionRes.json()) as AuthSessionUser & {
          pendingGuestClaim?: PendingGuestClaimSummary;
        };
        if (!active) return;
        if (verified.isAuthenticated) {
          const prevSub = readLastActiveAccountSub();
          const nextSub = verified.sub || null;
          if (prevSub && nextSub && prevSub !== nextSub) {
            wipeAllSessionClientState();
            broadcastAuthSyncEvent('account_switch', nextSub);
          }
          writeLastActiveAccountSub(nextSub);
          const pendingClaim =
            verified.pendingGuestClaim && verified.pendingGuestClaim.count > 0
              ? verified.pendingGuestClaim
              : null;
          const recoveredCount = Number(verified.recoveredLegacyCount || 0);
          setAuthError(null);
          setAuthModalOpen(false);
          setRecoveredLegacyCount(recoveredCount);
          setPendingGuestClaim(pendingClaim);
          setAuthUser({
            isAuthenticated: true,
            isAdmin: Boolean(verified.isAdmin),
            role: verified.role || (verified.isAdmin ? 'admin' : 'member'),
            sub: nextSub,
            legacyAuth0Sub: verified.legacyAuth0Sub || null,
            hasLegacyAuth0Link: Boolean(verified.hasLegacyAuth0Link),
            recoveredLegacyCount: recoveredCount,
            pendingGuestClaimCount: pendingClaim?.count || 0,
            email: verified.email || verified.vzMail || 'user@vz.gay',
            vzMail: verified.vzMail || null,
            username: verified.username || null,
            name: verified.name || verified.username || verified.email || 'Pengguna Akun VZ',
            provider: verified.provider || 'vzaccounts',
            authMethod: verified.authMethod || 'jwt-jwks',
          });
        } else {
          writeLastActiveAccountSub(null);
        }
      } catch {
        // Stay cleanly in guest mode when offline or session endpoint unavailable
      }
    });
    return () => {
      active = false;
    };
  }, [wipeAllSessionClientState]);

  const handleActivatePreviewSession = useCallback(
    async (asAdmin = false) => {
      const token = asAdmin ? 'vz-local-admin-preview' : 'vz-local-dev-preview';
      const res = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (res.ok) {
        const data = (await res.json()) as AuthSessionUser & {
          pendingGuestClaim?: PendingGuestClaimSummary;
        };
        if (data.isAuthenticated) {
          const prevSub = readLastActiveAccountSub();
          const nextSub = data.sub || null;
          if (prevSub && nextSub && prevSub !== nextSub) {
            wipeAllSessionClientState();
            broadcastAuthSyncEvent('account_switch', nextSub);
          }
          writeLastActiveAccountSub(nextSub);
          setAuthError(null);
          setAuthModalOpen(false);
          setSessionNotice(null);
          setRecoveredLegacyCount(Number(data.recoveredLegacyCount || 0));
          setPendingGuestClaim(
            data.pendingGuestClaim && data.pendingGuestClaim.count > 0 ? data.pendingGuestClaim : null
          );
          setAuthBearerToken(token);
          setAuthUser(data);
        }
      }
    },
    [wipeAllSessionClientState]
  );

  const handleResolveGuestClaim = useCallback(
    async (action: 'claim' | 'discard') => {
      if (!authUser.isAuthenticated && !authBearerToken) return;
      setGuestClaimBusy(action);
      setGuestClaimError(null);
      try {
        const res = await fetch('/api/v1/convert/guest-claim', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
          body: JSON.stringify({ action }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          affectedCount?: number;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(
            data.error ||
              (lang === 'id'
                ? 'Gagal memproses riwayat sesi tamu.'
                : 'Failed to process guest session history.')
          );
        }
        const movedCount = Number(data.affectedCount || 0);
        setPendingGuestClaim(null);
        setSessionNotice(
          action === 'claim'
            ? lang === 'id'
              ? `${movedCount} riwayat sesi tamu berhasil dipindahkan ke akun ini.`
              : `${movedCount} guest history records were moved to this account.`
            : lang === 'id'
              ? `${movedCount} riwayat sesi tamu telah dihapus permanen.`
              : `${movedCount} guest history records were permanently discarded.`
        );
        await fetchJobs();
      } catch (err) {
        setGuestClaimError(
          err instanceof Error
            ? err.message
            : lang === 'id'
              ? 'Terjadi kesalahan saat memproses riwayat tamu.'
              : 'An error occurred while processing guest history.'
        );
      } finally {
        setGuestClaimBusy(null);
      }
    },
    [authUser.isAuthenticated, authBearerToken, fetchJobs, lang]
  );

  const handleLoginWithVzAccounts = useCallback(async () => {
    setAuthError(null);
    await loginWithVzAccountsRedirect({ screenHint: 'login' });
  }, []);

  const handleSignupWithVzAccounts = useCallback(async () => {
    setAuthError(null);
    await loginWithVzAccountsRedirect({ screenHint: 'signup' });
  }, []);

  const handleSignOut = useCallback(async () => {
    const wasRealVzAccounts =
      authUser.authMethod === 'jwt-jwks' || authUser.authMethod === 'vzaccounts-binding';
    const currentToken = authBearerToken;

    // 1. Synchronously wipe all history, active queue, previews, share modals, and volatile caches
    suppressAutoFetchRef.current = true;
    wipeAllSessionClientState();
    writeLastActiveAccountSub(null);
    broadcastAuthSyncEvent('logout', null);
    setAuthModalOpen(false);
    setAuthError(null);
    setSessionNotice(
      lang === 'id'
        ? 'Anda telah keluar. Seluruh riwayat, antrean aktif, dan pratinjau di layar langsung dibersihkan.'
        : 'Signed out. All on-screen history, active queues, and previews were cleared immediately.'
    );
    setAuthBearerToken(null);
    setAuthUser({
      isAuthenticated: false,
      isAdmin: false,
      role: 'guest',
      sub: null,
      legacyAuth0Sub: null,
      email: null,
      name: null,
      provider: 'guest',
      authMethod: 'guest',
    });

    // 2. Revoke token upstream & expire HttpOnly vz_guest_sid cookie BEFORE allowing subsequent fetches
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
        },
      });
    } catch {
      // Non-blocking network fallback
    } finally {
      suppressAutoFetchRef.current = false;
    }

    if (wasRealVzAccounts) {
      logoutFromVzAccounts().catch(() => {
        // Ignore if offline or preview origin
      });
    }
  }, [authUser.authMethod, authBearerToken, lang, wipeAllSessionClientState]);

  const recordClientConversionJob = useCallback(
    async (meta: {
      inputFileName: string;
      sourceFormat: string;
      targetFormat: string;
      inputBytes: number;
      outputBytes: number;
      durationMs: number;
    }) => {
      try {
        await fetch('/api/v1/convert/record', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
          body: JSON.stringify({
            sourceApp: 'portal',
            ...meta,
          }),
        });
        await fetchJobs();
      } catch {
        // Non-blocking telemetry
      }
    },
    [authBearerToken, fetchJobs]
  );

  const handleAddFiles = useCallback(
    (incoming: FileList | File[]) => {
      const list = Array.from(incoming);
      const policy = resolveQuotaPolicy();
      const maxBatch = getMaxBatchFiles(authUser.isAuthenticated, policy);
      const remainingSlots = Math.max(0, maxBatch - queue.length);
      const notices: string[] = [];
      const acceptedFiles: File[] = [];

      for (const file of list) {
        if (acceptedFiles.length >= remainingSlots) {
          const batchMsg =
            lang === 'id'
              ? `Batas jumlah berkas batch tercapai (maks. ${maxBatch} berkas untuk ${authUser.isAuthenticated ? 'Akun VZ' : 'Mode Publik'}).${!authUser.isAuthenticated ? ` Masuk Akun VZ untuk menaikkan kuota batch ke ${policy.maxBatchFilesSso} berkas.` : ''}`
              : `Batch file limit reached (max ${maxBatch} files for ${authUser.isAuthenticated ? 'VZ Account' : 'Public Mode'}).${!authUser.isAuthenticated ? ` Sign in with VZ Account to raise batch limit to ${policy.maxBatchFilesSso} files.` : ''}`;
          if (!notices.includes(batchMsg)) {
            notices.push(batchMsg);
          }
          continue;
        }

        const formatCheck = validateInputFormatExtension(file.name);
        if (!formatCheck.allowed) {
          const msg = lang === 'id' ? formatCheck.reasonId : formatCheck.reasonEn;
          if (msg) notices.push(msg);
          continue;
        }

        const check = validateFileAgainstQuota(file.name, file.size, authUser.isAuthenticated, policy);
        if (!check.allowed) {
          const msg = lang === 'id' ? check.reasonId : check.reasonEn;
          if (msg) notices.push(msg);
          continue;
        }
        acceptedFiles.push(file);
      }

      if (notices.length > 0) {
        setQuotaNotices(notices);
      } else {
        setQuotaNotices([]);
      }

      if (acceptedFiles.length === 0) return;

      const nextItems: ConversionQueueItem[] = acceptedFiles.map((file) => {
        const hasExplicitExt = file.name.trim().includes('.');
        const sourceExt = hasExplicitExt
          ? detectFormatFromFileName(file.name)
          : preferredSourceExt !== 'auto'
            ? preferredSourceExt
            : detectFormatFromFileName(file.name);
        const supported = getSupportedTargets(sourceExt);
        const preferred =
          preferredTargetExt && supported.includes(preferredTargetExt)
            ? preferredTargetExt
            : seoPairBanner &&
                seoPairBanner.sourceExt === sourceExt &&
                supported.includes(seoPairBanner.targetExt)
              ? seoPairBanner.targetExt
              : supported[0] || 'pdf';
        return {
          id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file,
          sourceExt,
          targetExt: preferred,
          status: 'ready',
          lifecyclePhase: 'ready',
          progress: 0,
          uploadedBytes: 0,
          totalUploadBytes: file.size,
          tier: resolveExecutionTier(sourceExt, preferred, file.size),
          options: {
            quality: 88,
            delimiter: ',',
            prettyJson: true,
            pageSize: 'A4',
            sheetName: 'VZ Convert',
          },
        };
      });
      setQueue((prev) => [...nextItems, ...prev]);
    },
    [authUser.isAuthenticated, queue.length, lang, preferredSourceExt, preferredTargetExt, seoPairBanner]
  );

  const handleQueueRemoteUrls = useCallback(
    (drafts: QueuedRemoteUrlDraft[]) => {
      if (!drafts || drafts.length === 0) return;
      const quotaPolicy = resolveQuotaPolicy();
      const maxBatch = getMaxBatchFiles(authUser.isAuthenticated, quotaPolicy);
      const remainingSlots = Math.max(0, maxBatch - queue.length);
      const notices: string[] = [];

      if (remainingSlots <= 0) {
        setQuotaNotices([
          lang === 'id'
            ? `Antrean sudah mencapai batas maksimal (${maxBatch} berkas/tautan).`
            : `Queue has reached its maximum limit (${maxBatch} files/links).`,
        ]);
        return;
      }

      const acceptedDrafts = drafts.slice(0, remainingSlots);
      if (drafts.length > remainingSlots) {
        notices.push(
          lang === 'id'
            ? `Sebagian tautan dipotong karena batas antrean maksimal ${maxBatch} item.`
            : `Some links were truncated due to the maximum queue limit of ${maxBatch} items.`
        );
      }

      const nextItems: ConversionQueueItem[] = acceptedDrafts.map((draft) => {
        const effectiveSize = draft.sizeBytes ?? 0;
        const supported = getSupportedTargets(draft.sourceExt);
        const safeTarget =
          draft.targetExt && supported.includes(draft.targetExt)
            ? draft.targetExt
            : supported[0] || 'pdf';
        return {
          id: `q_url_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file: new File([], draft.fileName),
          sourceExt: draft.sourceExt,
          targetExt: safeTarget,
          status: 'ready',
          lifecyclePhase: 'ready',
          progress: 0,
          uploadedBytes: 0,
          totalUploadBytes: effectiveSize,
          remoteSourceUrl: draft.url,
          remoteProvider: draft.provider,
          remoteProviderLabel: draft.providerLabel,
          remoteProbedSizeBytes: draft.sizeBytes,
          tier: resolveExecutionTier(draft.sourceExt, safeTarget, effectiveSize),
          options: {
            quality: 88,
            delimiter: ',',
            prettyJson: true,
            pageSize: 'A4',
            sheetName: 'VZ Convert',
          },
        };
      });

      setQuotaNotices(notices);
      setQueue((prev) => [...nextItems, ...prev]);
    },
    [authUser.isAuthenticated, queue.length, lang]
  );

  const handleAddUrlsFromServer = useCallback(
    async (drafts: QueuedRemoteUrlDraft[]) => {
      if (!drafts || drafts.length === 0) return;
      const res = await fetch('/api/v1/convert/from-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
        },
        body: JSON.stringify({
          items: drafts.map((d) => ({
            url: d.url,
            targetFormat: d.targetExt,
            preferredSourceExt: d.sourceExt,
          })),
          existingQueueCount: queue.length,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        results?: Array<{
          url: string;
          ok: boolean;
          provider?: string;
          providerLabel?: string;
          fileName?: string;
          sourceFormat?: string;
          targetFormat?: string;
          sourceExt?: string;
          targetExt?: string;
          inputBytes?: number;
          job?: ServerConversionJob;
          error?: string;
        }>;
      };

      if (!res.ok && (!data.results || data.results.length === 0)) {
        throw new Error(
          data.error ||
            (lang === 'id'
              ? 'Gagal memproses konversi dari tautan URL di sisi server.'
              : 'Failed to process server-side URL conversion.')
        );
      }

      const notices: string[] = [];
      const createdQueueItems: ConversionQueueItem[] = [];

      for (const item of data.results || []) {
        if (!item.ok || !item.job) {
          if (item.error) {
            notices.push(`${item.url} — ${item.error}`);
          }
          continue;
        }
        const job = item.job;
        const sourceExt = item.sourceFormat || item.sourceExt || job.sourceFormat || 'pdf';
        const targetExt = item.targetFormat || item.targetExt || job.targetFormat || preferredTargetExt || 'pdf';
        const inputBytes = item.inputBytes ?? job.inputBytes ?? 0;
        const fileName = item.fileName || job.inputFileName || `remote.${sourceExt}`;
        const isCompleted = job.status === 'completed';
        const isFailed = job.status === 'failed';

        createdQueueItems.push({
          id: `q_url_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file: new File([], fileName),
          sourceExt,
          targetExt,
          status: isCompleted ? 'offloaded' : isFailed ? 'error' : 'converting',
          lifecyclePhase: isCompleted ? 'completed' : isFailed ? 'process_failed' : 'queued',
          progress: isCompleted ? 100 : isFailed ? 0 : 60,
          uploadedBytes: inputBytes,
          totalUploadBytes: inputBytes,
          remoteJobId: job.id,
          remoteSourceUrl: item.url,
          remoteProvider: item.provider,
          remoteProviderLabel: item.providerLabel,
          remoteProbedSizeBytes: inputBytes,
          error: item.error,
          tier: resolveExecutionTier(sourceExt, targetExt, inputBytes),
          options: {
            quality: 88,
            delimiter: ',',
            prettyJson: true,
            pageSize: 'A4',
            sheetName: 'VZ Convert',
          },
        });
      }

      if (notices.length > 0) {
        setQuotaNotices(notices);
      } else {
        setQuotaNotices([]);
      }

      if (createdQueueItems.length > 0) {
        setQueue((prev) => [...createdQueueItems, ...prev]);
        await Promise.all([fetchJobs(), fetchQueueStatus()]);
      } else if (notices.length > 0) {
        throw new Error(notices[0]);
      }
    },
    [authBearerToken, preferredTargetExt, queue.length, lang, fetchJobs, fetchQueueStatus]
  );

  const handleApplyTargetToAll = useCallback((targetExt: string) => {
    setPreferredTargetExt(targetExt);
    setQueue((prev) =>
      prev.map((item) => {
        if (item.status === 'converting') return item;
        if (item.status === 'completed' && item.targetExt === targetExt) return item;
        const supported = getSupportedTargets(item.sourceExt);
        if (!supported.includes(targetExt)) return item;
        const sizeBytes = item.remoteProbedSizeBytes ?? item.file.size;
        return {
          ...item,
          targetExt,
          status: 'ready',
          lifecyclePhase: 'ready',
          uploadedBytes: 0,
          result: undefined,
          error: undefined,
          tier: resolveExecutionTier(
            item.sourceExt,
            targetExt,
            sizeBytes,
            Boolean(item.options.ocrEnabled)
          ),
        };
      })
    );
  }, []);

  const handleLoadSample = useCallback(
    async (kind: SampleFileKind) => {
      const file = await createSampleFile(kind);
      handleAddFiles([file]);
    },
    [handleAddFiles]
  );

  const handleUpdateTarget = useCallback((id: string, targetExt: string) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const sizeBytes = item.remoteProbedSizeBytes ?? item.file.size;
        return {
          ...item,
          targetExt,
          status: 'ready',
          lifecyclePhase: 'ready',
          uploadedBytes: 0,
          result: undefined,
          error: undefined,
          tier: resolveExecutionTier(
            item.sourceExt,
            targetExt,
            sizeBytes,
            Boolean(item.options.ocrEnabled)
          ),
        };
      })
    );
  }, []);

  const handleUpdateOptions = useCallback((id: string, patch: Partial<ConversionOptions>) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextOpts = { ...item.options, ...patch };
        const sizeBytes = item.remoteProbedSizeBytes ?? item.file.size;
        const wasAlreadyConverted =
          item.status === 'completed' || item.status === 'offloaded';
        return {
          ...item,
          options: nextOpts,
          optionsDirty: wasAlreadyConverted ? true : item.optionsDirty,
          tier: resolveExecutionTier(
            item.sourceExt,
            item.targetExt,
            sizeBytes,
            Boolean(nextOpts.ocrEnabled)
          ),
        };
      })
    );
  }, []);

  const cancelActiveJobOnServer = useCallback(
    async (remoteJobId?: string) => {
      if (!remoteJobId) return;
      try {
        await fetch(`/api/v1/convert/jobs/${encodeURIComponent(remoteJobId)}/cancel`, {
          method: 'POST',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
        });
      } catch {
        // Best-effort cancellation
      }
    },
    [authBearerToken]
  );

  const handleCancelItem = useCallback(
    (id: string) => {
      const activeCtrl = activeUploadControllersRef.current.get(id);
      if (activeCtrl) {
        activeCtrl.abort();
        activeUploadControllersRef.current.delete(id);
      }
      const targetItem = queue.find((item) => item.id === id);
      if (targetItem?.remoteJobId) {
        void cancelActiveJobOnServer(targetItem.remoteJobId);
      }
      setQueue((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'ready',
                lifecyclePhase: 'cancelled',
                progress: 0,
                uploadedBytes: 0,
                error: undefined,
              }
            : item
        )
      );
    },
    [queue, cancelActiveJobOnServer]
  );

  const handleRemoveItem = useCallback(
    (id: string) => {
      const activeCtrl = activeUploadControllersRef.current.get(id);
      if (activeCtrl) {
        activeCtrl.abort();
        activeUploadControllersRef.current.delete(id);
      }
      const targetItem = queue.find((item) => item.id === id);
      if (targetItem?.remoteJobId && targetItem.status === 'converting') {
        void cancelActiveJobOnServer(targetItem.remoteJobId);
      }
      setQueue((prev) => prev.filter((item) => item.id !== id));
    },
    [queue, cancelActiveJobOnServer]
  );

  const handleClearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((item) => item.status !== 'completed' && item.status !== 'offloaded'));
  }, []);

  const handleConvertOne = useCallback(
    async (id: string) => {
      if (inFlightConvertIdsRef.current.has(id)) return;
      const targetItem = queueRef.current.find((item) => item.id === id);
      if (!targetItem) return;
      inFlightConvertIdsRef.current.add(id);
      try {

      // OFFLINE MODE GATE: Strictly requires compatible browser + Installed PWA
      if (pwa.effectiveIsOffline) {
        if (!pwa.capabilities.canSupportOfflinePwa) {
          const msg =
            lang === 'id'
              ? `Browser tidak kompatibel (${pwa.capabilities.browserSpec.name}): ${pwa.capabilities.incompatibilityReason?.id || 'Mode Offline dinonaktifkan.'}`
              : `Incompatible browser (${pwa.capabilities.browserSpec.name}): ${pwa.capabilities.incompatibilityReason?.en || 'Offline Mode is disabled.'}`;
          setPwaOfflineGateNotice(msg);
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'error', lifecyclePhase: 'process_failed', progress: 0, error: msg }
                : item
            )
          );
          return;
        }

        if (!pwa.isPwaInstalled) {
          const gateMsg =
            lang === 'id'
              ? 'Syarat Mode Offline: Konversi tanpa internet hanya aktif setelah Aplikasi VZ Convert (PWA) terinstal di perangkat Anda. Klik "Instal PWA & Buka Mode Offline" untuk memasang aplikasi atau mengaktifkan verifikasi PWA.'
              : 'Offline Mode Requirement: Offline conversions are exclusively unlocked after installing the VZ Convert (PWA) app on your device. Click "Install PWA & Unlock Offline Mode" to install or verify your PWA.';
          setPwaOfflineGateNotice(gateMsg);
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'error', lifecyclePhase: 'process_failed', progress: 0, error: gateMsg }
                : item
            )
          );
          return;
        }

        const pairCheck = isConversionPairSupportedOffline(
          targetItem.sourceExt,
          targetItem.targetExt,
          pwa.capabilities,
          Boolean(targetItem.options.ocrEnabled)
        );
        if (!pairCheck.supported) {
          const unsupportedMsg =
            pairCheck.reason?.[lang] ||
            (lang === 'id'
              ? 'Pasangan format ini memerlukan koneksi internet (online).'
              : 'This format pair requires an internet connection (online).');
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: 'error',
                    lifecyclePhase: 'process_failed',
                    progress: 0,
                    error: unsupportedMsg,
                  }
                : item
            )
          );
          return;
        }

        const maxOfflineBytes = pwa.capabilities.hardware.recommendedOfflineMaxMb * 1024 * 1024;
        if (targetItem.file.size > maxOfflineBytes) {
          const limitMsg =
            lang === 'id'
              ? `Ukuran berkas melebihi batas aman memori perangkat saat offline (${pwa.capabilities.hardware.recommendedOfflineMaxMb} MB pada perangkat ini).`
              : `File size exceeds safe device memory limit while offline (${pwa.capabilities.hardware.recommendedOfflineMaxMb} MB on this device).`;
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'error', lifecyclePhase: 'process_failed', progress: 0, error: limitMsg }
                : item
            )
          );
          return;
        }

        setPwaOfflineGateNotice(null);
      }

      const prevCtrl = activeUploadControllersRef.current.get(id);
      if (prevCtrl) {
        prevCtrl.abort();
      }
      const abortController = new AbortController();
      activeUploadControllersRef.current.set(id, abortController);

      const effectiveFileBytes = targetItem.remoteProbedSizeBytes ?? targetItem.file.size;
      const tier = resolveExecutionTier(
        targetItem.sourceExt,
        targetItem.targetExt,
        effectiveFileBytes,
        Boolean(targetItem.options.ocrEnabled)
      );

      const isAbortError = (err: unknown) =>
        abortController.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || /dibatalkan|abort/i.test(err.message)));

      // Remote URL-backed queue item: pull directly on server (0 B client download) using item's own targetExt & options
      if (targetItem.remoteSourceUrl) {
        if (pwa.effectiveIsOffline) {
          const msg =
            lang === 'id'
              ? 'Item berbasis tautan URL memerlukan koneksi internet agar server dapat menarik berkas secara langsung.'
              : 'URL-backed queue items require an internet connection so the server can pull the file directly.';
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'error', lifecyclePhase: 'process_failed', progress: 0, error: msg }
                : item
            )
          );
          return;
        }

        const startedRemoteAt = performance.now();
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: 'converting',
                  lifecyclePhase: 'processing',
                  progress: 25,
                  error: undefined,
                  optionsDirty: false,
                  shareLink: undefined,
                }
              : item
          )
        );

        try {
          const res = await fetch('/api/v1/convert/from-url', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
            body: JSON.stringify({
              items: [
                {
                  url: targetItem.remoteSourceUrl,
                  targetFormat: targetItem.targetExt,
                  preferredSourceExt: targetItem.sourceExt,
                  options: targetItem.options,
                },
              ],
              ocrEnabled: Boolean(targetItem.options.ocrEnabled),
              ocrLanguage: targetItem.options.ocrLanguage || 'ind+eng',
            }),
            signal: abortController.signal,
          });

          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
            results?: Array<{
              ok: boolean;
              fileName?: string;
              sourceFormat?: string;
              targetFormat?: string;
              inputBytes?: number;
              job?: ServerConversionJob;
              queueTelemetry?: JobQueueTelemetry;
              error?: string;
            }>;
          };

          const firstRes = data.results?.[0];
          if (!firstRes || !firstRes.ok || !firstRes.job) {
            throw new Error(
              firstRes?.error ||
                data.error ||
                (lang === 'id'
                  ? 'Gagal menarik dan mengonversi berkas dari tautan di server.'
                  : 'Failed to pull and convert file from link on server.')
            );
          }

          const createdJob = firstRes.job;
          const actualInputBytes = firstRes.inputBytes ?? createdJob.inputBytes ?? effectiveFileBytes;
          const actualSourceExt = firstRes.sourceFormat || createdJob.sourceFormat || targetItem.sourceExt;
          const actualTargetExt = firstRes.targetFormat || createdJob.targetFormat || targetItem.targetExt;
          const actualFileName = firstRes.fileName || createdJob.inputFileName || targetItem.file.name;

          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    file: new File([], actualFileName),
                    sourceExt: actualSourceExt,
                    targetExt: actualTargetExt,
                    status:
                      createdJob.status === 'queued' || createdJob.status === 'processing'
                        ? 'converting'
                        : 'offloaded',
                    lifecyclePhase:
                      createdJob.status === 'processing'
                        ? 'processing'
                        : createdJob.status === 'queued'
                          ? 'queued'
                          : 'completed',
                    uploadedBytes: actualInputBytes,
                    totalUploadBytes: actualInputBytes,
                    remoteProbedSizeBytes: actualInputBytes,
                    progress: createdJob.status === 'completed' ? 100 : 65,
                    remoteJobId: createdJob.id,
                    queueTelemetry: firstRes.queueTelemetry ?? item.queueTelemetry,
                  }
                : item
            )
          );
          await Promise.all([fetchJobs(), fetchQueueStatus([createdJob.id])]);

          const authHeaders: Record<string, string> = authBearerToken
            ? { Authorization: `Bearer ${authBearerToken}` }
            : {};

          let finishedJob: ServerConversionJob | null =
            createdJob.status === 'completed' || createdJob.status === 'failed' ? createdJob : null;
          let lastKnownStatus: ServerConversionJob['status'] = createdJob.status;

          if (!finishedJob) {
            const maxPollMs = resolveCloudJobPollBudgetMs(actualInputBytes, tier);
            const pollStartedAt = Date.now();
            while (Date.now() - pollStartedAt < maxPollMs) {
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              await new Promise((resolve) => setTimeout(resolve, 2500));
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              const pollRes = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}`, {
                credentials: 'same-origin',
                headers: authHeaders,
                signal: abortController.signal,
              });
              const pollParsed = await parseApiJsonResponse<{ job?: ServerConversionJob; error?: string }>(
                pollRes,
                lang
              );
              if (!pollParsed.ok || !pollParsed.data?.job) continue;
              const latest = pollParsed.data.job;
              lastKnownStatus = latest.status;
              if (latest.status === 'processing' || latest.status === 'queued') {
                setQueue((prev) =>
                  prev.map((item) =>
                    item.id === id ? reconcileQueueItemWithServerJob(item, latest) : item
                  )
                );
              }
              if (latest.status === 'completed' || latest.status === 'failed' || latest.status === 'offloaded') {
                finishedJob = latest;
                break;
              }
            }
          }

          if (finishedJob?.status === 'failed') {
            throw new Error(
              finishedJob.notes ||
                (lang === 'id'
                  ? 'Konversi tautan di server gagal diproses.'
                  : 'Server-side link conversion failed.')
            );
          }

          if (
            finishedJob?.status === 'completed' &&
            (finishedJob.outputBytes ?? 0) <= MAX_INLINE_BLOB_DOWNLOAD_BYTES
          ) {
            try {
              const dlRes = await fetch(
                `/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}/download`,
                { credentials: 'same-origin', headers: authHeaders, signal: abortController.signal }
              );
              if (dlRes.ok) {
                const outBlob = await dlRes.blob();
                const baseStem = actualFileName.replace(/\.[^/.]+$/, '') || 'converted';
                const outputFileName = `${baseStem}.${actualTargetExt}`;
                setQueue((prev) =>
                  prev.map((item) =>
                    item.id === id
                      ? {
                          ...item,
                          status: 'completed',
                          lifecyclePhase: 'completed',
                          progress: 100,
                          remoteJobId: createdJob.id,
                          serverExpiresAt: finishedJob!.expiresAt ?? item.serverExpiresAt ?? null,
                          serverRetentionSeconds:
                            finishedJob!.retentionSeconds ?? item.serverRetentionSeconds ?? null,
                          remoteOutputBytes: outBlob.size,
                          remoteDurationMs:
                            finishedJob!.durationMs ??
                            Math.max(1, Math.round(performance.now() - startedRemoteAt)),
                          result: {
                            blob: outBlob,
                            outputFileName,
                            outputMime: outBlob.type || 'application/octet-stream',
                            outputBytes: outBlob.size,
                            durationMs:
                              finishedJob!.durationMs ??
                              Math.max(1, Math.round(performance.now() - startedRemoteAt)),
                            tier: finishedJob!.executionTier || tier,
                          },
                        }
                      : item
                  )
                );
                await fetchJobs();
                return;
              }
            } catch {
              // Fall back to offloaded completed state
            }
          }

          if (finishedJob) {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id ? reconcileQueueItemWithServerJob(item, finishedJob!) : item
              )
            );
          } else {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: 'offloaded',
                      lifecyclePhase: lastKnownStatus === 'processing' ? 'processing' : 'queued',
                      progress: 100,
                      remoteJobId: createdJob.id,
                    }
                  : item
              )
            );
          }
          await fetchJobs();
        } catch (err) {
          if (isAbortError(err)) {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: 'ready',
                      lifecyclePhase: 'cancelled',
                      progress: 0,
                      error: undefined,
                    }
                  : item
              )
            );
            return;
          }
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: 'error',
                    lifecyclePhase: 'process_failed',
                    progress: 0,
                    error:
                      err instanceof Error
                        ? err.message
                        : lang === 'id'
                          ? 'Gagal memproses tautan di server.'
                          : 'Failed to process link on server.',
                  }
                : item
            )
          );
        } finally {
          if (activeUploadControllersRef.current.get(id) === abortController) {
            activeUploadControllersRef.current.delete(id);
          }
        }
        return;
      }

      const runCloudContainerUpload = async () => {
        const startedCloudAt = performance.now();
        let uploadCompleted = false;

        setQueue((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: 'converting',
                  lifecyclePhase: 'queued',
                  uploadedBytes: 0,
                  totalUploadBytes: targetItem.file.size,
                  progress: 0,
                  error: undefined,
                  optionsDirty: false,
                  shareLink: undefined,
                }
              : item
          )
        );

        try {
          const releaseUploadSlot = await cloudUploadLimiterRef.current.acquire(abortController.signal);
          let uploadOutcome: Awaited<ReturnType<typeof uploadCloudJobWithProgressAndMultipart>>;
          try {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: 'converting',
                      lifecyclePhase: 'uploading',
                      uploadedBytes: 0,
                      totalUploadBytes: targetItem.file.size,
                      progress: 1,
                    }
                  : item
              )
            );
            uploadOutcome = await uploadCloudJobWithProgressAndMultipart({
              file: targetItem.file,
              sourceExt: targetItem.sourceExt,
              targetExt: targetItem.targetExt,
              ocrEnabled: Boolean(targetItem.options.ocrEnabled),
              ocrLanguage: targetItem.options.ocrLanguage || 'ind+eng',
              options: targetItem.options,
              authBearerToken,
              reuseSourceJobId: targetItem.remoteJobId ?? null,
              cachedSourceSha256: targetItem.sourceSha256 ?? null,
              serverExpiresAt: targetItem.serverExpiresAt ?? null,
              purgedFromServer: Boolean(targetItem.purgedFromServer),
              signal: abortController.signal,
              onProgress: ({ uploadedBytes, totalBytes, percent, speedBps, etaSeconds, uploadId }) => {
                setQueue((prev) =>
                  prev.map((item) =>
                    item.id === id
                      ? {
                          ...item,
                          status: 'converting',
                          lifecyclePhase: 'uploading',
                          uploadedBytes,
                          totalUploadBytes: totalBytes,
                          uploadSpeedBps: speedBps ?? item.uploadSpeedBps,
                          uploadEtaSeconds: etaSeconds !== undefined ? etaSeconds : item.uploadEtaSeconds,
                          progress: Math.max(1, percent),
                          uploadId: uploadId ?? item.uploadId,
                        }
                      : item
                  )
                );
              },
            });
          } finally {
            releaseUploadSlot();
          }

          uploadCompleted = true;
          const createdJob = uploadOutcome.job;
          const initialTelemetry = uploadOutcome.queueTelemetry;
          const reusedR2Source = Boolean(uploadOutcome.reusedR2Source || createdJob.reusedR2Source);
          const resolvedSha256 = uploadOutcome.sourceSha256 || createdJob.sourceSha256 || targetItem.sourceSha256 || null;
          const postUploadPhase =
            createdJob.status === 'processing'
              ? 'processing'
              : createdJob.status === 'queued'
                ? 'queued'
                : 'completed';

          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status:
                      createdJob.status === 'queued' || createdJob.status === 'processing'
                        ? 'converting'
                        : 'offloaded',
                    lifecyclePhase: postUploadPhase,
                    uploadedBytes: targetItem.file.size,
                    totalUploadBytes: targetItem.file.size,
                    progress: 100,
                    remoteJobId: createdJob.id,
                    sourceSha256: resolvedSha256,
                    reusedR2Source,
                    purgedFromServer: false,
                    serverExpiresAt: createdJob.expiresAt ?? null,
                    serverRetentionSeconds: createdJob.retentionSeconds ?? null,
                    queueTelemetry: initialTelemetry ?? item.queueTelemetry,
                  }
                : item
            )
          );
          await Promise.all([fetchJobs(), fetchQueueStatus([createdJob.id])]);

          if (createdJob.status === 'queued' || createdJob.status === 'processing') {
            const authHeaders: Record<string, string> = authBearerToken
              ? { Authorization: `Bearer ${authBearerToken}` }
              : {};
            let finishedJob: ServerConversionJob | null = null;
            let lastKnownStatus: ServerConversionJob['status'] = createdJob.status;
            const maxPollMs = resolveCloudJobPollBudgetMs(targetItem.file.size, tier);
            const pollStartedAt = Date.now();
            while (Date.now() - pollStartedAt < maxPollMs) {
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              await new Promise((resolve) => setTimeout(resolve, 2500));
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              const pollRes = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}`, {
                credentials: 'same-origin',
                headers: authHeaders,
                signal: abortController.signal,
              });
              const pollParsed = await parseApiJsonResponse<{ job?: ServerConversionJob; error?: string }>(
                pollRes,
                lang
              );
              if (!pollParsed.ok || !pollParsed.data?.job) {
                continue;
              }
              const latest = pollParsed.data.job;
              lastKnownStatus = latest.status;
              if (latest.status === 'processing' || latest.status === 'queued') {
                setQueue((prev) =>
                  prev.map((item) =>
                    item.id === id ? reconcileQueueItemWithServerJob(item, latest) : item
                  )
                );
              }
              if (latest.status === 'completed' || latest.status === 'failed' || latest.status === 'offloaded') {
                finishedJob = latest;
                break;
              }
            }

            if (finishedJob?.status === 'failed') {
              if (finishedJob.notes && /dibatalkan oleh pengguna|cancelled/i.test(finishedJob.notes)) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              throw new Error(
                lang === 'id'
                  ? 'Berkas tidak dapat diproses. Pastikan berkas sumber tidak rusak dan coba kembali.'
                  : 'File could not be processed. Please make sure the source file is valid and try again.'
              );
            }

            if (
              finishedJob?.status === 'completed' &&
              (finishedJob.outputBytes ?? 0) <= MAX_INLINE_BLOB_DOWNLOAD_BYTES
            ) {
              try {
                const dlRes = await fetch(
                  `/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}/download`,
                  { credentials: 'same-origin', headers: authHeaders, signal: abortController.signal }
                );
                if (dlRes.ok) {
                  const outBlob = await dlRes.blob();
                  const baseStem = targetItem.file.name.replace(/\.[^/.]+$/, '') || 'converted';
                  const outputFileName = `${baseStem}.${targetItem.targetExt}`;
                  setQueue((prev) =>
                    prev.map((item) =>
                      item.id === id
                        ? {
                            ...item,
                            status: 'completed',
                            lifecyclePhase: 'completed',
                            progress: 100,
                            remoteJobId: createdJob.id,
                            serverExpiresAt: finishedJob!.expiresAt ?? createdJob.expiresAt ?? null,
                            serverRetentionSeconds:
                              finishedJob!.retentionSeconds ?? createdJob.retentionSeconds ?? null,
                            remoteOutputBytes: outBlob.size,
                            remoteDurationMs:
                              finishedJob!.durationMs ?? Math.max(1, Math.round(performance.now() - startedCloudAt)),
                            result: {
                              blob: outBlob,
                              outputFileName,
                              outputMime: outBlob.type || 'application/octet-stream',
                              outputBytes: outBlob.size,
                              durationMs:
                                finishedJob!.durationMs ?? Math.max(1, Math.round(performance.now() - startedCloudAt)),
                              tier: finishedJob!.executionTier || tier,
                            },
                          }
                        : item
                    )
                  );
                  await fetchJobs();
                  return;
                }
              } catch {
                // Fall back to offloaded completed state
              }
            }

            if (finishedJob) {
              setQueue((prev) =>
                prev.map((item) =>
                  item.id === id ? reconcileQueueItemWithServerJob(item, finishedJob!) : item
                )
              );
            } else {
              setQueue((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? {
                        ...item,
                        status: 'offloaded',
                        lifecyclePhase: lastKnownStatus === 'processing' ? 'processing' : 'queued',
                        progress: 100,
                        remoteJobId: createdJob.id,
                      }
                    : item
                )
              );
            }
            await fetchJobs();
          }
        } catch (err) {
          if (isAbortError(err)) {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: 'ready',
                      lifecyclePhase: 'cancelled',
                      progress: 0,
                      uploadedBytes: 0,
                      error: undefined,
                    }
                  : item
              )
            );
            return;
          }

          const failurePhase = uploadCompleted ? 'process_failed' : 'upload_failed';
          const fallbackMsg = uploadCompleted
            ? lang === 'id'
              ? 'Konversi berkas tidak berhasil.'
              : 'File conversion failed.'
            : lang === 'id'
              ? 'Gagal mengunggah berkas.'
              : 'Failed to upload file.';
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: 'error',
                    lifecyclePhase: failurePhase,
                    progress: 0,
                    error: err instanceof Error ? err.message : fallbackMsg,
                  }
                : item
            )
          );
        } finally {
          if (activeUploadControllersRef.current.get(id) === abortController) {
            activeUploadControllersRef.current.delete(id);
          }
        }
      };

      if (
        !pwa.effectiveIsOffline &&
        (tier === 'azure_media_worker' || tier === 'cf_container' || tier === 'cf_niche_container')
      ) {
        await runCloudContainerUpload();
        return;
      }

      setQueue((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'converting',
                lifecyclePhase: 'processing',
                progress: 35,
                error: undefined,
                optionsDirty: false,
                shareLink: undefined,
              }
            : item
        )
      );

      try {
        // Local WAV split -> ZIP when enabled on a WAV file
        if (
          targetItem.sourceExt === 'wav' &&
          targetItem.targetExt === 'wav' &&
          targetItem.options.mediaSplitEnabled
        ) {
          const startedSplit = performance.now();
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'converting', lifecyclePhase: 'splitting', progress: 40 }
                : item
            )
          );
          const rawWav = new Uint8Array(await targetItem.file.arrayBuffer());
          const parsed = parsePcmWavBytes(rawWav);
          const segments = planMediaSplitSegments({
            mode: targetItem.options.mediaSplitMode || 'ranges',
            totalDurationSec: parsed.durationSec,
            fps: targetItem.options.videoFps || 30,
            rangesText: targetItem.options.mediaSplitRanges,
            partsCount: targetItem.options.mediaSplitParts,
            fixedDurationSec: targetItem.options.mediaSplitDurationSec,
          });
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, lifecyclePhase: 'packing_zip', progress: 80 }
                : item
            )
          );
          const splitOut = await splitWavIntoZip(rawWav, targetItem.file.name, segments);
          const stem = targetItem.file.name.replace(/\.[^/.]+$/, '') || 'audio';
          const zipCopy = new Uint8Array(splitOut.zipBytes.byteLength);
          zipCopy.set(splitOut.zipBytes);
          const zipBlob = new Blob([zipCopy.buffer], { type: 'application/zip' });
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: 'completed',
                    lifecyclePhase: 'completed',
                    progress: 100,
                    result: {
                      blob: zipBlob,
                      outputFileName: `${stem}-split.zip`,
                      outputMime: 'application/zip',
                      outputBytes: zipBlob.size,
                      durationMs: Math.max(1, Math.round(performance.now() - startedSplit)),
                      tier: 'browser_edge',
                      notes: `${splitOut.clipCount} klip audio dipotong presisi & dikemas ke ZIP.`,
                    },
                  }
                : item
            )
          );
          return;
        }

        const result = await executeClientConversion(
          targetItem.file,
          targetItem.sourceExt,
          targetItem.targetExt,
          targetItem.options
        );
        if (abortController.signal.aborted) {
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'ready', lifecyclePhase: 'cancelled', progress: 0, error: undefined }
                : item
            )
          );
          return;
        }
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: 'completed',
                  lifecyclePhase: 'completed',
                  progress: 100,
                  optionsDirty: false,
                  result,
                }
              : item
          )
        );
        if (!pwa.effectiveIsOffline) {
          await recordClientConversionJob({
            inputFileName: targetItem.file.name,
            sourceFormat: targetItem.sourceExt,
            targetFormat: targetItem.targetExt,
            inputBytes: targetItem.file.size,
            outputBytes: result.outputBytes,
            durationMs: result.durationMs,
          });
        }
      } catch (err) {
        // Zero-deadlock safety net: if local browser encoder declares cloud container is required and we are online, auto-route to Cloud Engine!
        if (err instanceof CloudContainerRequiredError && !pwa.effectiveIsOffline) {
          await runCloudContainerUpload();
          return;
        }
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: 'error',
                  lifecyclePhase: 'process_failed',
                  progress: 0,
                  error: err instanceof Error ? err.message : 'Konversi gagal dijalankan.',
                }
              : item
          )
        );
      } finally {
        if (activeUploadControllersRef.current.get(id) === abortController) {
          activeUploadControllersRef.current.delete(id);
        }
      }
      } finally {
        inFlightConvertIdsRef.current.delete(id);
      }
    },
    [authBearerToken, fetchJobs, fetchQueueStatus, recordClientConversionJob, pwa, lang]
  );

  const handleConvertAll = useCallback(async () => {
    const pendingIds = queueRef.current
      .filter((q) => (q.status === 'ready' || q.status === 'error') && !inFlightConvertIdsRef.current.has(q.id))
      .map((q) => q.id);
    if (pendingIds.length === 0) return;

    const concurrency = resolveQuotaPolicy().batchConcurrency;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, pendingIds.length) }, async () => {
      while (cursor < pendingIds.length) {
        const idx = cursor++;
        const id = pendingIds[idx];
        if (id) {
          await handleConvertOne(id);
        }
      }
    });
    await Promise.all(workers);
  }, [handleConvertOne]);

  const handleDownloadAllZip = useCallback(
    async (nestedZip = false) => {
      const completedItems = queue
        .filter((q) => q.status === 'completed' && q.result?.blob)
        .map((q) => ({
          outputFileName: q.result!.outputFileName,
          blob: q.result!.blob,
        }));
      if (completedItems.length === 0) return;

      setZipBundling(true);
      try {
        let zipBlob: Blob;
        if (nestedZip && completedItems.length > 1) {
          const bundles = await Promise.all(
            completedItems.map(async (item) => ({
              sourceBaseName: item.outputFileName.replace(/\.[^/.]+$/, '') || 'file',
              clips: [
                {
                  fileName: item.outputFileName,
                  bytes: new Uint8Array(await item.blob.arrayBuffer()),
                },
              ],
            }))
          );
          const nestedBytes = await packMultiFileSplitBundlesToZip(bundles, { nestedZip: true });
          const copy = new Uint8Array(nestedBytes.byteLength);
          copy.set(nestedBytes);
          zipBlob = new Blob([copy.buffer], { type: 'application/zip' });
        } else {
          zipBlob = await packCompletedBatchIntoZip(completedItems);
        }
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        triggerBlobDownload(zipBlob, `vz-convert-batch-${stamp}.zip`);
      } finally {
        setZipBundling(false);
      }
    },
    [queue]
  );

  const handleMergeSelectedItems = useCallback(
    async (params: {
      ids: string[];
      targetExt: string;
      archiveMergeMode: 'extract_repack' | 'nested_zip';
    }) => {
      const selected = queue.filter((q) => params.ids.includes(q.id));
      const plan = classifyBatchMergeSelection(
        selected.map((q) => ({ id: q.id, sourceExt: q.sourceExt }))
      );
      if (!plan.canMerge || selected.length < 2) return;

      setMergeRunning(true);
      const started = performance.now();
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
      const mergedId = `merge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const mergedName = `vz-merged-${plan.family}-${stamp}.${params.targetExt}`;
      const placeholderFile = new File([], mergedName);

      setQueue((prev) => [
        {
          id: mergedId,
          file: placeholderFile,
          sourceExt: selected[0].sourceExt,
          targetExt: params.targetExt,
          status: 'converting',
          lifecyclePhase:
            plan.family === 'archive' && params.archiveMergeMode === 'extract_repack'
              ? 'extracting'
              : 'merging',
          progress: 25,
          tier: plan.requiresCloud ? 'cf_container' : 'browser_edge',
          options: { archiveMergeMode: params.archiveMergeMode },
        },
        ...prev,
      ]);

      try {
        let outputBlob: Blob;
        let outputMime = 'application/octet-stream';
        let notes = '';

        if (plan.family === 'pdf') {
          const pdfBuffers = await Promise.all(
            selected.map(async (item) => new Uint8Array(await item.file.arrayBuffer()))
          );
          const merged = await mergePdfDocuments(pdfBuffers);
          const copy = new Uint8Array(merged.bytes.byteLength);
          copy.set(merged.bytes);
          outputBlob = new Blob([copy.buffer], { type: 'application/pdf' });
          outputMime = 'application/pdf';
          notes = `${selected.length} PDF digabung (${merged.pageCount} halaman).`;
        } else if (
          plan.family === 'archive' &&
          params.targetExt === 'zip' &&
          (params.archiveMergeMode === 'nested_zip' ||
            selected.every((s) => s.sourceExt === 'zip' || s.sourceExt === 'jar'))
        ) {
          const filesPayload = await Promise.all(
            selected.map(async (item) => ({
              name: item.file.name,
              bytes: new Uint8Array(await item.file.arrayBuffer()),
            }))
          );
          setQueue((prev) =>
            prev.map((q) => (q.id === mergedId ? { ...q, lifecyclePhase: 'packing_zip', progress: 70 } : q))
          );
          const merged = await mergeArchivesLocally(filesPayload, params.archiveMergeMode);
          const copy = new Uint8Array(merged.zipBytes.byteLength);
          copy.set(merged.zipBytes);
          outputBlob = new Blob([copy.buffer], { type: 'application/zip' });
          outputMime = 'application/zip';
          notes = merged.notes;
        } else if (
          plan.family === 'audio' &&
          params.targetExt === 'wav' &&
          selected.every((s) => s.sourceExt === 'wav')
        ) {
          const wavs = await Promise.all(
            selected.map(async (item) => new Uint8Array(await item.file.arrayBuffer()))
          );
          const mergedBytes = mergePcmWavBytes(wavs);
          const copy = new Uint8Array(mergedBytes.byteLength);
          copy.set(mergedBytes);
          outputBlob = new Blob([copy.buffer], { type: 'audio/wav' });
          outputMime = 'audio/wav';
          notes = `${selected.length} berkas WAV digabungkan lokal tanpa kehilangan kualitas PCM.`;
        } else {
          // Cross-extension Video, Audio, or non-ZIP Archive (RAR/7z/ZST) -> Cloud Container Merge API
          const form = new FormData();
          form.append('family', plan.family);
          form.append('targetFormat', params.targetExt);
          form.append('archiveMergeMode', params.archiveMergeMode);
          for (const item of selected) {
            form.append('files', item.file, item.file.name);
          }
          const res = await fetch('/api/v1/convert/batch-merge', {
            method: 'POST',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
            body: form,
          });
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(
              errJson.error ||
                (lang === 'id'
                  ? 'Penggabungan cloud lintas ekstensi membutuhkan mesin konversi awan produksi yang aktif.'
                  : 'Cloud cross-extension merge requires an active production cloud conversion engine.')
            );
          }
          outputBlob = await res.blob();
          outputMime = outputBlob.type || 'application/octet-stream';
          notes = `${selected.length} berkas (${plan.family}) digabungkan ke .${params.targetExt.toUpperCase()}.`;
        }

        const finalFile = new File([outputBlob], mergedName, { type: outputMime });
        setQueue((prev) =>
          prev.map((q) =>
            q.id === mergedId
              ? {
                  ...q,
                  file: finalFile,
                  status: 'completed',
                  lifecyclePhase: 'completed',
                  progress: 100,
                  result: {
                    blob: outputBlob,
                    outputFileName: mergedName,
                    outputMime,
                    outputBytes: outputBlob.size,
                    durationMs: Math.max(1, Math.round(performance.now() - started)),
                    tier: plan.requiresCloud ? 'cf_container' : 'browser_edge',
                    notes,
                  },
                }
              : q
          )
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === mergedId
              ? {
                  ...q,
                  status: 'error',
                  lifecyclePhase: 'process_failed',
                  progress: 0,
                  error:
                    err instanceof Error
                      ? err.message
                      : lang === 'id'
                        ? 'Gagal menggabungkan berkas terpilih.'
                        : 'Failed to merge selected files.',
                }
              : q
          )
        );
      } finally {
        setMergeRunning(false);
      }
    },
    [queue, authBearerToken, lang]
  );

  const handleDeleteJob = useCallback(
    async (id: string, mode: 'full' | 'files_only' = 'full') => {
      try {
        const query = mode === 'files_only' ? '?mode=files_only' : '';
        const res = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(id)}${query}`, {
          method: 'DELETE',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
        });
        if (res.ok) {
          if (mode === 'files_only') {
            const nowIso = new Date().toISOString();
            setJobs((prev) =>
              prev.map((j) =>
                j.id === id
                  ? {
                      ...j,
                      r2InputKey: null,
                      r2OutputKey: null,
                      expiresAt: nowIso,
                      notes: 'Berkas sementara telah dihapus permanen oleh pengguna (privasi instan).',
                      updatedAt: nowIso,
                    }
                  : j
              )
            );
          } else {
            setJobs((prev) => prev.filter((j) => j.id !== id));
          }
          setQueue((prev) =>
            prev.map((q) =>
              q.remoteJobId === id
                ? {
                    ...q,
                    shareLink: undefined,
                    purgedFromServer: true,
                    serverExpiresAt: new Date().toISOString(),
                  }
                : q
            )
          );
        }
      } catch {
        // Ignore error
      }
    },
    [authBearerToken]
  );

  const handlePurgeQueueItemNow = useCallback(
    async (id: string) => {
      const targetItem = queue.find((q) => q.id === id);
      if (!targetItem) return;

      const requests: Promise<unknown>[] = [];
      if (targetItem.remoteJobId) {
        requests.push(
          fetch(`/api/v1/convert/jobs/${encodeURIComponent(targetItem.remoteJobId)}`, {
            method: 'DELETE',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
          }).catch(() => undefined)
        );
      }

      if (targetItem.shareLink?.token) {
        requests.push(
          fetch(`/api/v1/shares/${encodeURIComponent(targetItem.shareLink.token)}`, {
            method: 'DELETE',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(targetItem.shareLink.revokeToken
                ? { 'X-VZ-Revoke-Token': targetItem.shareLink.revokeToken }
                : {}),
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
          }).catch(() => undefined)
        );
      }

      if (requests.length > 0) {
        await Promise.allSettled(requests);
      }

      if (targetItem.remoteJobId) {
        setJobs((prev) => prev.filter((j) => j.id !== targetItem.remoteJobId));
      }
      if (shareModalRecord && targetItem.shareLink?.token === shareModalRecord.token) {
        setShareModalRecord(null);
        setShareModalOpen(false);
      }
      setQueue((prev) => prev.filter((q) => q.id !== id));
    },
    [queue, authBearerToken, shareModalRecord]
  );

  const handleDownloadServerJob = useCallback(
    async (
      job: Pick<ServerConversionJob, 'id' | 'inputFileName' | 'targetFormat'>,
      queueItemId?: string
    ) => {
      const trackId = queueItemId || job.id;
      setDownloadingItemId(trackId);
      try {
        const stem = (job.inputFileName || 'converted').replace(/\.[^/.]+$/, '') || 'converted';
        const fallbackName = `${stem}.${job.targetFormat || 'bin'}`;
        const ticketRes = await fetch(
          `/api/v1/convert/jobs/${encodeURIComponent(job.id)}/download-ticket`,
          {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
          }
        );

        if (ticketRes.status === 404 || ticketRes.status === 405) {
          const headRes = await fetch(
            `/api/v1/convert/jobs/${encodeURIComponent(job.id)}/download`,
            {
              method: 'HEAD',
              credentials: 'same-origin',
              headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
            }
          );
          if (!headRes.ok) {
            throw new Error(
              lang === 'id'
                ? `Berkas unduhan belum tersedia atau masa simpan habis (HTTP ${headRes.status}).`
                : `Download file is unavailable or expired (HTTP ${headRes.status}).`
            );
          }
          triggerStreamingFileDownload(
            `/api/v1/convert/jobs/${encodeURIComponent(job.id)}/download`,
            fallbackName
          );
          return;
        }

        const ticketParsed = await parseApiJsonResponse<{
          downloadUrl?: string;
          fileName?: string;
          error?: string;
        }>(ticketRes, lang);

        if (!ticketParsed.ok || !ticketParsed.data?.downloadUrl) {
          throw new Error(
            ticketParsed.errorMessage ||
              ticketParsed.data?.error ||
              (lang === 'id'
                ? 'Gagal menyiapkan tautan unduhan berkas.'
                : 'Failed to prepare file download link.')
          );
        }

        triggerStreamingFileDownload(
          ticketParsed.data.downloadUrl,
          ticketParsed.data.fileName || fallbackName
        );
      } finally {
        setDownloadingItemId((curr) => (curr === trackId ? null : curr));
      }
    },
    [authBearerToken, lang]
  );

  const handleDownloadOffloadedQueueItem = useCallback(
    async (id: string) => {
      const targetItem = queue.find((q) => q.id === id);
      if (!targetItem?.remoteJobId) return;
      try {
        await handleDownloadServerJob(
          {
            id: targetItem.remoteJobId,
            inputFileName: targetItem.file.name,
            targetFormat: targetItem.targetExt,
          },
          id
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === id
              ? {
                  ...q,
                  error:
                    err instanceof Error
                      ? err.message
                      : lang === 'id'
                        ? 'Gagal memulai unduhan berkas.'
                        : 'Failed to start file download.',
                }
              : q
          )
        );
      }
    },
    [queue, handleDownloadServerJob, lang]
  );

  const handleReconcileRemoteItem = useCallback(
    async (id: string) => {
      const targetItem = queue.find((q) => q.id === id);
      if (!targetItem?.remoteJobId) return;
      const jobId = targetItem.remoteJobId;
      try {
        const res = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(jobId)}`, {
          credentials: 'same-origin',
          headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
        });
        const parsed = await parseApiJsonResponse<{ job?: ServerConversionJob; error?: string }>(
          res,
          lang
        );
        if (parsed.ok && parsed.data?.job) {
          const latest = parsed.data.job;
          setQueue((prev) =>
            prev.map((item) => (item.id === id ? reconcileQueueItemWithServerJob(item, latest) : item))
          );
        }
        await Promise.all([fetchJobs(), fetchQueueStatus([jobId])]);
      } catch {
        // Ignore transient network errors during manual check
      }
    },
    [queue, authBearerToken, lang, fetchJobs, fetchQueueStatus]
  );

  const handleOpenSharePage = useCallback((token: string) => {
    const nextPath = `/s/${encodeURIComponent(token)}`;
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setActiveShareRouteToken(token);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const handleExitSharePage = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setActiveShareRouteToken(null);
    setActiveView('converter');
    setSeoPairBanner(null);
    setFormatDirectoryMeta(null);
    syncClientSeoHead('/');
  }, []);

  const handleOpenFormatDirectory = useCallback((category?: FormatCategory) => {
    setActiveShareRouteToken(null);
    setActiveView('converter');
    setSeoPairBanner(null);
    const nextPath = category ? `/formats/${getCategorySeoSlug(category)}` : '/formats';
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    syncClientSeoHead(nextPath);
    const seo = resolveDynamicSeoMeta(nextPath);
    setFormatDirectoryMeta({
      h1: seo.h1,
      subtitle: seo.subtitle,
      isDirectory: true,
    });
    setRequestedCatalogCategory((prev) => ({
      category: category ?? 'document',
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleSelectPairRoute = useCallback((sourceExt: string, targetExt: string) => {
    const cleanPath = `/${sourceExt}-ke-${targetExt}`;
    setActiveShareRouteToken(null);
    setActiveView('converter');
    setFormatDirectoryMeta(null);
    setSeoPairBanner({ sourceExt, targetExt });
    setPreferredSourceExt(sourceExt);
    setPreferredTargetExt(targetExt);
    if (typeof window !== 'undefined' && window.location.pathname !== cleanPath) {
      window.history.pushState({}, '', cleanPath);
    }
    syncClientSeoHead(cleanPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectMainView = useCallback((view: AppView) => {
    setActiveShareRouteToken(null);
    setActiveView(view);
    if (view === 'jobs') {
      void fetchJobs();
      void fetchQueueStatus();
    }
    if (typeof window !== 'undefined') {
      const targetPath = resolvePathForView(view);
      // Preserve /<src>-ke-<tgt> path only when returning to converter on a format-pair landing URL
      const isFormatPairPath = /^\/([a-z0-9.]+)-(?:ke|to)-([a-z0-9.]+)$/i.test(window.location.pathname);
      const nextPath = view === 'converter' && isFormatPairPath ? window.location.pathname : targetPath;
      if (window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      if (nextPath === '/') {
        setSeoPairBanner(null);
        setFormatDirectoryMeta(null);
      }
      syncClientSeoHead(nextPath);
    }
  }, [fetchJobs, fetchQueueStatus]);

  const handleSendFromMediaStudio = useCallback(
    (file: File, targetExt: string, options: ConversionOptions) => {
      const sourceExt = detectFormatFromFileName(file.name);
      const supported = getSupportedTargets(sourceExt);
      const safeTarget = supported.includes(targetExt) ? targetExt : supported[0] || 'png';
      const newItem: ConversionQueueItem = {
        id: `q_ms_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        sourceExt,
        targetExt: safeTarget,
        status: 'ready',
        lifecyclePhase: 'ready',
        progress: 0,
        uploadedBytes: 0,
        totalUploadBytes: file.size,
        tier: resolveExecutionTier(sourceExt, safeTarget, file.size),
        options: {
          quality: 88,
          delimiter: ',',
          prettyJson: true,
          pageSize: 'A4',
          sheetName: 'VZ Convert',
          ...options,
        },
      };
      setQueue((prev) => [newItem, ...prev]);
      handleSelectMainView('converter');
    },
    [handleSelectMainView]
  );

  const handleShareQueueItem = useCallback(
    async (id: string) => {
      const targetItem = queue.find((q) => q.id === id);
      if (!targetItem) return;

      if (targetItem.shareLink && !isShareExpired(targetItem.shareLink.expiresAt)) {
        setShareModalError(null);
        setShareModalLoading(false);
        setShareModalRecord(targetItem.shareLink);
        setShareModalOpen(true);
        return;
      }

      const canLinkExistingServerJob = Boolean(
        targetItem.remoteJobId &&
          !targetItem.purgedFromServer &&
          (!targetItem.serverExpiresAt || !isShareExpired(targetItem.serverExpiresAt))
      );

      if (!canLinkExistingServerJob && !targetItem.result?.blob) return;

      setShareModalOpen(true);
      setShareModalLoading(true);
      setShareModalError(null);
      setShareModalRecord(null);

      if (!canLinkExistingServerJob) {
        setQueue((prev) =>
          prev.map((q) => (q.id === id ? { ...q, lifecyclePhase: 'uploading_cdn', error: undefined } : q))
        );
      }

      try {
        const res = canLinkExistingServerJob
          ? await fetch(`/api/v1/shares/from-job/${encodeURIComponent(targetItem.remoteJobId!)}`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
              },
            })
          : await fetch('/api/v1/shares', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': targetItem.result!.outputMime || 'application/octet-stream',
                'X-Requested-With': 'XMLHttpRequest',
                'X-VZ-File-Name': encodeURIComponent(targetItem.result!.outputFileName),
                'X-VZ-Source-Format': targetItem.sourceExt,
                'X-VZ-Target-Format': targetItem.targetExt,
                ...(targetItem.result!.sha256 ? { 'X-VZ-SHA256': targetItem.result!.sha256 } : {}),
                ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
              },
              body: targetItem.result!.blob,
            });

        const data = (await res.json().catch(() => ({}))) as {
          share?: ShareLinkRecord;
          error?: string;
        };
        if (!res.ok || !data.share) {
          throw new Error(
            data.error ||
              (canLinkExistingServerJob
                ? 'Berkas hasil konversi di server sudah melewati masa simpan dan tidak dapat dibagikan.'
                : 'Gagal mengunggah berkas ke CDN untuk tautan berbagi.')
          );
        }
        setShareModalRecord(data.share);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === id
              ? {
                  ...q,
                  lifecyclePhase: 'completed',
                  shareLink: data.share,
                  serverExpiresAt: data.share!.expiresAt,
                  serverRetentionSeconds: data.share!.retentionSeconds,
                  error: undefined,
                }
              : q
          )
        );
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : canLinkExistingServerJob
              ? 'Gagal mengaktifkan tautan berbagi dari berkas server.'
              : 'Gagal mengunggah berkas ke CDN untuk tautan berbagi.';
        setShareModalError(errMsg);
        if (!canLinkExistingServerJob) {
          setQueue((prev) =>
            prev.map((q) => (q.id === id ? { ...q, lifecyclePhase: 'cdn_failed', error: errMsg } : q))
          );
        }
      } finally {
        setShareModalLoading(false);
      }
    },
    [queue, authBearerToken]
  );

  const handleShareServerJob = useCallback(
    async (jobId: string) => {
      setShareModalOpen(true);
      setShareModalLoading(true);
      setShareModalError(null);
      setShareModalRecord(null);
      try {
        const res = await fetch(`/api/v1/shares/from-job/${encodeURIComponent(jobId)}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
        });
        const data = (await res.json().catch(() => ({}))) as {
          share?: ShareLinkRecord;
          error?: string;
        };
        if (!res.ok || !data.share) {
          throw new Error(data.error || 'Berkas hasil job tidak tersedia untuk dibagikan.');
        }
        setShareModalRecord(data.share);
      } catch (err) {
        setShareModalError(
          err instanceof Error ? err.message : 'Gagal membuat tautan berbagi dari job cloud.'
        );
      } finally {
        setShareModalLoading(false);
      }
    },
    [authBearerToken]
  );

  const handleRevokeShare = useCallback(
    async (share: ShareLinkRecord) => {
      setShareRevoking(true);
      try {
        const res = await fetch(`/api/v1/shares/${encodeURIComponent(share.token)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(share.revokeToken ? { 'X-VZ-Revoke-Token': share.revokeToken } : {}),
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || 'Gagal mencabut tautan berbagi.');
        }
        setQueue((prev) =>
          prev.map((q) =>
            q.shareLink?.token === share.token ? { ...q, shareLink: undefined } : q
          )
        );
        setShareModalRecord(null);
        setShareModalOpen(false);
      } catch (err) {
        setShareModalError(err instanceof Error ? err.message : 'Gagal mencabut tautan.');
      } finally {
        setShareRevoking(false);
      }
    },
    [authBearerToken]
  );

  return (
    <div className="min-h-screen flex bg-[#FAFAFA] dark:bg-[#0B0D11] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={handleSelectMainView}
        onTriggerAddFiles={() => {
          if (activeShareRouteToken) handleExitSharePage();
          setTimeout(() => fileInputRef.current?.click(), 50);
        }}
        lang={lang}
        queueCount={queue.length}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onOpenPwaModal={() => setPwaModalOpen(true)}
        isPwaInstalled={pwa.isPwaInstalled}
        offlineFormatCount={pwa.capabilities.offlineSupportedSourceExts.length}
      />

      <div className="flex-1 flex flex-col min-w-0 pb-[calc(3.75rem+env(safe-area-inset-bottom))] lg:pb-0">
        <TopBar
          activeView={activeView}
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'id' ? 'en' : 'id'))}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          authUser={authUser}
          onOpenAuthModal={() => setAuthModalOpen(true)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onOpenPwaModal={() => setPwaModalOpen(true)}
          isPwaInstalled={pwa.isPwaInstalled}
          effectiveIsOffline={pwa.effectiveIsOffline}
          canSupportOfflinePwa={pwa.capabilities.canSupportOfflinePwa}
        />

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {/* Non-intrusive inline PWA & Offline Mode Status / Gate Banner */}
          {(pwa.effectiveIsOffline || pwaOfflineGateNotice) && (
            <div
              className={`mb-6 rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                !pwa.capabilities.canSupportOfflinePwa
                  ? 'border-red-400/50 bg-red-50/80 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                  : pwa.isPwaInstalled
                  ? 'border-emerald-400/50 bg-emerald-50/80 dark:bg-emerald-950/25 text-emerald-950 dark:text-emerald-200'
                  : 'border-amber-400/60 bg-amber-50/90 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200'
              }`}
            >
              <div className="space-y-1 text-xs sm:text-sm">
                <div className="font-mono text-[11px] font-semibold uppercase">
                  {!pwa.capabilities.canSupportOfflinePwa
                    ? lang === 'id'
                      ? `Browser Diarsir / Tidak Didukung (${pwa.capabilities.browserSpec.name})`
                      : `Shaded / Unsupported Browser (${pwa.capabilities.browserSpec.name})`
                    : pwa.isPwaInstalled
                    ? lang === 'id'
                      ? `Mode Offline PWA Aktif · ${pwa.capabilities.offlineSupportedSourceExts.length} Format Sumber Didukung di Perangkat Ini`
                      : `PWA Offline Mode Active · ${pwa.capabilities.offlineSupportedSourceExts.length} Source Formats Supported on This Device`
                    : lang === 'id'
                    ? 'Mode Offline Terkunci · Wajib Instal Aplikasi PWA VZ Convert'
                    : 'Offline Mode Locked · Requires Installed VZ Convert PWA'}
                </div>
                <p className="text-xs opacity-90">
                  {pwaOfflineGateNotice ||
                    (pwa.isPwaInstalled
                      ? lang === 'id'
                        ? `Anda sedang berada dalam Mode Offline (${pwa.capabilities.osLabel} · ${pwa.capabilities.browserSpec.name}). Konversi lokal Gambar, Dokumen, Spreadsheet, PDF Studio, ZIP, dan Paket .vz* berjalan 100% tanpa internet hingga ${pwa.capabilities.hardware.recommendedOfflineMaxMb} MB/berkas.`
                        : `You are in Offline Mode (${pwa.capabilities.osLabel} · ${pwa.capabilities.browserSpec.name}). Local conversions for Images, Documents, Spreadsheets, PDF Studio, ZIP, and .vz* packages run 100% offline up to ${pwa.capabilities.hardware.recommendedOfflineMaxMb} MB/file.`
                      : lang === 'id'
                      ? 'Koneksi internet terputus (atau simulasi offline aktif). Pasang VZ Convert sebagai PWA atau aktifkan verifikasi PWA di panduan untuk membuka kunci konversi offline.'
                      : 'Internet connection is offline (or offline simulation is active). Install VZ Convert as a PWA or enable PWA verification in the guide to unlock offline conversions.')}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPwaModalOpen(true)}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {pwa.isPwaInstalled
                    ? lang === 'id'
                      ? 'Lihat Daftar Format Offline'
                      : 'View Offline Formats'
                    : lang === 'id'
                    ? 'Instal PWA & Buka Mode Offline'
                    : 'Install PWA & Unlock Offline'}
                </button>
                {pwa.isSimulatedOffline && (
                  <button
                    type="button"
                    onClick={() => {
                      pwa.setSimulatedOffline(false);
                      setPwaOfflineGateNotice(null);
                    }}
                    className="px-2.5 py-2 rounded-lg border border-current/30 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {lang === 'id' ? 'Matikan Simulasi' : 'Exit Sim'}
                  </button>
                )}
              </div>
            </div>
          )}

          {authUser.isAuthenticated && pendingGuestClaim && pendingGuestClaim.count > 0 ? (
            <GuestClaimBanner
              lang={lang}
              pending={pendingGuestClaim}
              accountLabel={authUser.email || authUser.vzMail || authUser.name || 'Akun VZ'}
              busyAction={guestClaimBusy}
              error={guestClaimError}
              onClaim={() => handleResolveGuestClaim('claim')}
              onDiscard={() => handleResolveGuestClaim('discard')}
            />
          ) : null}

          {activeShareRouteToken ? (
            <ShareDownloadView
              token={activeShareRouteToken}
              lang={lang}
              onGoHome={handleExitSharePage}
            />
          ) : (
            <>
              {activeView === 'converter' ? (
                <ConverterWorkspace
                  lang={lang}
                  queue={queue}
                  fileInputRef={fileInputRef}
                  onAddFiles={handleAddFiles}
                  onQueueRemoteUrls={handleQueueRemoteUrls}
                  onConvertUrlsNow={handleAddUrlsFromServer}
                  authBearerToken={authBearerToken}
                  onLoadSample={handleLoadSample}
                  onUpdateTarget={handleUpdateTarget}
                  onUpdateOptions={handleUpdateOptions}
                  onRemoveItem={handleRemoveItem}
                  onCancelItem={handleCancelItem}
                  onConvertOne={handleConvertOne}
                  onReconvertItem={handleConvertOne}
                  onConvertAll={handleConvertAll}
                  onClearCompleted={handleClearCompleted}
                  onDownloadAllZip={handleDownloadAllZip}
                  onMergeSelected={handleMergeSelectedItems}
                  mergeRunning={mergeRunning}
                  onShareItem={handleShareQueueItem}
                  onDownloadOffloadedItem={handleDownloadOffloadedQueueItem}
                  onReconcileRemoteItem={handleReconcileRemoteItem}
                  downloadingItemId={downloadingItemId}
                  onPurgeItemNow={handlePurgeQueueItemNow}
                  zipBundling={zipBundling}
                  authUser={authUser}
                  onOpenAuthModal={() => setAuthModalOpen(true)}
                  preferredSourceExt={preferredSourceExt}
                  preferredTargetExt={preferredTargetExt}
                  onChangePreferredSourceExt={(src) => {
                    setPreferredSourceExt(src);
                    if (src !== 'auto') {
                      const targets = getSupportedTargets(src);
                      if (targets.length > 0 && !targets.includes(preferredTargetExt)) {
                        setPreferredTargetExt(targets[0]);
                      }
                    }
                  }}
                  onChangePreferredTargetExt={setPreferredTargetExt}
                  onApplyTargetToAll={handleApplyTargetToAll}
                  quotaNotices={quotaNotices}
                  onDismissQuotaNotices={() => setQuotaNotices([])}
                  seoPairBanner={seoPairBanner}
                  formatDirectoryMeta={formatDirectoryMeta}
                  requestedCatalogCategory={requestedCatalogCategory}
                  onSelectCatalogCategory={(cat) => {
                    if (formatDirectoryMeta?.isDirectory) {
                      const nextPath = `/formats/${getCategorySeoSlug(cat)}`;
                      if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
                        window.history.pushState({}, '', nextPath);
                      }
                      syncClientSeoHead(nextPath);
                      const seo = resolveDynamicSeoMeta(nextPath);
                      setFormatDirectoryMeta({
                        h1: seo.h1,
                        subtitle: seo.subtitle,
                        isDirectory: true,
                      });
                    }
                  }}
                  onSelectPairRoute={handleSelectPairRoute}
                  queueStatus={queueStatus}
                />
              ) : null}

              {activeView === 'pdf-studio' ? (
                <PdfStudioView
                  key={`pdf-${studioResetKey}`}
                  lang={lang}
                  onRecordJob={recordClientConversionJob}
                  effectiveIsOffline={pwa.effectiveIsOffline}
                  isPwaInstalled={pwa.isPwaInstalled}
                  onRequirePwaInstall={() => setPwaModalOpen(true)}
                  isAuthenticated={authUser.isAuthenticated}
                  authBearerToken={authBearerToken}
                  onOpenAuthModal={() => setAuthModalOpen(true)}
                />
              ) : null}

              {activeView === 'media-studio' ? (
                <MediaStudioLiteView
                  key={`media-${studioResetKey}`}
                  lang={lang}
                  queue={queue}
                  onSendToConverter={handleSendFromMediaStudio}
                  onOpenConverter={() => handleSelectMainView('converter')}
                />
              ) : null}

              {activeView === 'vz-package' ? (
                <VzPackageView
                  key={`pkg-${studioResetKey}`}
                  lang={lang}
                  onRecordJob={recordClientConversionJob}
                  effectiveIsOffline={pwa.effectiveIsOffline}
                  isPwaInstalled={pwa.isPwaInstalled}
                  onRequirePwaInstall={() => setPwaModalOpen(true)}
                  isAuthenticated={authUser.isAuthenticated}
                  authBearerToken={authBearerToken}
                  onOpenAuthModal={() => setAuthModalOpen(true)}
                />
              ) : null}

              {activeView === 'jobs' ? (
                <JobsHistoryView
                  lang={lang}
                  jobs={jobs}
                  queueStatus={queueStatus}
                  loading={jobsLoading}
                  isAuthenticated={authUser.isAuthenticated}
                  hasLegacyAccountLink={Boolean(authUser.hasLegacyAuth0Link)}
                  recoveredLegacyCount={recoveredLegacyCount}
                  sessionNotice={sessionNotice}
                  onRefresh={async () => {
                    await Promise.all([fetchJobs(), fetchQueueStatus()]);
                  }}
                  onDeleteJob={handleDeleteJob}
                  onShareJob={handleShareServerJob}
                  onDownloadJob={async (job) => {
                    await handleDownloadServerJob(job);
                  }}
                />
              ) : null}

              {activeView === 'ecosystem' ? (
                <EcosystemIntegrationView
                  lang={lang}
                  capabilities={capabilities}
                  authUser={authUser}
                  authBearerToken={authBearerToken}
                  onJobDispatched={fetchJobs}
                  onNavigateToJobs={() => handleSelectMainView('jobs')}
                />
              ) : null}

              {activeView === 'changelog' ? <ChangelogView lang={lang} /> : null}

              {activeView === 'legal' ? <LegalAndReleaseView lang={lang} /> : null}
            </>
          )}
        </main>

        <BrandFooter
          lang={lang}
          onSelectView={handleSelectMainView}
          onOpenFormatDirectory={() => handleOpenFormatDirectory()}
          onOpenPwaModal={() => setPwaModalOpen(true)}
          isPwaInstalled={pwa.isPwaInstalled}
        />
      </div>

      <PWAInstallGuideModal
        isOpen={pwaModalOpen}
        onClose={() => setPwaModalOpen(false)}
        lang={lang}
        pwa={pwa}
      />

      <AuthSsoModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        authUser={authUser}
        authError={authError}
        accountsConfig={resolveVzAccountsConfig()}
        onLoginWithVzAccounts={handleLoginWithVzAccounts}
        onSignupWithVzAccounts={handleSignupWithVzAccounts}
        onActivatePreviewSession={() => handleActivatePreviewSession(false)}
        onActivateAdminPreviewSession={() => handleActivatePreviewSession(true)}
        onSignOut={handleSignOut}
        lang={lang}
      />

      <ShareLinkModal
        open={shareModalOpen}
        lang={lang}
        share={shareModalRecord}
        loading={shareModalLoading}
        error={shareModalError}
        revoking={shareRevoking}
        onClose={() => setShareModalOpen(false)}
        onRevoke={handleRevokeShare}
        onOpenSharePage={handleOpenSharePage}
      />

      <MobileBottomNav
        activeView={activeView}
        lang={lang}
        queueCount={queue.length}
        mobileSidebarOpen={mobileSidebarOpen}
        onSelectView={(view) => {
          setMobileSidebarOpen(false);
          handleSelectMainView(view);
        }}
        onOpenMenu={() => setMobileSidebarOpen(true)}
      />
    </div>
  );
}
