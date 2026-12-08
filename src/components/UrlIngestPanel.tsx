import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Link2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Language } from '../types/converter';
import {
  parseAndValidateUrlBatch,
  type ParsedBatchUrlEntry,
} from '../utils/remoteUrlIngestion';
import { resolveQuotaPolicy } from '../utils/quotaConfig';

export interface UrlIngestPanelProps {
  lang: Language;
  mode: 'converter_batch' | 'pdf_studio' | 'vz_package';
  isAuthenticated: boolean;
  existingQueueCount?: number;
  targetFormat?: string;
  onOpenAuthModal?: () => void;
  onSubmitBatchUrls?: (urls: string[]) => Promise<void>;
  onSubmitSingleUrl?: (url: string) => Promise<void>;
  onClose?: () => void;
}

export const UrlIngestPanel: React.FC<UrlIngestPanelProps> = ({
  lang,
  mode,
  isAuthenticated,
  existingQueueCount = 0,
  targetFormat = 'pdf',
  onOpenAuthModal,
  onSubmitBatchUrls,
  onSubmitSingleUrl,
  onClose,
}) => {
  const isId = lang === 'id';
  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  const quotaPolicy = useMemo(() => resolveQuotaPolicy(), []);
  const batchCheck = useMemo(
    () =>
      parseAndValidateUrlBatch({
        rawMultilineText: rawText,
        existingQueueCount: mode === 'converter_batch' ? existingQueueCount : 0,
        isAuthenticated,
        quotaPolicy,
      }),
    [rawText, existingQueueCount, mode, isAuthenticated, quotaPolicy]
  );

  const validEntries = useMemo(
    () =>
      batchCheck.entries.filter(
        (e) => e.safety.valid && (!e.extensionCheck || e.extensionCheck.allowed)
      ),
    [batchCheck.entries]
  );

  const invalidEntries = useMemo(
    () =>
      batchCheck.entries.filter(
        (e) => !e.safety.valid || (e.extensionCheck && !e.extensionCheck.allowed)
      ),
    [batchCheck.entries]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    if (batchCheck.entries.length === 0) {
      setLocalError(
        isId
          ? 'Tempelkan minimal 1 tautan URL berkas terlebih dahulu.'
          : 'Please paste at least 1 file URL first.'
      );
      return;
    }

    if (!batchCheck.allowed) {
      setLocalError(
        (isId ? batchCheck.reasonId : batchCheck.reasonEn) ||
          (isId ? 'Melebihi batas kuota URL.' : 'URL quota limit exceeded.')
      );
      return;
    }

    if (validEntries.length === 0) {
      const firstErr = invalidEntries[0];
      setLocalError(
        firstErr?.extensionCheck?.reasonId ||
          firstErr?.safety.reasonId ||
          (isId
            ? 'Semua tautan yang dimasukkan tidak valid atau menggunakan ekstensi yang dilarang.'
            : 'All entered links are invalid or use blocked extensions.')
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'converter_batch' && onSubmitBatchUrls) {
        await onSubmitBatchUrls(batchCheck.entries.map((entry) => entry.rawUrl));
        setRawText('');
        setLocalSuccess(
          isId
            ? `${validEntries.length} tautan dikirim ke server (0 B kuota unduhan perangkat terpakai).`
            : `${validEntries.length} link(s) dispatched to server (0 B client download bandwidth used).`
        );
      } else if (onSubmitSingleUrl) {
        for (const entry of validEntries) {
          await onSubmitSingleUrl(entry.rawUrl);
        }
        setRawText('');
        setLocalSuccess(
          isId
            ? 'Berkas dari tautan berhasil diverifikasi & dimuat oleh server.'
            : 'File from link verified and loaded by server.'
        );
      }
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : isId
            ? 'Gagal memproses tautan di server.'
            : 'Failed to process link on server.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderEntryStatus = (entry: ParsedBatchUrlEntry) => {
    if (!entry.safety.valid) {
      return (
        <span className="text-red-600 dark:text-red-400">
          {isId ? entry.safety.reasonId : entry.safety.reasonEn}
        </span>
      );
    }
    if (entry.extensionCheck && !entry.extensionCheck.allowed) {
      return (
        <span className="text-red-600 dark:text-red-400">
          {isId ? entry.extensionCheck.reasonId : entry.extensionCheck.reasonEn}
        </span>
      );
    }
    const providerLabel = entry.resolved?.providerLabel || 'URL';
    const extLabel = entry.resolved?.inferredExtension
      ? `.${entry.resolved.inferredExtension.toUpperCase()}`
      : isId
        ? 'Deteksi Server'
        : 'Server Auto-Detect';
    const dlpTag = entry.resolved?.requiresVzDeskDlpCheck
      ? isId
        ? ' · Cek 4-Matriks DLP VZ Desk'
        : ' · VZ Desk 4-Matrix DLP Check'
      : '';
    return (
      <span className="text-slate-600 dark:text-slate-300">
        {providerLabel} · <strong className="font-mono">{extLabel}</strong>
        {dlpTag}
      </span>
    );
  };

  return (
    <div
      data-testid={`url-ingest-panel-${mode}`}
      className="mt-4 rounded-xl border border-slate-200 dark:border-[#262C39] bg-slate-50/90 dark:bg-[#0F1218] p-4 sm:p-5 text-left space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Globe className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
            <span>
              {mode === 'converter_batch'
                ? isId
                  ? 'Konversi dari Tautan URL (Penarikan Langsung Server-ke-R2 · 0 Byte Kuota Klien)'
                  : 'Convert from URL Links (Direct Server-to-R2 Pull · 0 Byte Client Quota)'
                : mode === 'pdf_studio'
                  ? isId
                    ? 'Muat PDF / Gambar dari Tautan URL via Server'
                    : 'Load PDF / Image from URL Link via Server'
                  : isId
                    ? 'Inspeksi Paket .vz* / Arsip dari Tautan URL (Mendukung 17 Subdomain VZ Desk)'
                    : 'Inspect .vz* Package / Archive from URL Link (Supports 17 VZ Desk Subdomains)'}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            {isId
              ? 'Mendukung seluruh 286 format input resmi (mengecualikan .exe, .php, .sh, .bat & kode berbahaya). Otomatis mengenali VZ Desk (desk.vz.gay/s/$slug & 17 subdomain aplikasi dengan verifikasi 4-matriks izin privasi), VZ Files (files.vz.gay), Google Drive/Docs, Dropbox, OneDrive, Box, GitHub, GitLab, Nextcloud self-hosted, pCloud, dan Yandex Disk.'
              : 'Supports all 286 official input formats (strictly blocking .exe, .php, .sh, .bat & malicious payloads). Auto-resolves VZ Desk (desk.vz.gay/s/$slug & 17 app subdomains with 4-matrix DLP verification), VZ Files (files.vz.gay), Google Drive/Docs, Dropbox, OneDrive, Box, GitHub, GitLab, self-hosted Nextcloud, pCloud, and Yandex Disk.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
            {batchCheck.requestedUrlCount} / {batchCheck.remainingSlots}{' '}
            {isId ? 'slot URL tersedia' : 'URL slots available'} (
            {isAuthenticated
              ? `SSO Maks ${batchCheck.maxBatchAllowed}`
              : isId
                ? `Publik Maks ${batchCheck.maxBatchAllowed}`
                : `Guest Max ${batchCheck.maxBatchAllowed}`}
            )
          </span>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={isId ? 'Tutup panel tautan URL' : 'Close URL link panel'}
              className="p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-[#1C212B] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label
            htmlFor={`url-ingest-textarea-${mode}`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {mode === 'converter_batch'
              ? isId
                ? 'Tempelkan satu atau beberapa URL (satu tautan per baris):'
                : 'Paste one or multiple URLs (one link per line):'
              : isId
                ? 'Tempelkan tautan URL berkas:'
                : 'Paste file URL link:'}
          </label>
          <textarea
            id={`url-ingest-textarea-${mode}`}
            rows={mode === 'converter_batch' ? 3 : 2}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setLocalError(null);
              setLocalSuccess(null);
            }}
            placeholder={
              mode === 'vz_package'
                ? 'https://docs.vz.gay/s/contoh-dokumen\nhttps://desk.vz.gay/s/laporan-keuangan\nhttps://files.vz.gay/?f=hash123'
                : mode === 'pdf_studio'
                  ? 'https://drive.google.com/file/d/.../view\nhttps://cloud.domain-anda.id/s/token123\nhttps://files.vz.gay/api/assets/dokumen.pdf'
                  : 'https://docs.vz.gay/s/proposal-2026\nhttps://files.vz.gay/?f=abc123xyz\nhttps://drive.google.com/file/d/.../view\nhttps://github.com/org/repo/blob/main/README.md'
            }
            className="w-full rounded-lg border border-slate-300 dark:border-[#2A303E] bg-white dark:bg-[#141821] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
          />
        </div>

        {/* Live Per-URL Resolution & Security Preview */}
        {batchCheck.entries.length > 0 ? (
          <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#141821] px-3 py-2 space-y-1.5 max-h-40 overflow-y-auto">
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
              <span>
                {isId
                  ? `Pratinjau Deteksi Penyedia & Keamanan (${validEntries.length} valid · ${invalidEntries.length} ditolak)`
                  : `Provider & Security Detection Preview (${validEntries.length} valid · ${invalidEntries.length} rejected)`}
              </span>
              {!batchCheck.allowed ? (
                <span className="text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                  {isId ? 'Melebihi Kuota Antrean' : 'Exceeds Queue Quota'}
                </span>
              ) : null}
            </div>
            <ul className="space-y-1 text-[11px] font-mono">
              {batchCheck.entries.slice(0, 12).map((entry) => (
                <li
                  key={`${entry.lineNumber}-${entry.rawUrl}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-t border-slate-100 dark:border-[#1E232E] pt-1 first:border-t-0 first:pt-0"
                >
                  <span className="truncate max-w-md text-slate-800 dark:text-slate-200">
                    #{entry.lineNumber} {entry.rawUrl}
                  </span>
                  <span className="font-sans text-[11px] shrink-0">{renderEntryStatus(entry)}</span>
                </li>
              ))}
              {batchCheck.entries.length > 12 ? (
                <li className="text-slate-500 dark:text-slate-400 pt-1">
                  +{batchCheck.entries.length - 12}{' '}
                  {isId ? 'tautan lainnya dalam batch ini' : 'more links in this batch'}
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}

        {localError ? (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50/90 dark:bg-red-500/10 px-3 py-2 text-xs text-red-800 dark:text-red-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        ) : null}

        {localSuccess ? (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/90 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>{localSuccess}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {isId
              ? 'Server-to-R2 Stream ($0 Ingress) · Proteksi SSRF & Magic-Byte Aktif'
              : 'Server-to-R2 Stream ($0 Ingress) · SSRF & Magic-Byte Guard Active'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isAuthenticated && onOpenAuthModal ? (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2A303E] bg-white dark:bg-[#181C24] hover:bg-slate-100 dark:hover:bg-[#1E2430] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                <span>{isId ? 'SSO 50 URL & 4× MB' : 'SSO 50 URLs & 4× MB'}</span>
              </button>
            ) : null}

            <button
              type="submit"
              disabled={submitting || batchCheck.entries.length === 0}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span>
                {mode === 'converter_batch'
                  ? isId
                    ? `Proses Tautan di Server (→ .${targetFormat.toUpperCase()})`
                    : `Process Links on Server (→ .${targetFormat.toUpperCase()})`
                  : mode === 'pdf_studio'
                    ? isId
                      ? 'Ambil ke PDF Studio via Server'
                      : 'Pull into PDF Studio via Server'
                    : isId
                      ? 'Inspeksi Paket dari Tautan via Server'
                      : 'Inspect Package from Link via Server'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
