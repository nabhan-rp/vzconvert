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
import { JobsHistoryView } from './components/JobsHistoryView';
import { LegalAndReleaseView } from './components/LegalAndReleaseView';
import { PdfStudioView } from './components/PdfStudioView';
import { ShareDownloadView } from './components/ShareDownloadView';
import { ShareLinkModal } from './components/ShareLinkModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VzPackageView } from './components/VzPackageView';
import {
  detectFormatFromFileName,
  getSupportedTargets,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
} from './data/formats';
import type {
  AppView,
  AuthSessionUser,
  ConversionOptions,
  ConversionQueueItem,
  JobQueueTelemetry,
  Language,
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
  type SampleFileKind,
} from './utils/browserMediaEngine';
import {
  initVzAuth0Client,
  loginWithAuth0Redirect,
  logoutFromAuth0,
  readVerifiedLocalStorage,
  resolveVzAuth0Config,
  writeVerifiedLocalStorage,
} from './utils/auth0Client';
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

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const defaultTheme: ThemeMode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return readVerifiedLocalStorage<ThemeMode>('vz_theme', ['light', 'dark'], defaultTheme);
}

function getInitialLang(): Language {
  if (typeof window === 'undefined') return 'id';
  return readVerifiedLocalStorage<Language>('vz_lang', ['id', 'en'], 'id');
}

function resolveViewFromPath(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/changelog') return 'changelog';
  if (clean === '/pdf-studio') return 'pdf-studio';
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

  // In-memory Galbay SSO token (never written to localStorage/sessionStorage)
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
  const [preferredSourceExt, setPreferredSourceExt] = useState<string>('auto');
  const [preferredTargetExt, setPreferredTargetExt] = useState<string>('pdf');
  const [quotaNotices, setQuotaNotices] = useState<string[]>([]);
  const [zipBundling, setZipBundling] = useState(false);

  // Share link state (3-hour temporary R2 download links & /s/:token route)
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

  // Detect dynamic SEO format-pair path (e.g. /docx-ke-pdf), /changelog, and browser history changes for /s/:token
  useEffect(() => {
    const syncRoute = () => {
      const shareTok = extractShareTokenFromPath(window.location.pathname);
      setActiveShareRouteToken(shareTok);
      if (!shareTok) {
        const nextView = resolveViewFromPath(window.location.pathname);
        setActiveView(nextView);
        const seo = resolveDynamicSeoMeta(window.location.pathname);
        document.title = seo.title;
        if (seo.sourceExt && seo.targetExt) {
          setSeoPairBanner({ sourceExt: seo.sourceExt, targetExt: seo.targetExt });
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
    setJobsLoading(true);
    try {
      const res = await fetch('/api/v1/convert/jobs', {
        headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as { jobs: ServerConversionJob[] };
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setJobsLoading(false);
    }
  }, [authBearerToken]);

  const fetchQueueStatus = useCallback(
    async (explicitJobIds?: string[]) => {
      try {
        const ids = Array.from(
          new Set((explicitJobIds ?? []).filter((id) => typeof id === 'string' && id.trim().length > 0))
        ).slice(0, 25);
        const query = ids.length > 0 ? `?jobIds=${encodeURIComponent(ids.join(','))}` : '';
        const res = await fetch(`/api/v1/queue/status${query}`, {
          headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as QueueStatusResponse;
        if (!data || !data.pools) return;
        setQueueStatus(data);

        if (data.jobs && Object.keys(data.jobs).length > 0) {
          setQueue((prev) => {
            let changed = false;
            const next = prev.map((item) => {
              if (!item.remoteJobId) return item;
              const live = data.jobs[item.remoteJobId];
              if (!live) return item;
              changed = true;
              return {
                ...item,
                queueTelemetry: live,
                progress:
                  live.status === 'processing'
                    ? Math.max(item.progress, 70)
                    : live.status === 'queued'
                      ? Math.max(item.progress, 45)
                      : item.progress,
              };
            });
            return changed ? next : prev;
          });
        }
      } catch {
        // Ignore transient offline / polling errors
      }
    },
    [authBearerToken]
  );

  useEffect(() => {
    fetchCapabilities();
    fetchJobs();
    fetchQueueStatus();
  }, [fetchCapabilities, fetchJobs, fetchQueueStatus]);

  // Live queue status polling when cloud jobs are active or while inspecting Riwayat & Antrean Job
  const activeRemoteJobIdsKey = queue
    .filter((q) => q.status === 'converting' && q.remoteJobId)
    .map((q) => q.remoteJobId as string)
    .concat(
      jobs
        .filter((j) => j.status === 'queued' || j.status === 'processing')
        .map((j) => j.id)
    )
    .slice(0, 25)
    .join(',');

  const hasActiveCloudQueue = queue.some(
    (q) => q.status === 'converting' && (q.tier !== 'browser_edge' || Boolean(q.remoteJobId))
  );

  useEffect(() => {
    if (pwa.effectiveIsOffline) return;
    const shouldPoll = hasActiveCloudQueue || activeView === 'jobs';
    if (!shouldPoll) return;

    const jobIds = activeRemoteJobIdsKey ? activeRemoteJobIdsKey.split(',').filter(Boolean) : [];
    const intervalMs = hasActiveCloudQueue ? 1200 : 3000;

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

  // Initialize official Auth0 SPA SDK (@auth0/auth0-spa-js) for accounts.vz.gay on client mount
  useEffect(() => {
    let active = true;
    initVzAuth0Client().then(async (res) => {
      if (!active) return;
      if (res.error) {
        setAuthError(res.error);
        setAuthModalOpen(true);
        return;
      }
      if (res.isAuthenticated && res.user) {
        setAuthBearerToken(res.accessToken);
        // Verify authoritative server-side admin allowlist (`ADMIN_EMAILS` / JWT role claims)
        let serverRole: AuthSessionUser['role'] = 'member';
        let serverIsAdmin = false;
        if (res.accessToken) {
          try {
            const verifyRes = await fetch('/api/auth/session', {
              headers: {
                Authorization: `Bearer ${res.accessToken}`,
                'X-Requested-With': 'XMLHttpRequest',
              },
            });
            if (verifyRes.ok) {
              const verified = (await verifyRes.json()) as AuthSessionUser;
              if (verified.isAuthenticated) {
                serverIsAdmin = Boolean(verified.isAdmin);
                serverRole = verified.role || (serverIsAdmin ? 'admin' : 'member');
              }
            }
          } catch {
            // Default safely to regular non-admin member on network error
          }
        }
        if (!active) return;
        setAuthUser({
          isAuthenticated: true,
          isAdmin: serverIsAdmin,
          role: serverRole,
          sub: res.user.sub || null,
          email: res.user.email || 'user@vz.gay',
          name: res.user.name || res.user.nickname || res.user.email || 'Galbay SSO User',
          provider: 'auth0',
          authMethod: 'jwt-jwks',
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleActivatePreviewSession = useCallback(async (asAdmin = false) => {
    const token = asAdmin ? 'vz-local-admin-preview' : 'vz-local-dev-preview';
    const res = await fetch('/api/auth/session', {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    if (res.ok) {
      const data = (await res.json()) as AuthSessionUser;
      if (data.isAuthenticated) {
        setAuthError(null);
        setAuthBearerToken(token);
        setAuthUser(data);
      }
    }
  }, []);

  const handleLoginWithAuth0 = useCallback(async () => {
    setAuthError(null);
    await loginWithAuth0Redirect({ screenHint: 'login' });
  }, []);

  const handleSignupWithAuth0 = useCallback(async () => {
    setAuthError(null);
    await loginWithAuth0Redirect({ screenHint: 'signup' });
  }, []);

  const handleSignOut = useCallback(() => {
    const wasRealAuth0 = authUser.authMethod === 'jwt-jwks';
    const currentToken = authBearerToken;
    setAuthBearerToken(null);
    setAuthError(null);
    setAuthUser({
      isAuthenticated: false,
      isAdmin: false,
      role: 'guest',
      email: null,
      name: null,
      provider: 'guest',
      authMethod: 'guest',
    });
    if (currentToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${currentToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }).catch(() => {
        // Non-blocking session cache eviction
      });
    }
    if (wasRealAuth0) {
      logoutFromAuth0().catch(() => {
        // Ignore if offline or preview origin
      });
    }
  }, [authUser.authMethod, authBearerToken]);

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
          headers: {
            'Content-Type': 'application/json',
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
              ? `Batas jumlah berkas batch tercapai (maks. ${maxBatch} berkas untuk ${authUser.isAuthenticated ? 'Galbay SSO' : 'Mode Publik'}).${!authUser.isAuthenticated ? ` Masuk Galbay SSO untuk menaikkan kuota batch ke ${policy.maxBatchFilesSso} berkas.` : ''}`
              : `Batch file limit reached (max ${maxBatch} files for ${authUser.isAuthenticated ? 'Galbay SSO' : 'Public Mode'}).${!authUser.isAuthenticated ? ` Sign in with Galbay SSO to raise batch limit to ${policy.maxBatchFilesSso} files.` : ''}`;
          if (!notices.includes(batchMsg)) {
            notices.push(batchMsg);
          }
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

  const handleApplyTargetToAll = useCallback((targetExt: string) => {
    setPreferredTargetExt(targetExt);
    setQueue((prev) =>
      prev.map((item) => {
        const supported = getSupportedTargets(item.sourceExt);
        if (!supported.includes(targetExt)) return item;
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
            item.file.size,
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
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              targetExt,
              status: 'ready',
              lifecyclePhase: 'ready',
              uploadedBytes: 0,
              result: undefined,
              error: undefined,
              tier: resolveExecutionTier(item.sourceExt, targetExt, item.file.size),
            }
          : item
      )
    );
  }, []);

  const handleUpdateOptions = useCallback((id: string, patch: Partial<ConversionOptions>) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextOpts = { ...item.options, ...patch };
        return {
          ...item,
          options: nextOpts,
          tier: resolveExecutionTier(
            item.sourceExt,
            item.targetExt,
            item.file.size,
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
      const targetItem = queue.find((item) => item.id === id);
      if (!targetItem) return;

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

      const tier = resolveExecutionTier(
        targetItem.sourceExt,
        targetItem.targetExt,
        targetItem.file.size,
        Boolean(targetItem.options.ocrEnabled)
      );

      const isAbortError = (err: unknown) =>
        abortController.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || /dibatalkan|abort/i.test(err.message)));

      const runCloudContainerUpload = async () => {
        const startedCloudAt = performance.now();
        let uploadCompleted = false;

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
                  error: undefined,
                }
              : item
          )
        );

        try {
          const uploadOutcome = await uploadCloudJobWithProgressAndMultipart({
            file: targetItem.file,
            sourceExt: targetItem.sourceExt,
            targetExt: targetItem.targetExt,
            ocrEnabled: Boolean(targetItem.options.ocrEnabled),
            ocrLanguage: targetItem.options.ocrLanguage || 'ind+eng',
            options: targetItem.options,
            authBearerToken,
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

          uploadCompleted = true;
          const createdJob = uploadOutcome.job;
          const initialTelemetry = uploadOutcome.queueTelemetry;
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
            for (let attempt = 0; attempt < 90; attempt++) {
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              await new Promise((resolve) => setTimeout(resolve, 2000));
              if (abortController.signal.aborted) {
                throw new DOMException('Konversi dibatalkan oleh pengguna.', 'AbortError');
              }
              const pollRes = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}`, {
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
              if (latest.status === 'processing' || latest.status === 'queued') {
                setQueue((prev) =>
                  prev.map((item) =>
                    item.id === id
                      ? {
                          ...item,
                          lifecyclePhase: latest.status === 'processing' ? 'processing' : 'queued',
                        }
                      : item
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

            if (finishedJob?.status === 'completed') {
              const dlRes = await fetch(
                `/api/v1/convert/jobs/${encodeURIComponent(createdJob.id)}/download`,
                { headers: authHeaders, signal: abortController.signal }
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
            }

            setQueue((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: 'offloaded',
                      lifecyclePhase: 'queued',
                      progress: 100,
                      remoteJobId: createdJob.id,
                    }
                  : item
              )
            );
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
              }
            : item
        )
      );

      try {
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
              ? { ...item, status: 'completed', lifecyclePhase: 'completed', progress: 100, result }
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
    },
    [queue, authBearerToken, fetchJobs, fetchQueueStatus, recordClientConversionJob, pwa, lang]
  );

  const handleConvertAll = useCallback(async () => {
    const pendingIds = queue
      .filter((q) => q.status === 'ready' || q.status === 'error')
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
  }, [queue, handleConvertOne]);

  const handleDownloadAllZip = useCallback(async () => {
    const completedItems = queue
      .filter((q) => q.status === 'completed' && q.result?.blob)
      .map((q) => ({
        outputFileName: q.result!.outputFileName,
        blob: q.result!.blob,
      }));
    if (completedItems.length === 0) return;

    setZipBundling(true);
    try {
      const zipBlob = await packCompletedBatchIntoZip(completedItems);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      triggerBlobDownload(zipBlob, `vz-convert-batch-${stamp}.zip`);
    } finally {
      setZipBundling(false);
    }
  }, [queue]);

  const handleDeleteJob = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
        });
        if (res.ok) {
          setJobs((prev) => prev.filter((j) => j.id !== id));
        }
      } catch {
        // Ignore error
      }
    },
    [authBearerToken]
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
  }, []);

  const handleSelectMainView = useCallback((view: AppView) => {
    setActiveShareRouteToken(null);
    setActiveView(view);
    if (typeof window !== 'undefined') {
      const targetPath = resolvePathForView(view);
      // Preserve /<src>-ke-<tgt> path only when returning to converter on a format-pair landing URL
      const isFormatPairPath = /^\/([a-z0-9.]+)-(?:ke|to)-([a-z0-9.]+)$/i.test(window.location.pathname);
      const nextPath = view === 'converter' && isFormatPairPath ? window.location.pathname : targetPath;
      if (window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      const seo = resolveDynamicSeoMeta(nextPath);
      document.title = seo.title;
    }
  }, []);

  const handleShareQueueItem = useCallback(
    async (id: string) => {
      const targetItem = queue.find((q) => q.id === id);
      if (!targetItem?.result?.blob) return;

      if (targetItem.shareLink && !isShareExpired(targetItem.shareLink.expiresAt)) {
        setShareModalError(null);
        setShareModalLoading(false);
        setShareModalRecord(targetItem.shareLink);
        setShareModalOpen(true);
        return;
      }

      setShareModalOpen(true);
      setShareModalLoading(true);
      setShareModalError(null);
      setShareModalRecord(null);
      setQueue((prev) =>
        prev.map((q) => (q.id === id ? { ...q, lifecyclePhase: 'uploading_cdn', error: undefined } : q))
      );

      try {
        const res = await fetch('/api/v1/shares', {
          method: 'POST',
          headers: {
            'Content-Type': targetItem.result.outputMime || 'application/octet-stream',
            'X-Requested-With': 'XMLHttpRequest',
            'X-VZ-File-Name': encodeURIComponent(targetItem.result.outputFileName),
            'X-VZ-Source-Format': targetItem.sourceExt,
            'X-VZ-Target-Format': targetItem.targetExt,
            ...(targetItem.result.sha256 ? { 'X-VZ-SHA256': targetItem.result.sha256 } : {}),
            ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
          },
          body: targetItem.result.blob,
        });
        const data = (await res.json().catch(() => ({}))) as {
          share?: ShareLinkRecord;
          error?: string;
        };
        if (!res.ok || !data.share) {
          throw new Error(data.error || 'Gagal mengunggah berkas ke CDN untuk tautan berbagi.');
        }
        setShareModalRecord(data.share);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === id ? { ...q, lifecyclePhase: 'completed', shareLink: data.share, error: undefined } : q
          )
        );
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Gagal mengunggah berkas ke CDN untuk tautan berbagi.';
        setShareModalError(errMsg);
        setQueue((prev) =>
          prev.map((q) => (q.id === id ? { ...q, lifecyclePhase: 'cdn_failed', error: errMsg } : q))
        );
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

      <div className="flex-1 flex flex-col min-w-0">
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
                  onLoadSample={handleLoadSample}
                  onUpdateTarget={handleUpdateTarget}
                  onUpdateOptions={handleUpdateOptions}
                  onRemoveItem={handleRemoveItem}
                  onCancelItem={handleCancelItem}
                  onConvertOne={handleConvertOne}
                  onConvertAll={handleConvertAll}
                  onClearCompleted={handleClearCompleted}
                  onDownloadAllZip={handleDownloadAllZip}
                  onShareItem={handleShareQueueItem}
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
                  queueStatus={queueStatus}
                />
              ) : null}

              {activeView === 'pdf-studio' ? (
                <PdfStudioView
                  lang={lang}
                  onRecordJob={recordClientConversionJob}
                  effectiveIsOffline={pwa.effectiveIsOffline}
                  isPwaInstalled={pwa.isPwaInstalled}
                  onRequirePwaInstall={() => setPwaModalOpen(true)}
                />
              ) : null}

              {activeView === 'vz-package' ? (
                <VzPackageView
                  lang={lang}
                  onRecordJob={recordClientConversionJob}
                  effectiveIsOffline={pwa.effectiveIsOffline}
                  isPwaInstalled={pwa.isPwaInstalled}
                  onRequirePwaInstall={() => setPwaModalOpen(true)}
                />
              ) : null}

              {activeView === 'jobs' ? (
                <JobsHistoryView
                  lang={lang}
                  jobs={jobs}
                  queueStatus={queueStatus}
                  loading={jobsLoading}
                  onRefresh={async () => {
                    await Promise.all([fetchJobs(), fetchQueueStatus()]);
                  }}
                  onDeleteJob={handleDeleteJob}
                  onShareJob={handleShareServerJob}
                  onDownloadJob={async (job) => {
                    const res = await fetch(`/api/v1/convert/jobs/${encodeURIComponent(job.id)}/download`, {
                      headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
                    });
                    if (!res.ok) return;
                    const blob = await res.blob();
                    const stem = job.inputFileName.replace(/\.[^/.]+$/, '') || 'converted';
                    triggerBlobDownload(blob, `${stem}.${job.targetFormat}`);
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
        auth0Config={resolveVzAuth0Config()}
        onLoginWithAuth0={handleLoginWithAuth0}
        onSignupWithAuth0={handleSignupWithAuth0}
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
    </div>
  );
}
