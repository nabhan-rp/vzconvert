import React, { useMemo, useState } from 'react';
import { Download, Flame, RefreshCw, Search, Share2, ShieldCheck, Trash2 } from 'lucide-react';
import { COPY } from '../data/i18n';
import type { Language, QueueStatusResponse, ServerConversionJob } from '../types/converter';
import { formatBytes } from '../utils/browserMediaEngine';
import { formatEtaLabel } from '../utils/containerPoolScheduler';
import { CloudPoolCapacityPanel } from './CloudPoolCapacityPanel';

interface JobsHistoryViewProps {
  lang: Language;
  jobs: ServerConversionJob[];
  queueStatus: QueueStatusResponse | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onDeleteJob: (id: string) => Promise<void>;
  onShareJob: (jobId: string) => Promise<void>;
  onDownloadJob?: (job: ServerConversionJob) => Promise<void>;
}

export const JobsHistoryView: React.FC<JobsHistoryViewProps> = ({
  lang,
  jobs,
  queueStatus,
  loading,
  onRefresh,
  onDeleteJob,
  onShareJob,
  onDownloadJob,
}) => {
  const t = COPY[lang];
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return jobs.filter((job) => {
      if (sourceFilter !== 'all' && job.sourceApp !== sourceFilter) return false;
      if (statusFilter !== 'all' && job.status !== statusFilter) return false;
      if (!q) return true;
      return (
        job.inputFileName.toLowerCase().includes(q) ||
        job.sourceFormat.toLowerCase().includes(q) ||
        job.targetFormat.toLowerCase().includes(q) ||
        job.id.toLowerCase().includes(q) ||
        (job.notes || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, sourceFilter, statusFilter, searchText]);

  const statusTone: Record<ServerConversionJob['status'], string> = {
    completed: 'text-emerald-700 dark:text-emerald-400',
    offloaded: 'text-amber-700 dark:text-amber-400',
    processing: 'text-[#2563EB] dark:text-blue-400',
    queued: 'text-slate-600 dark:text-slate-400',
    failed: 'text-red-600 dark:text-red-400',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#2563EB] dark:text-blue-400">
            REST API v1 · Retensi Berkas Server Maksimal 3 Jam
          </p>
          <h1 className="font-display font-bold text-2xl text-slate-900 dark:text-slate-100">
            {t.navItems.jobs}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {lang === 'id'
              ? 'Pantau riwayat konversi lokal dan status antrean job dari aplikasi web maupun REST API v1.'
              : 'Track local conversion records and cloud job statuses from the web app and REST API v1.'}
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#13161C] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C212B] self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{lang === 'id' ? 'Muat Ulang' : 'Refresh'}</span>
        </button>
      </div>

      {/* Live 4-Pool Container Capacity Panel */}
      <CloudPoolCapacityPanel lang={lang} queueStatus={queueStatus} />

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={lang === 'id' ? 'Cari nama berkas, job ID, atau format...' : 'Search filename, job ID, or format...'}
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-slate-50 dark:bg-[#0F1218] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter layanan sumber"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="all">{lang === 'id' ? 'Semua Sumber' : 'All Sources'}</option>
            <option value="portal">convert.vz.gay (Portal)</option>
            <option value="vz-desk">desk.vz.gay (VZ Desk)</option>
            <option value="vz-builder">builder.vz.gay (VZ Builder)</option>
            <option value="vz-work">work.vz.gay (VZ Work)</option>
            <option value="vz-files">files.vz.gay (VZ Files)</option>
          </select>

          <select
            aria-label="Filter status job"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="all">{lang === 'id' ? 'Semua Status' : 'All Statuses'}</option>
            <option value="processing">processing</option>
            <option value="queued">queued</option>
            <option value="completed">completed</option>
            <option value="offloaded">offloaded</option>
            <option value="failed">failed</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0F1218] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Berkas & Job ID</th>
                <th className="py-3 px-4">Konversi</th>
                <th className="py-3 px-4">Sumber</th>
                <th className="py-3 px-4">Jalur Tier</th>
                <th className="py-3 px-4 text-right">Ukuran / Durasi</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#232732]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    {lang === 'id'
                      ? 'Belum ada catatan job yang sesuai dengan filter.'
                      : 'No job records match the active filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/70 dark:hover:bg-[#171B23] transition-colors">
                    <td className="py-3 px-4 max-w-[260px]">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {job.inputFileName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {job.id} {job.actorEmail ? `· ${job.actorEmail}` : '· publik'}
                      </div>
                      {job.notes ? (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={job.notes}>
                          {job.notes}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono uppercase whitespace-nowrap text-slate-800 dark:text-slate-200 font-semibold">
                      .{job.sourceFormat} → .{job.targetFormat}
                      {job.ocrEnabled ? (
                        <span className="ml-1.5 text-[10px] font-medium normal-case text-[#2563EB] dark:text-blue-400">
                          · OCR ({job.ocrLanguage || 'ind+eng'})
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {job.sourceApp}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {t.tiers[job.executionTier]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      <div>
                        {formatBytes(job.inputBytes)} → {job.outputBytes !== null ? formatBytes(job.outputBytes) : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {job.durationMs !== null ? `${job.durationMs} ms` : 'async'}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {(() => {
                        const live = queueStatus?.jobs[job.id];
                        const isPriority =
                          live?.priorityTier === 'sso_priority' || job.priorityTier === 'sso_priority';
                        return (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className={`font-mono font-semibold uppercase text-[11px] ${statusTone[job.status]}`}>
                                {job.status}
                              </span>
                              {isPriority && (job.status === 'queued' || job.status === 'processing') ? (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400"
                                  title={lang === 'id' ? 'Jalur Prioritas Galbay SSO' : 'Galbay SSO Priority Lane'}
                                >
                                  <ShieldCheck className="w-3 h-3 shrink-0" />
                                  <span>SSO</span>
                                </span>
                              ) : null}
                            </div>
                            {live && live.status === 'queued' && live.queuePosition !== null ? (
                              <div className="font-mono tabular-nums text-[10px] text-amber-700 dark:text-amber-400">
                                #{live.queuePosition}/{Math.max(1, live.totalWaitingInPool)} · {formatEtaLabel(live.etaSeconds, lang)}
                              </div>
                            ) : live && live.status === 'processing' && live.assignedSlot !== null ? (
                              <div className="inline-flex items-center gap-1 font-mono tabular-nums text-[10px] text-[#2563EB] dark:text-blue-400">
                                <span>Slot #{live.assignedSlot}/{live.maxSlots}</span>
                                {live.usedWarmSlot ? (
                                  <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
                                    <Flame className="w-2.5 h-2.5 shrink-0" />
                                    <span>Warm</span>
                                  </span>
                                ) : null}
                              </div>
                            ) : job.assignedSlot ? (
                              <div className="font-mono tabular-nums text-[10px] text-slate-400">
                                Slot #{job.assignedSlot}
                              </div>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        {job.status === 'completed' && job.executionTier !== 'browser_edge' && onDownloadJob ? (
                          <button
                            type="button"
                            onClick={() => onDownloadJob(job)}
                            aria-label={`Unduh hasil ${job.id}`}
                            title={lang === 'id' ? 'Unduh hasil konversi (retensi 3 jam)' : 'Download converted file (3h retention)'}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:text-emerald-400 dark:hover:bg-emerald-500/10 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                        {job.status === 'completed' && (job.r2OutputKey || job.executionTier !== 'browser_edge') ? (
                          <button
                            type="button"
                            onClick={() => onShareJob(job.id)}
                            aria-label={`Bagikan tautan ${job.id}`}
                            title={lang === 'id' ? 'Bagikan tautan sementara (3 jam)' : 'Share temporary link (3 hours)'}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 dark:hover:text-blue-400 dark:hover:bg-blue-500/10 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onDeleteJob(job.id)}
                          aria-label={`Hapus catatan ${job.id}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
