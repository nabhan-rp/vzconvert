/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthSsoModal } from './components/AuthSsoModal';
import { BrandFooter } from './components/BrandFooter';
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
  Language,
  ServerConversionJob,
  ShareLinkRecord,
  SystemCapabilitiesResponse,
  ThemeMode,
} from './types/converter';
import {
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
  resolveVzAuth0Config,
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

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('vz_theme');
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('converter');
  const [lang, setLang] = useState<Language>('id');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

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

  // Sync dark mode class & vz_theme localStorage (shared preference key across desk.vz.gay & builder.vz.gay)
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('vz_theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  // Reset scroll to top on view switch so users always land at the page header
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeView]);

  // Detect dynamic SEO format-pair path (e.g. /docx-ke-pdf) and browser history changes for /s/:token
  useEffect(() => {
    const syncRoute = () => {
      const shareTok = extractShareTokenFromPath(window.location.pathname);
      setActiveShareRouteToken(shareTok);
      if (!shareTok) {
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

  useEffect(() => {
    fetchCapabilities();
    fetchJobs();
  }, [fetchCapabilities, fetchJobs]);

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
              headers: { Authorization: `Bearer ${res.accessToken}` },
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
      headers: { Authorization: `Bearer ${token}` },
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
    if (wasRealAuth0) {
      logoutFromAuth0().catch(() => {
        // Ignore if offline or preview origin
      });
    }
  }, [authUser.authMethod]);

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
          progress: 0,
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

  const handleRemoveItem = useCallback((id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleClearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((item) => item.status !== 'completed' && item.status !== 'offloaded'));
  }, []);

  const handleConvertOne = useCallback(
    async (id: string) => {
      const targetItem = queue.find((item) => item.id === id);
      if (!targetItem) return;

      setQueue((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'converting', progress: 35, error: undefined } : item
        )
      );

      const tier = resolveExecutionTier(
        targetItem.sourceExt,
        targetItem.targetExt,
        targetItem.file.size,
        Boolean(targetItem.options.ocrEnabled)
      );
      if (tier === 'azure_media_worker' || tier === 'cf_container' || tier === 'cf_niche_container') {
        try {
          const res = await fetch('/api/v1/convert/jobs', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-VZ-Source-App': 'portal',
              ...(authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {}),
            },
            body: JSON.stringify({
              sourceApp: 'portal',
              inputFileName: targetItem.file.name,
              sourceFormat: targetItem.sourceExt,
              targetFormat: targetItem.targetExt,
              inputBytes: targetItem.file.size,
              ocrEnabled: Boolean(targetItem.options.ocrEnabled),
              ocrLanguage: targetItem.options.ocrLanguage || 'ind+eng',
            }),
          });
          const data = (await res.json()) as { job?: ServerConversionJob; error?: string };
          if (!res.ok || !data.job) {
            throw new Error(data.error || 'Gagal mengirim job ke antrean cloud.');
          }
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, status: 'offloaded', progress: 100, remoteJobId: data.job!.id }
                : item
            )
          );
          await fetchJobs();
        } catch (err) {
          setQueue((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: 'error',
                    progress: 0,
                    error: err instanceof Error ? err.message : 'Gagal mengirim job cloud.',
                  }
                : item
            )
          );
        }
        return;
      }

      try {
        const result = await executeClientConversion(
          targetItem.file,
          targetItem.sourceExt,
          targetItem.targetExt,
          targetItem.options
        );
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, status: 'completed', progress: 100, result } : item
          )
        );
        await recordClientConversionJob({
          inputFileName: targetItem.file.name,
          sourceFormat: targetItem.sourceExt,
          targetFormat: targetItem.targetExt,
          inputBytes: targetItem.file.size,
          outputBytes: result.outputBytes,
          durationMs: result.durationMs,
        });
      } catch (err) {
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: 'error',
                  progress: 0,
                  error: err instanceof Error ? err.message : 'Konversi gagal dijalankan.',
                }
              : item
          )
        );
      }
    },
    [queue, authBearerToken, fetchJobs, recordClientConversionJob]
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

  const handleSelectMainView = useCallback(
    (view: AppView) => {
      if (activeShareRouteToken) {
        if (typeof window !== 'undefined' && window.location.pathname !== '/') {
          window.history.pushState({}, '', '/');
        }
        setActiveShareRouteToken(null);
      }
      setActiveView(view);
    },
    [activeShareRouteToken]
  );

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

      try {
        const res = await fetch('/api/v1/shares', {
          method: 'POST',
          headers: {
            'Content-Type': targetItem.result.outputMime || 'application/octet-stream',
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
          throw new Error(data.error || 'Gagal mengunggah berkas untuk tautan berbagi.');
        }
        setShareModalRecord(data.share);
        setQueue((prev) =>
          prev.map((q) => (q.id === id ? { ...q, shareLink: data.share } : q))
        );
      } catch (err) {
        setShareModalError(
          err instanceof Error ? err.message : 'Gagal membuat tautan berbagi sementara.'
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
          headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : undefined,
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
        />

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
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
                />
              ) : null}

              {activeView === 'pdf-studio' ? (
                <PdfStudioView lang={lang} onRecordJob={recordClientConversionJob} />
              ) : null}

              {activeView === 'vz-package' ? (
                <VzPackageView lang={lang} onRecordJob={recordClientConversionJob} />
              ) : null}

              {activeView === 'jobs' ? (
                <JobsHistoryView
                  lang={lang}
                  jobs={jobs}
                  loading={jobsLoading}
                  onRefresh={fetchJobs}
                  onDeleteJob={handleDeleteJob}
                  onShareJob={handleShareServerJob}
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

              {activeView === 'legal' ? <LegalAndReleaseView lang={lang} /> : null}
            </>
          )}
        </main>

        <BrandFooter lang={lang} onSelectView={handleSelectMainView} />
      </div>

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
