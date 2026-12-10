import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  QrCode,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { Language, ShareLinkRecord } from '../types/converter';
import { formatBytes } from '../utils/browserMediaEngine';
import { formatRemainingCountdown } from '../utils/shareLinkConfig';
import { formatRetentionDurationLabel } from '../utils/retentionPolicy';

interface ShareLinkModalProps {
  open: boolean;
  lang: Language;
  share: ShareLinkRecord | null;
  loading: boolean;
  error: string | null;
  revoking: boolean;
  onClose: () => void;
  onRevoke: (share: ShareLinkRecord) => Promise<void>;
  onOpenSharePage: (token: string) => void;
}

export const ShareLinkModal: React.FC<ShareLinkModalProps> = ({
  open,
  lang,
  share,
  loading,
  error,
  revoking,
  onClose,
  onRevoke,
  onOpenSharePage,
}) => {
  const [linkMode, setLinkMode] = useState<'page' | 'cdn'>('page');
  const [copiedField, setCopiedField] = useState<'url' | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeUrl = share ? (linkMode === 'cdn' ? share.cdnDirectUrl : share.shareUrl) : '';

  useEffect(() => {
    if (!open || !share) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, share]);

  useEffect(() => {
    if (!open || !activeUrl) {
      setQrDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(activeUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, activeUrl]);

  useEffect(() => {
    if (!open) {
      setLinkMode('page');
      setCopiedField(null);
    }
  }, [open]);

  if (!open) return null;

  const countdown = share
    ? formatRemainingCountdown(share.expiresAt, lang, nowMs)
    : null;

  const handleCopy = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopiedField('url');
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const retentionLabel = share
    ? formatRetentionDurationLabel(share.retentionSeconds, lang)
    : lang === 'id'
      ? '1–3 jam'
      : '1–3 hours';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#13161C] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232732] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="share-modal-title"
              className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 truncate"
            >
              {lang === 'id'
                ? `Bagikan Tautan Unduhan (${retentionLabel})`
                : `Share Temporary Download Link (${retentionLabel})`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'id'
                ? `Kirim ke teman atau pindai QR di perangkat lain · otomatis 404 setelah ${retentionLabel}`
                : `Send to a friend or scan QR on another device · automatic 404 after ${retentionLabel}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'id' ? 'Tutup dialog berbagi' : 'Close share dialog'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-[#1E2430] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {lang === 'id'
                    ? 'Mengunggah berkas ke penyimpanan sementara terenkripsi...'
                    : 'Uploading file to encrypted temporary storage...'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Membuat token acak 128-bit & menjadwalkan penghapusan otomatis (1 jam ringan / 3 jam berat).'
                    : 'Generating 128-bit token & scheduling tiered automatic cleanup (1h lightweight / 3h heavy).'}
                </p>
              </div>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-4 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">
                  {lang === 'id' ? 'Gagal membuat tautan berbagi' : 'Failed to create share link'}
                </p>
                <p>{error}</p>
              </div>
            </div>
          ) : share ? (
            <>
              {/* Clean Unboxed File Metadata */}
              <div className="space-y-1 pb-4 border-b border-slate-200 dark:border-[#232732]">
                <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {share.fileName}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>{formatBytes(share.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className={countdown?.expired ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                    <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />
                    {countdown?.text}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{share.cdnDomain}</span>
                </div>
              </div>

              {/* Segmented Link Mode Selector: Share Page vs Direct R2 CDN */}
              <div className="space-y-2.5">
                <div
                  role="tablist"
                  aria-label={lang === 'id' ? 'Jenis tautan berbagi' : 'Share link type'}
                  className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0F1218]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={linkMode === 'page'}
                    onClick={() => setLinkMode('page')}
                    className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      linkMode === 'page'
                        ? 'bg-white dark:bg-[#1C212B] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'id' ? 'Halaman Berbagi (/s)' : 'Share Page (/s)'}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={linkMode === 'cdn'}
                    onClick={() => setLinkMode('cdn')}
                    className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      linkMode === 'cdn'
                        ? 'bg-white dark:bg-[#1C212B] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'id' ? 'Tautan CDN Langsung' : 'Direct CDN Link'}</span>
                  </button>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {linkMode === 'page'
                    ? lang === 'id'
                      ? `Direkomendasikan untuk dikirim ke teman/HP: menampilkan detail file, hitung mundur ${retentionLabel}, tombol unduh, dan langsung menampilkan halaman 404 saat kedaluwarsa atau dicabut.`
                      : `Recommended for friends & phones: shows file details, ${retentionLabel} countdown, download button, and instant 404 page on expiry or revoke.`
                    : lang === 'id'
                      ? `Tautan unduh objek langsung melalui domain CDN khusus (${share.cdnDomain}); otomatis mengembalikan 404 setelah berkas dihapus otomatis dalam ${retentionLabel}.`
                      : `Direct object URL via custom CDN domain (${share.cdnDomain}); automatically returns 404 once deleted after ${retentionLabel}.`}
                </p>

                {/* Copyable URL Field */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={activeUrl}
                    aria-label={lang === 'id' ? 'URL tautan berbagi' : 'Share link URL'}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-slate-50 dark:bg-[#0F1218] font-mono text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedField === 'url' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{lang === 'id' ? 'Tersalin' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{lang === 'id' ? 'Salin' : 'Copy'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* QR Code + Quick Actions Row */}
              <div className="pt-4 border-t border-slate-200 dark:border-[#232732] flex flex-col sm:flex-row items-center gap-4">
                <div className="w-36 h-36 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white p-2 flex items-center justify-center shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={lang === 'id' ? 'Kode QR tautan unduhan' : 'Download link QR code'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QrCode className="w-10 h-10 text-slate-300" />
                  )}
                </div>

                <div className="flex-1 space-y-2.5 text-center sm:text-left">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {lang === 'id'
                      ? 'Pindai QR untuk unduh di HP / perangkat lain'
                      : 'Scan QR to download on phone / another device'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {lang === 'id'
                      ? `Berkas sementara ini otomatis lenyap dari server setelah ${retentionLabel} (atau segera saat Anda klik Hapus & Cabut Link) dan seluruh tautan langsung mengembalikan status 404.`
                      : `This temporary file is wiped automatically after ${retentionLabel} (or instantly when you click Delete & Revoke) and all links return HTTP 404.`}
                  </p>

                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSharePage(share.token);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] hover:bg-slate-50 dark:hover:bg-[#1E2430] text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Pratinjau Halaman /s' : 'Preview /s Page'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={revoking}
                      onClick={() => onRevoke(share)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-red-200 dark:border-red-500/30 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {revoking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>{lang === 'id' ? 'Hapus & Cabut Link' : 'Delete & Revoke'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {lang === 'id'
                    ? 'Hanya diunggah sementara karena Anda memilih Bagikan · Token acak 128-bit tidak diindeks mesin pencari (noindex).'
                    : 'Uploaded temporarily only upon sharing · 128-bit random token excluded from search indexing (noindex).'}
                </span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
