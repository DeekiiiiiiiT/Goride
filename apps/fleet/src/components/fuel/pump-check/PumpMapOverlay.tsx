/**
 * Pump check map (Stitch: pump_check_map_overlay_5179kz): an in-app window with the station and its 150 m circle,
 * the car's path around the fill, and the closest point. The path is read live when it opens; never stored.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X } from 'lucide-react';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { api } from '../../../services/api';
import { PumpChip } from './PumpChip';
import { clock, clockRange, distanceLabel, PUMP_RADIUS_M, type PumpCheck, type PumpPath } from './pumpCheck';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}

function stationIcon(label: string): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [120, 76],
    iconAnchor: [60, 22],
    html: `<div class="flex flex-col items-center">
      <div class="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-[#030213] text-white shadow-md">
        <span class="material-symbols-outlined text-[20px]">local_gas_station</span>
      </div>
      <div class="mt-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-900 shadow-sm">${escapeHtml(label)}</div>
    </div>`,
  });
}

function closestIcon(label: string): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [220, 20],
    iconAnchor: [9, 10],
    html: `<div class="flex items-center gap-2">
      <span class="h-[18px] w-[18px] shrink-0 rounded-full border-[3px] border-white bg-[#030213] shadow"></span>
      <span class="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1 text-sm font-medium tabular-nums text-slate-900 shadow-sm">${escapeHtml(label)}</span>
    </div>`,
  });
}

function PumpPathMap({ path, stationLabel }: { path: PumpPath; stationLabel: string }) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!boxRef.current) return;
    const map = L.map(boxRef.current, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const bounds: L.LatLngExpression[] = [];
    const st = path.station;
    if (st) {
      L.circle([st.lat, st.lng], {
        radius: PUMP_RADIUS_M,
        color: '#059669',
        weight: 1.5,
        dashArray: '4 4',
        fillColor: '#10b981',
        fillOpacity: 0.18,
      }).addTo(map);
      L.marker([st.lat, st.lng], { icon: stationIcon(stationLabel), keyboard: false }).addTo(map);
      bounds.push([st.lat, st.lng]);
    }
    const line = path.points.map((p) => [p.lat, p.lng] as [number, number]);
    if (line.length) {
      L.polyline(line, { color: '#030213', weight: 3, opacity: 0.9 }).addTo(map);
      const every = Math.max(1, Math.ceil(line.length / 40));
      line.forEach((pt, i) => {
        if (i % every === 0 || i === line.length - 1) {
          L.circleMarker(pt, { radius: 3.5, color: '#030213', weight: 1, fillColor: '#030213', fillOpacity: 1 }).addTo(map);
        }
      });
      bounds.push(...line);
    }
    const c = path.check;
    const near = c.nearestAt ? path.points.find((p) => p.at === c.nearestAt) : undefined;
    if (near && c.result === 'not_at_pump') {
      L.marker([near.lat, near.lng], {
        icon: closestIcon(`${clock(c.nearestAt)} · ${distanceLabel(c.nearestM)} away`),
        keyboard: false,
      }).addTo(map);
    }
    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [48, 48], maxZoom: 17 });
    else if (bounds.length === 1) map.setView(bounds[0], 16);
    else map.setView([18.0, -76.8], 11);
    return () => {
      map.remove();
    };
  }, [path, stationLabel]);

  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={`Map of ${stationLabel} and the car's path`}
      className="relative z-0 h-[480px] w-full overflow-hidden bg-slate-100"
    />
  );
}

export type PumpMapOverlayProps = {
  open: boolean;
  onClose: () => void;
  entryId: string;
  plate: string;
  carTitle: string;
  stationName: string;
  /** "Sat 5 Dec · 4:15 PM" */
  whenLabel: string;
  amountLabel: string;
  /** The check already on screen (shown while the path loads). */
  check: PumpCheck;
};

export function PumpMapOverlay({
  open,
  onClose,
  entryId,
  plate,
  carTitle,
  stationName,
  whenLabel,
  amountLabel,
  check,
}: PumpMapOverlayProps) {
  const [path, setPath] = useState<PumpPath | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const load = React.useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const next = await api.getPumpCheckPath(entryId);
      if (mine === seq.current) setPath(next);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : 'The tracking server isn’t answering right now.');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [entryId]);

  useEffect(() => {
    if (open) void load();
    else setPath(null);
  }, [open, load]);

  const shown = path?.check ?? check;
  const checked =
    shown.allDay || !shown.windowFrom || !shown.windowTo
      ? 'All day'
      : clockRange(shown.windowFrom, shown.windowTo);
  const facts = [
    { label: 'Fill logged', value: whenLabel.split(' · ').pop() || '—' },
    {
      label: shown.result === 'at_pump' ? 'Car was there' : 'Closest the car came',
      value:
        shown.result === 'at_pump' && shown.atFrom && shown.atTo
          ? clockRange(shown.atFrom, shown.atTo)
          : distanceLabel(shown.nearestM),
    },
    { label: 'Checked', value: checked },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-w-[960px] gap-0 overflow-hidden p-0 sm:max-w-[960px] rfu rounded-[24px] border-[#e9ecf5] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" hideCloseButton>
        <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-sm font-medium text-slate-800 dark:bg-zinc-800 dark:text-zinc-100">
                {plate}
              </span>
              <DialogTitle className="text-xl font-semibold text-[#0a0a0a] dark:text-zinc-50">{carTitle}</DialogTitle>
              <PumpChip result={shown.result} />
            </div>
            <DialogDescription className="mt-3 text-[15px] text-slate-500 dark:text-zinc-400">
              {[stationName, whenLabel, amountLabel].filter(Boolean).join(' · ')}
            </DialogDescription>
          </div>
          <Button type="button" variant="outline" className="min-h-11 shrink-0 rounded-xl" onClick={onClose}>
            <X className="mr-2 h-4 w-4" /> Close
          </Button>
        </div>

        <div className="border-y border-slate-200 dark:border-zinc-800">
          {path ? (
            <PumpPathMap path={path} stationLabel={stationName.split(' ')[0] || stationName} />
          ) : loading ? (
            // Map-shaped placeholder where the map will draw.
            <Skeleton className="h-[480px] w-full rounded-none" aria-busy="true" aria-label="Loading the map" />
          ) : (
            <div className="flex h-[480px] flex-col items-center justify-center gap-3 bg-slate-50 text-sm text-slate-600 dark:bg-zinc-900">
              {error ? (
                <>
                  <span className="text-red-700 dark:text-red-300">{error}</span>
                  <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={() => void load()}>
                    Try again
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </div>

        <div className="bg-[#f8fafc] px-6 py-5 dark:bg-zinc-900/60">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-[#2a2a2d]">
                <p className="text-sm text-slate-500 dark:text-zinc-400">{f.label}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-[#0a0a0a] dark:text-zinc-50">{f.value}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-slate-500 dark:text-zinc-400">Location comes from the tracker in this vehicle.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
