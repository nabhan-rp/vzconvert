import React, { useState } from 'react';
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
import type { VzAuth0Config } from '../utils/auth0Client';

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

  if (!open) return null;

  const handleAuth0Login = async () => {
    setLoading('login');
    try {
      await onLoginWithAuth0();
    } finally {
      setLoading(null);
    }
  };

  const handleAuth0Signup = async () => {
    setLoading('signup');
    try {
      await onSignupWithAuth0();
    } finally {
      setLoading(null);
    }
  };

  const handlePreviewSignIn = async () => {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sso-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#232732]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#2563EB] dark:text-blue-400" />
            <h2 id="sso-modal-title" className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
              Galbay SSO · {auth0Config.domain}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#1C212B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {authError ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 p-3.5 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {lang === 'id' ? 'Kendala Otorisasi Auth0' : 'Auth0 Authorization Notice'}
                </div>
                <p>{authError}</p>
              </div>
            </div>
          ) : null}

          {authUser.isAuthenticated ? (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{lang === 'id' ? 'Sesi Galbay SSO Aktif' : 'Galbay SSO Session Active'}</span>
              </div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {authUser.name}
              </p>
              <p className="font-mono text-xs text-slate-600 dark:text-slate-400">
                {authUser.email} · role: {authUser.role || (authUser.isAdmin ? 'admin' : 'member')} · method: {authUser.authMethod}
              </p>
              <pre className="mt-2 p-2.5 rounded-md bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                {JSON.stringify(
                  {
                    sub: authUser.sub || 'galbay|user',
                    email: authUser.email,
                    name: authUser.name,
                    role: authUser.role || (authUser.isAdmin ? 'admin' : 'member'),
                    isAdmin: Boolean(authUser.isAdmin),
                    provider: authUser.provider,
                    issuer: `https://${auth0Config.domain}/`,
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          ) : (
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                {lang === 'id'
                  ? 'Seluruh fitur konverter lokal browser di convert.vz.gay dapat digunakan langsung dalam Mode Publik tanpa login.'
                  : 'All local browser conversion tools on convert.vz.gay work immediately in Public Mode with no login wall.'}
              </p>
              <p>
                {lang === 'id'
                  ? 'Masuk menggunakan Galbay SSO (@auth0/auth0-spa-js · RS256 JWKS di accounts.vz.gay) untuk menyinkronkan riwayat job ekosistem (VZ Desk, VZ Builder, VZ Work) dan akses bucket R2 bersama.'
                  : 'Sign in with Galbay SSO (@auth0/auth0-spa-js · RS256 JWKS at accounts.vz.gay) to link ecosystem job history (VZ Desk, VZ Builder, VZ Work) and shared R2 bucket exports.'}
              </p>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0F1218] p-3.5 text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
            <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
              <span>{lang === 'id' ? 'Konfigurasi Auth0 SPA (Galbay SSO)' : 'Auth0 SPA Configuration (Galbay SSO)'}</span>
              <span className="font-mono text-[11px] text-[#2563EB] dark:text-blue-400">SPA · OIDC PKCE</span>
            </div>
            <div className="grid grid-cols-1 gap-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
              <div>
                <span className="text-slate-500">Domain:</span> {auth0Config.domain}
              </div>
              <div>
                <span className="text-slate-500">Client ID:</span> {auth0Config.clientId}
              </div>
              <div>
                <span className="text-slate-500">Callback / Origin:</span> {auth0Config.canonicalOrigin}/
              </div>
            </div>
          </div>

          {authUser.isAuthenticated ? (
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 dark:border-[#2A303E] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C212B] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{lang === 'id' ? 'Keluar dari Galbay SSO' : 'Sign Out from Galbay SSO'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={handleAuth0Login}
                  className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {loading === 'login'
                      ? lang === 'id'
                        ? 'Mengarahkan ke Auth0...'
                        : 'Redirecting to Auth0...'
                      : lang === 'id'
                        ? 'Masuk dengan Galbay SSO'
                        : 'Log In with Galbay SSO'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={handleAuth0Signup}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#161A22] hover:bg-slate-50 dark:hover:bg-[#1C212B] text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                  <span>{lang === 'id' ? 'Daftar Akun' : 'Sign Up'}</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={handlePreviewSignIn}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0F1218] hover:bg-slate-100 dark:hover:bg-[#1C212B] text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {loading === 'preview'
                      ? lang === 'id'
                        ? 'Memverifikasi...'
                        : 'Verifying...'
                      : lang === 'id'
                        ? 'Pratinjau Anggota SSO (Lokal)'
                        : 'Member SSO Preview (Local)'}
                  </span>
                </button>

                {onActivateAdminPreviewSession && !import.meta.env.PROD ? (
                  <button
                    type="button"
                    disabled={loading !== null}
                    onClick={handleAdminPreviewSignIn}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50/60 dark:bg-blue-500/10 hover:bg-blue-100/70 dark:hover:bg-blue-500/20 text-xs font-medium text-[#2563EB] dark:text-blue-300 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {loading === 'admin-preview'
                        ? lang === 'id'
                          ? 'Memverifikasi...'
                          : 'Verifying...'
                        : lang === 'id'
                          ? 'Pratinjau Operator Admin (Lokal)'
                          : 'Operator Admin Preview (Local)'}
                    </span>
                  </button>
                ) : null}

                <a
                  href={`https://${auth0Config.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[#232732] text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#1C212B]"
                >
                  <span>{auth0Config.domain}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
