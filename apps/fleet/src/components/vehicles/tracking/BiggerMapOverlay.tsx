/** "Bigger map" (plan W-10, Stitch Screen 4): the same answer, full size, in an in-app window. */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { TrackerStateChip } from './TrackerStateChip';
import { VehicleLocationMap } from './VehicleLocationMap';
import { chipLabel, engineLabel, lastReportLabel, speedLabel, type VehicleNow } from './trackingNow';

export function BiggerMapOverlay({
  open,
  onClose,
  plate,
  title,
  driverName,
  now,
  loading,
  onRefresh,
  nowMs,
}: {
  open: boolean;
  onClose: () => void;
  plate: string;
  title: string;
  driverName?: string | null;
  now: VehicleNow;
  loading: boolean;
  onRefresh: () => void;
  nowMs: number;
}) {
  const live = now.state === 'online';
  const markerLabel = live && now.speedKmh != null ? `${plate} · ${speedLabel(now.speedKmh)}` : plate;
  const facts = [
    { label: 'Speed', value: now.state === 'offline' ? '—' : speedLabel(now.speedKmh) },
    { label: 'Engine', value: now.state === 'offline' ? '—' : engineLabel(now.engineOn) },
    { label: 'Last report', value: lastReportLabel(now) },
    { label: 'Driver', value: driverName || '—' },
  ];
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="rvd rvd-full flex h-[min(760px,90vh)] w-[min(1100px,95vw)] max-md:inset-0 max-md:h-[100dvh] max-md:w-full max-md:translate-x-0 max-md:translate-y-0 max-md:!rounded-none max-w-none flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-none [&>button.absolute]:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant px-6 py-4 max-md:px-4 max-md:pt-[max(16px,var(--safe-t,0px))]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1 text-sm font-medium tabular-nums">
              {plate}
            </span>
            <DialogTitle className="text-xl font-semibold">{title}</DialogTitle>
            <TrackerStateChip tone={now.state} label={chipLabel(now, nowMs)} />
          </div>
          <DialogDescription className="sr-only">Where {plate} is now, on a map.</DialogDescription>
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" className="min-h-11 gap-2 rounded-xl" onClick={onRefresh} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="material-symbols-outlined text-[18px]">refresh</span>}
              Refresh
            </Button>
            <Button type="button" variant="outline" className="min-h-11 gap-2 rounded-xl" onClick={onClose}>
              <span className="material-symbols-outlined text-[18px]">close</span>
              Close
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <VehicleLocationMap
            lat={now.lat!}
            lng={now.lng!}
            label={markerLabel}
            live={live}
            zoom={14}
            showZoom
            className="h-full rounded-none border-0"
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-10 gap-y-2 border-t border-outline-variant px-6 py-4 text-sm">
          {facts.map((f) => (
            <span key={f.label} className="text-on-surface-variant">
              {f.label}: <span className="ml-1 font-semibold tabular-nums text-on-surface">{f.value}</span>
            </span>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
