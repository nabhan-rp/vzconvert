import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { AuthSessionUser, Language } from '../types/converter';
import { isLocalPreviewHostAllowed, type VzAuth0Config } from '../utils/auth0Client';

interface AuthSsoModalProps {
  open: boolean;
  onClose: () => void;
  authUser: AuthSessionUser;
  authError?: string | null;
  auth0Config: VzAuth0Config;
  onLoginWithAuth0: () => Promise<void>;
  onSignupWithAuth0: () => Promise<void>;
  onActivatePreviewSession: () => Promise<void>;
  onActivateAdminPreviewSession?: () => Promise<void>;
  onSignOut: () => void;
  lang: Language;
}

export const AuthSsoModal: React.FC<AuthSsoModalProps> = ({
  open,
  onClose,
  authUser,
  authError,
  auth0Config,
  onLoginWithAuth0,
  onSignupWithAuth0,
  onActivatePreviewSession,
  onActivateAdminPreviewSession,
  onSignOut,
  lang,
}) => {
  const [loading, setLoading] = useState<'login' | 'signup' | 'preview' | 'admin-preview' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setLoading(null);
      setLocalError(null);
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const handlePageShow = () => {
      setLoading(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (authUser.isAuthenticated) {
      setLoading(null);
      setLocalError(null);
    }
  }, [authUser.isAuthenticated]);

  if (!open) return null;

  const isId = lang === 'id';
  const showLocalDevPreview = isLocalPreviewHostAllowed();
  const portalUrl = `https://${auth0Config.domain}`;
  const activeError = localError || authError;

  const runRedirectWithTimeout = async (
    kind: 'login' | 'signup',
    fn: () => Promise<void>
  ) => {
    setLocalError(null);
    setLoading(kind);
    const guardTimer = window.setTimeout(() => {
      setLoading((prev) => (prev === kind ? null : prev));
      setLocalError(
        isId
          ? 'Pengalihan ke accounts.vz.gay memakan waktu terlalu lama. Periksa pemblokir pop-up/konten atau coba klik lagi.'
          : 'Redirecting to accounts.vz.gay took too long. Check content blockers or try clicking again.'
      );
    }, 10000);
    try {
      await fn();
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : isId
            ? 'Gagal mengarahkan ke Galbay SSO.'
            : 'Failed to redirect to Galbay SSO.'
      );
      setLoading(null);
    } finally {
      window.clearTimeout(guardTimer);
    }
  };

  const handleAuth0Login = async () => {
    await runRedirectWithTimeout('login', onLoginWithAuth0);
  };

  const handleAuth0Signup = async () => {
    await runRedirectWithTimeout('signup', onSignupWithAuth0);
  };

  const handlePreviewSignIn = async () => {
    setLocalError(null);
    setLoading('preview');
    try {
      await onActivatePreviewSession();
      onClose();
    } finally {
      setLoading(null);
    }
  };

  const handleAdminPreviewSignIn = async () => {
    if (!onActivateAdminPreviewSession) return;
    setLocalError(null);
    setLoading('admin-preview');
    try {
      await onActivateAdminPreviewSession();
      onClose();
    } finally {
      setLoading(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sso-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="auth-sso-sheet"
        className="w-full sm:max-w-lg max-h-[82dvh] sm:max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white dark:bg-[#13161C] border-t sm:border border-slate-200 dark:border-[#232732] shadow-2xl overflow-hidden"
      >
        {/* Mobile sheet drag indicator */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* Sticky header with standard 40x40px close button */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 sm:py-3.5 border-b border-slate-200 dark:border-[#232732]">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#2563EB] dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="sso-modal-title"
                className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate"
              >
                Galbay SSO · {auth0Config.domain}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isId ? 'Tutup dialog' : 'Close dialog'}
            className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#1C212B] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable sheet body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-3.5">
          {activeError ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 p-3 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {isId ? 'Kendala Masuk Akun' : 'Sign-In Notice'}
                </div>
                <p>{activeError}</p>
              </div>
            </div>
          ) : null}

          {authUser.isAuthenticated ? (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{isId ? 'Sesi Galbay SSO Aktif' : 'Galbay SSO Session Active'}</span>
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-0.5">
                {authUser.name}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                <span className="break-all">{authUser.email}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {authUser.isAdmin
                    ? isId
                      ? 'Operator Ekosistem'
                      : 'Ecosystem Operator'
                    : isId
                      ? 'Anggota Galbay SSO'
                      : 'Galbay SSO Member'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  {isId ? 'Kuota Aktif 4×' : '4× Active Quota'}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {isId
                ? 'Konversi lokal tetap gratis tanpa wajib masuk. Masuk Galbay SSO untuk kuota unggah 4× lebih besar, antrean prioritas, dan sinkronisasi riwayat lintas ekosistem vz.gay.'
                : 'Local browser conversions stay free with no login required. Sign in with Galbay SSO for 4× upload quotas, priority queues, and synced history across vz.gay.'}
            </p>
          )}

          {/* Primary Actions placed prominently above the fold on mobile & PWA */}
          {authUser.isAuthenticated ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
                className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 h-11 sm:h-10 px-4 rounded-lg border border-slate-200 dark:border-[#2A303E] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C212B] cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                <span>{isId ? 'Keluar dari Galbay SSO' : 'Sign Out from Galbay SSO'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={handleAuth0Login}
                  className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 h-11 sm:h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {loading === 'login'
                      ? isId
                        ? 'Mengarahkan...'
                        : 'Redirecting...'
                      : isId
                        ? 'Masuk dengan Galbay SSO'
                        : 'Log In with Galbay SSO'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={handleAuth0Signup}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 sm:h-10 px-4 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#161A22] hover:bg-slate-50 dark:hover:bg-[#1C212B] text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                  <span>{isId ? 'Daftar Akun' : 'Sign Up'}</span>
                </button>
              </div>

              {showLocalDevPreview ? (
                <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={loading !== null}
                    onClick={handlePreviewSignIn}
                    className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0F1218] hover:bg-slate-100 dark:hover:bg-[#1C212B] text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      {loading === 'preview'
                        ? isId
                          ? 'Memverifikasi...'
                          : 'Verifying...'
                        : isId
                          ? 'Pratinjau Anggota SSO (Lokal)'
                          : 'Member SSO Preview (Local)'}
                    </span>
                  </button>

                  {onActivateAdminPreviewSession ? (
                    <button
                      type="button"
                      disabled={loading !== null}
                      onClick={handleAdminPreviewSignIn}
                      className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50/60 dark:bg-blue-500/10 hover:bg-blue-100/70 dark:hover:bg-blue-500/20 text-xs font-medium text-[#2563EB] dark:text-blue-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {loading === 'admin-preview'
                          ? isId
                            ? 'Memverifikasi...'
                            : 'Verifying...'
                          : isId
                            ? 'Pratinjau Operator Admin (Lokal)'
                            : 'Operator Admin Preview (Local)'}
                      </span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {/* Compact benefits box */}
          <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0F1218] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isId ? 'Keuntungan Akun Galbay SSO' : 'Galbay SSO Account Benefits'}
              </span>
              <a
                href={portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>{auth0Config.domain}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
              <li className="tabular-nums">
                {isId
                  ? 'Kuota 4×: hingga 768 MB (video/audio), 256 MB (arsip), 128 MB (gambar/RAW), dan 50 berkas/batch.'
                  : '4× quota: up to 768 MB (video/audio), 256 MB (archives), 128 MB (images/RAW), and 50 files/batch.'}
              </li>
              <li>
                {isId
                  ? 'Antrean prioritas cloud untuk dokumen, PDF OCR 6 bahasa, dan media besar.'
                  : 'Priority cloud queue for documents, 6-language PDF OCR, and large media.'}
              </li>
              <li>
                {isId
                  ? 'Sinkronisasi riwayat konversi dan tautan berbagi lintas ekosistem vz.gay.'
                  : 'Synced conversion history and temporary share links across vz.gay.'}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
