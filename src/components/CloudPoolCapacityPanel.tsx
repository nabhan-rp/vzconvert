import React from 'react';
import { Flame, Server } from 'lucide-react';
import type { Language, QueueStatusResponse } from '../types/converter';
import { CONTAINER_POOL_CONFIGS, POOL_KEYS_ORDERED } from '../utils/containerPoolScheduler';

interface CloudPoolCapacityPanelProps {
  lang: Language;
  queueStatus: QueueStatusResponse | null;
}

export const CloudPoolCapacityPanel: React.FC<CloudPoolCapacityPanelProps> = ({
  lang,
  queueStatus,
}) => {
  return (
    <section
      aria-label={lang === 'id' ? 'Kapasitas Pool Container Cloud' : 'Cloud Container Pool Capacity'}
      data-testid="cloud-pool-capacity-panel"
      className="space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {lang === 'id'
              ? 'Kapasitas Live Container Pool (Rotasi Multi-Slot & Warm Reuse)'
              : 'Live Container Pool Capacity (Multi-Slot Rotation & Warm Reuse)'}
          </h2>
        </div>
        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {queueStatus
            ? lang === 'id'
              ? `Diperbarui ${new Date(queueStatus.timestamp).toLocaleTimeString('id-ID')}`
              : `Updated ${new Date(queueStatus.timestamp).toLocaleTimeString('en-US')}`
            : lang === 'id'
              ? 'Memuat telemetri pool...'
              : 'Loading pool telemetry...'}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {POOL_KEYS_ORDERED.map((poolKey) => {
          const fallbackCfg = CONTAINER_POOL_CONFIGS[poolKey];
          const snap = queueStatus?.pools[poolKey];

          if (!snap) {
            return (
              <div
                key={poolKey}
                className="rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] p-4 space-y-3"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {fallbackCfg.label[lang]}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {fallbackCfg.instanceType}
                  </div>
                </div>
                <div className="h-5 w-16 rounded bg-slate-100 dark:bg-[#1C212B] animate-pulse" />
                <div
                  className="grid gap-1.5"
                  style={{ gridTemplateColumns: `repeat(${fallbackCfg.maxSlots}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: fallbackCfg.maxSlots }).map((_, idx) => (
                    <div key={idx} className="h-1.5 rounded-sm bg-slate-100 dark:bg-[#1C212B]" />
                  ))}
                </div>
              </div>
            );
          }

          const statusText = snap.isFull
            ? snap.waitingCount > 0
              ? lang === 'id'
                ? `Penuh · ${snap.waitingCount} antre`
                : `Full · ${snap.waitingCount} queued`
              : lang === 'id'
                ? 'Penuh (Aktif)'
                : 'Full (Active)'
            : snap.warmIdleSlots > 0
              ? lang === 'id'
                ? `${snap.warmIdleSlots} Warm Siap`
                : `${snap.warmIdleSlots} Warm Ready`
              : lang === 'id'
                ? 'Tersedia'
                : 'Available';

          const statusToneClass = snap.isFull
            ? 'text-amber-700 dark:text-amber-400'
            : snap.warmIdleSlots > 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-slate-600 dark:text-slate-400';

          return (
            <div
              key={poolKey}
              data-testid={`pool-card-${poolKey}`}
              className="rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] p-4 space-y-3"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {snap.label[lang]}
                </div>
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {snap.instanceType}
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
                  {snap.busySlots}/{snap.maxSlots}
                  <span className="ml-1 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    {lang === 'id' ? 'slot' : 'slots'}
                  </span>
                </div>
                <span className={`font-mono tabular-nums text-[11px] font-semibold ${statusToneClass}`}>
                  {statusText}
                </span>
              </div>

              {/* Segmented Slot Meter */}
              <div
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${snap.maxSlots}, minmax(0, 1fr))` }}
              >
                {snap.slots.map((slot) => {
                  const barColor =
                    slot.state === 'busy'
                      ? 'bg-[#2563EB] dark:bg-blue-500'
                      : slot.state === 'idle_warm'
                        ? 'bg-emerald-500/80 dark:bg-emerald-400/80'
                        : 'bg-slate-200 dark:bg-[#232732]';
                  const slotTooltip =
                    slot.state === 'busy'
                      ? `${slot.poolName} · ${lang === 'id' ? 'Aktif' : 'Busy'}`
                      : slot.state === 'idle_warm'
                        ? `${slot.poolName} · Warm Standby (${slot.warmRemainingSec}s)`
                        : `${slot.poolName} · ${lang === 'id' ? 'Tidur (Cold)' : 'Cold Idle'}`;
                  return (
                    <div
                      key={slot.slotIndex}
                      title={slotTooltip}
                      className={`h-1.5 rounded-sm transition-colors ${barColor}`}
                    />
                  );
                })}
              </div>

              {/* Footer Telemetry */}
              <div className="pt-2 border-t border-slate-100 dark:border-[#1E2330] flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  {snap.warmIdleSlots > 0 ? (
                    <Flame className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : null}
                  <span>
                    {lang === 'id' ? `Antre: ${snap.waitingCount}` : `Queue: ${snap.waitingCount}`}
                    {snap.ssoWaitingCount > 0 ? ` (${snap.ssoWaitingCount} SSO)` : ''}
                  </span>
                </span>
                <span>
                  ~{snap.avgDurationSec}s · sleep {snap.sleepAfterSec}s
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
