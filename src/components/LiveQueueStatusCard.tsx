import React, { useEffect, useState } from 'react';
import { Clock, Cpu, Flame, ShieldCheck, Users } from 'lucide-react';
import type {
  ContainerPoolSnapshot,
  JobQueueTelemetry,
  Language,
} from '../types/converter';
import { CONTAINER_POOL_CONFIGS, formatEtaLabel } from '../utils/containerPoolScheduler';

interface LiveQueueStatusCardProps {
  lang: Language;
  telemetry?: JobQueueTelemetry;
  poolSnapshot?: ContainerPoolSnapshot;
  isAuthenticated: boolean;
  onOpenAuthModal: () => void;
}

export const LiveQueueStatusCard: React.FC<LiveQueueStatusCardProps> = ({
  lang,
  telemetry,
  poolSnapshot,
  isAuthenticated,
  onOpenAuthModal,
}) => {
  // Smooth 1-second local countdown synchronized whenever fresh server telemetry arrives
  const [displayEtaSec, setDisplayEtaSec] = useState<number>(telemetry?.etaSeconds ?? 0);

  useEffect(() => {
    setDisplayEtaSec(telemetry?.etaSeconds ?? 0);
  }, [telemetry?.etaSeconds, telemetry?.updatedAt]);

  useEffect(() => {
    if (!telemetry || telemetry.status === 'completed' || telemetry.status === 'failed') return;
    if (displayEtaSec <= 0) return;
    const timer = window.setInterval(() => {
      setDisplayEtaSec((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [telemetry, displayEtaSec]);

  if (!telemetry) {
    return (
      <div
        data-testid="live-queue-status-card"
        className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50/80 dark:bg-[#0F1218] p-3.5 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2"
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <Clock className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
          <span>
            {lang === 'id'
              ? 'Mengunggah berkas & memeriksa ketersediaan slot container...'
              : 'Uploading file & checking container slot availability...'}
          </span>
        </span>
        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
          {lang === 'id' ? 'Sinkronisasi' : 'Syncing'}
        </span>
      </div>
    );
  }

  const poolCfg = CONTAINER_POOL_CONFIGS[telemetry.poolKey];
  const isQueued = telemetry.status === 'queued';
  const isProcessing = telemetry.status === 'processing';
  const maxSlots = poolSnapshot?.maxSlots ?? telemetry.maxSlots ?? poolCfg.maxSlots;
  const busySlots = poolSnapshot?.busySlots ?? telemetry.busySlots;
  const warmIdleSlots = poolSnapshot?.warmIdleSlots ?? telemetry.warmIdleSlots;
  const slots = poolSnapshot?.slots;
  const isSsoPriority = telemetry.priorityTier === 'sso_priority' || isAuthenticated;

  return (
    <div
      data-testid="live-queue-status-card"
      data-queue-state={telemetry.status}
      data-pool-key={telemetry.poolKey}
      className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50/80 dark:bg-[#0F1218] p-3.5 space-y-2.5"
    >
      {/* Top Row: Queue Position / Active Slot + Live ETA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          {isQueued ? (
            <>
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                {lang === 'id'
                  ? `Antrean #${telemetry.queuePosition ?? 1} dari ${Math.max(1, telemetry.totalWaitingInPool)}`
                  : `Queue #${telemetry.queuePosition ?? 1} of ${Math.max(1, telemetry.totalWaitingInPool)}`}
              </span>
            </>
          ) : isProcessing ? (
            <>
              <Cpu className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
              <span className="font-mono tabular-nums text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                {lang === 'id'
                  ? `Sedang Diproses · Slot #${telemetry.assignedSlot ?? 1} dari ${maxSlots}`
                  : `Processing · Slot #${telemetry.assignedSlot ?? 1} of ${maxSlots}`}
              </span>
              {telemetry.usedWarmSlot ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <Flame className="w-3 h-3 shrink-0" />
                  <span>Warm Reuse</span>
                </span>
              ) : null}
            </>
          ) : null}

          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
            {poolCfg.label[lang]}
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
            ({poolCfg.instanceType})
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {lang === 'id' ? 'Estimasi:' : 'ETA:'}
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {formatEtaLabel(displayEtaSec, lang)}
          </span>
        </div>
      </div>

      {/* Middle Row: Segmented Multi-Slot Occupancy Meter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div
          className="flex-1 grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${maxSlots}, minmax(0, 1fr))` }}
          aria-label={
            lang === 'id'
              ? `Okupansi slot container ${busySlots} dari ${maxSlots}`
              : `Container slot occupancy ${busySlots} of ${maxSlots}`
          }
        >
          {Array.from({ length: maxSlots }).map((_, idx) => {
            const slotNum = idx + 1;
            const slotMeta = slots?.[idx];
            const state =
              slotMeta?.state ??
              (idx < busySlots
                ? 'busy'
                : idx < busySlots + warmIdleSlots
                  ? 'idle_warm'
                  : 'idle_cold');
            const isAssignedToMe = isProcessing && telemetry.assignedSlot === slotNum;
            const barColor =
              state === 'busy'
                ? 'bg-[#2563EB] dark:bg-blue-500'
                : state === 'idle_warm'
                  ? 'bg-emerald-500/80 dark:bg-emerald-400/80'
                  : 'bg-slate-200 dark:bg-[#232732]';
            const stateLabel =
              state === 'busy'
                ? lang === 'id'
                  ? 'Aktif'
                  : 'Busy'
                : state === 'idle_warm'
                  ? lang === 'id'
                    ? 'Warm Standby'
                    : 'Warm Standby'
                  : lang === 'id'
                    ? 'Tidur (Cold)'
                    : 'Cold Idle';

            return (
              <div
                key={slotNum}
                title={`Slot #${slotNum} · ${stateLabel}${isAssignedToMe ? (lang === 'id' ? ' (Job Anda)' : ' (Your Job)') : ''}`}
                className="space-y-1"
              >
                <div
                  className={`h-1.5 rounded-sm transition-colors ${barColor} ${
                    isAssignedToMe ? 'ring-1 ring-offset-1 ring-[#2563EB] dark:ring-blue-400 dark:ring-offset-[#0F1218]' : ''
                  }`}
                />
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span className={isAssignedToMe ? 'font-semibold text-[#2563EB] dark:text-blue-400' : ''}>
                    #{slotNum}
                  </span>
                  <span className="truncate">{stateLabel}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="shrink-0 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 sm:text-right">
          <div>
            {lang === 'id'
              ? `${busySlots}/${maxSlots} slot aktif`
              : `${busySlots}/${maxSlots} slots active`}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {warmIdleSlots > 0
              ? lang === 'id'
                ? `${warmIdleSlots} warm siap pakai`
                : `${warmIdleSlots} warm ready`
              : lang === 'id'
                ? `Scale-to-zero ${poolCfg.sleepAfterSec} dtk`
                : `Scale-to-zero ${poolCfg.sleepAfterSec}s`}
          </div>
        </div>
      </div>

      {/* Footer Row: Priority Lane & Queue Behavior Explanation */}
      <div className="pt-2 border-t border-slate-200/80 dark:border-[#1E2330] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {isSsoPriority ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {lang === 'id'
                  ? 'Jalur Prioritas Galbay SSO aktif'
                  : 'Galbay SSO Priority Lane active'}
              </span>
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {lang === 'id' ? 'Antrean Reguler (Publik)' : 'Standard Queue (Public)'}
                </span>
              </span>
              {telemetry.agingBoosted ? (
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  · {lang === 'id' ? 'Anti-starvation aktif (>90 dtk)' : 'Anti-starvation boost (>90s)'}
                </span>
              ) : null}
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="font-medium text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
              >
                {lang === 'id'
                  ? 'Login Galbay SSO untuk Jalur Prioritas'
                  : 'Sign in with Galbay SSO for Priority Lane'}
              </button>
            </>
          )}
        </div>

        <span className="text-slate-500 dark:text-slate-400">
          {isQueued
            ? lang === 'id'
              ? 'Otomatis masuk ke slot warm pertama yang selesai (anti-OOM).'
              : 'Auto-claims the first warm slot that frees up (OOM-safe).'
            : lang === 'id'
              ? 'Slot terisolasi penuh · auto-hapus server maks. 3 jam.'
              : 'Dedicated isolated slot · 3-hour server auto-delete.'}
        </span>
      </div>
    </div>
  );
};
