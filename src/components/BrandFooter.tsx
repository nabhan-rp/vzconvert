import React from 'react';
import { ExternalLink } from 'lucide-react';
import { APP_VERSION, COPY, ECOSYSTEM_LINKS, LEGAL_CONTACTS } from '../data/i18n';
import type { AppView, Language } from '../types/converter';

interface BrandFooterProps {
  lang: Language;
  onSelectView: (view: AppView) => void;
}

export const BrandFooter: React.FC<BrandFooterProps> = ({ lang, onSelectView }) => {
  const t = COPY[lang];

  return (
    <footer className="mt-12 border-t border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          {/* Brand & Operator */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-white font-display font-bold text-xs">
                VZ
              </div>
              <span className="font-display font-bold text-slate-900 dark:text-slate-100">
                VZ Convert
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                convert.vz.gay · {APP_VERSION}
              </span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.footer.tagline}
            </p>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.footer.operator}
            </p>
          </div>

          {/* Ecosystem Links */}
          <div className="md:col-span-3 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.footer.ecosystemHeading}
            </h3>
            <ul className="space-y-1.5 text-sm">
              {ECOSYSTEM_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-slate-600 hover:text-[#2563EB] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
                  >
                    <span className="font-mono text-xs">{item.label}</span>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span className="text-xs">{item.desc[lang]}</span>
                    <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Infrastructure */}
          <div className="md:col-span-4 space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.footer.legalHeading}
              </h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => onSelectView('legal')}
                  className="text-slate-600 hover:text-[#2563EB] dark:text-slate-400 dark:hover:text-blue-400 underline-offset-2 hover:underline cursor-pointer"
                >
                  {lang === 'id' ? 'Syarat & Privasi (UU PDP)' : 'Terms & Privacy (UU PDP)'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectView('legal')}
                  className="text-slate-600 hover:text-[#2563EB] dark:text-slate-400 dark:hover:text-blue-400 underline-offset-2 hover:underline cursor-pointer"
                >
                  {lang === 'id' ? 'Lapor Abuse / DMCA' : 'Report Abuse / DMCA'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectView('ecosystem')}
                  className="text-slate-600 hover:text-[#2563EB] dark:text-slate-400 dark:hover:text-blue-400 underline-offset-2 hover:underline cursor-pointer"
                >
                  {lang === 'id' ? 'Dokumentasi API v1' : 'API v1 Docs'}
                </button>
              </div>
              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {LEGAL_CONTACTS.abuse} · {LEGAL_CONTACTS.legal} · {LEGAL_CONTACTS.privacy}
              </p>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#1E232E]">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.footer.infraHeading}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {lang === 'id'
                  ? 'Enkripsi TLS 1.3 · Pemrosesan Lokal & Cloud Terisolasi · Auto-Hapus 3 Jam · Autentikasi Galbay SSO (accounts.vz.gay)'
                  : 'TLS 1.3 Encryption · Isolated Local & Cloud Processing · 3-Hour Auto-Delete · Galbay SSO (accounts.vz.gay)'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 pt-5 border-t border-slate-200 dark:border-[#232732] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <p>{t.footer.compliance}</p>
          <p className="font-mono text-[11px]">
            Zero Permanent File Retention · Auto-Hapus Server 3 Jam
          </p>
        </div>
      </div>
    </footer>
  );
};
