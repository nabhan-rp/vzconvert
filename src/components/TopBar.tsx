import React from 'react';
import { Globe, Menu, Moon, Sun, UserCheck, UserRound } from 'lucide-react';
import { COPY } from '../data/i18n';
import type { AppView, AuthSessionUser, Language, ThemeMode } from '../types/converter';

interface TopBarProps {
  activeView: AppView;
  lang: Language;
  onToggleLang: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  authUser: AuthSessionUser;
  onOpenAuthModal: () => void;
  onOpenMobileSidebar: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  authUser,
  onOpenAuthModal,
  onOpenMobileSidebar,
}) => {
  const t = COPY[lang];

  const viewTitleMap: Record<AppView, string> = {
    converter: t.navItems.converter,
    'pdf-studio': t.navItems.pdfStudio,
    'vz-package': t.navItems.vzPackage,
    jobs: t.navItems.jobs,
    ecosystem: t.navItems.ecosystem,
    legal: t.navItems.legal,
  };

  return (
    <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-[#13161C]/90 backdrop-blur-sm border-b border-slate-200 dark:border-[#232732] px-4 lg:px-6 flex items-center justify-between gap-3">
      {/* Left: Mobile menu toggle + Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Buka menu navigasi"
          className="lg:hidden p-2 -ml-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-[#1C212B] shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap shrink-0">
            convert.vz.gay
          </span>
          <span className="text-slate-300 dark:text-slate-600 hidden sm:inline shrink-0">/</span>
          <span className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
            {viewTitleMap[activeView]}
          </span>
        </div>
      </div>

      {/* Right: Compact single-line utility actions */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleLang}
          aria-label={lang === 'id' ? 'Switch language to English' : 'Ganti bahasa ke Indonesia'}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222834] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          <span className="font-mono uppercase">{lang}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222834] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span className="hidden sm:inline">{t.topBar.light}</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 shrink-0 text-slate-600" />
              <span className="hidden sm:inline">{t.topBar.dark}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenAuthModal}
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            authUser.isAuthenticated
              ? 'border-blue-200 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
              : 'border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222834]'
          }`}
        >
          {authUser.isAuthenticated ? (
            <UserCheck className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <UserRound className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          )}
          <span className={authUser.isAuthenticated ? 'max-w-[110px] sm:max-w-[140px] truncate' : 'hidden sm:inline max-w-[130px] truncate'}>
            {authUser.isAuthenticated ? authUser.email : t.topBar.ssoAccount}
          </span>
        </button>
      </div>
    </header>
  );
};
