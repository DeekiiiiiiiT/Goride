/**
 * "Fills waiting on drivers' phones" + the Review Queue tiles + the Drivers-page chip.
 * Look: Stitch Fleet screens 1, 2 (tiles), 6 and 7. Content: docs/fuel-log-offline-first-audit.md
 * S2 / FO-14 and docs/fuel-review-queue-review.md section 3 — no invented ids, buttons or rates.
 */
import React, { useEffect, useState } from 'react';
import { fuelService } from '../../../services/fuelService';
import { PhoneTotals, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { MoneyPopup } from '../../money/moneyLook';
import { PhoneRows } from '../../trips/analytics/phoneAnalytics';
import type { VehicleLite } from './FuelNeedsLookPanel';

type Row = Awaited<ReturnType<typeof fuelService.getPhoneOutbox>>['drivers'][number];

function sinceLabel(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return sameDay ? time : `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function useFuelPhoneOutbox(): { rows: Row[]; total: number } {
  const [state, setState] = useState<{ rows: Row[]; total: number }>({ rows: [], total: 0 });
  useEffect(() => {
    let live = true;
    const load = () =>
      fuelService
        .getPhoneOutbox()
        .then((r) => live && setState({ rows: r.drivers || [], total: r.totalPending || 0 }))
        .catch(() => {
          /* the card just stays hidden */
        });
    void load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return state;
}

/** Stitch Review Queue tiles — white cards with a coloured top edge. Phone: 3 small tiles in a row. */
function ReviewTile({ label, n, unit, note, icon, edge, iconTone }: {
  label: string; n: number; unit: string; note: string; icon: string; edge: string; iconTone: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-[20px] md:rounded-[24px] border border-[#e9ecf5] bg-white p-3 md:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
      <div className={`absolute inset-x-0 top-0 h-1 ${edge}`} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] md:text-[13px] font-semibold text-slate-500 dark:text-slate-400">{label}</p>
          <div className="flex items-baseline gap-1.5 pt-1">
            <span className="text-[22px] md:text-[32px] font-extrabold leading-none tracking-[-0.02em] tabular-nums text-slate-900 dark:text-slate-50">{n}</span>
            <span className="hidden md:inline text-[13px] text-slate-500">{unit}</span>
          </div>
          <p className="pt-1 text-[11px] leading-[14px] md:text-[13px] md:leading-[18px] text-slate-500 dark:text-slate-400">{note}</p>
        </div>
        <span className={`hidden md:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTone}`}>
          <span className="material-symbols-outlined text-[22px]">{icon}</span>
        </span>
      </div>
    </div>
  );
}

export function FuelReviewTiles({
  needsLook,
  waitingFills,
  waitingDrivers,
  ready,
  part,
  onPart,
  rows = [],
  vehicles = {},
  waitingStation = 0,
}: {
  needsLook: number;
  waitingFills: number;
  waitingDrivers: number;
  ready: number;
  /** Fills in the same list that wait for the station check. */
  waitingStation?: number;
  /** Phone: which list shows under the numbers. Tapping a number picks it. */
  part?: 'look' | 'ready';
  onPart?: (part: 'look' | 'ready') => void;
  rows?: Row[];
  vehicles?: Record<string, VehicleLite>;
}) {
  const fills = (n: number) => (n === 1 ? 'fill' : 'fills');
  const [waitingOpen, setWaitingOpen] = useState(false);
  return (
    <>
    <PhoneStats
      label="Fills"
      items={[
        { label: 'Needs a look', value: needsLook, tone: needsLook ? 'bad' : undefined, active: part === 'look', onClick: () => onPart?.('look') },
        { label: 'To approve', value: ready + waitingStation, active: part === 'ready', onClick: () => onPart?.('ready') },
        { label: 'On phones', value: waitingFills, onClick: () => setWaitingOpen(true) },
      ]}
    >
    <PhoneTotals className="grid grid-cols-3 gap-2.5 max-md:[[data-frame=scroll]_&]:mb-6 md:mb-6 md:gap-5">
      <ReviewTile
        label="Needs a look" n={needsLook} unit={fills(needsLook)} icon="warning"
        note={needsLook ? "Photos the app couldn't read" : 'Nothing to check'}
        edge={needsLook ? 'bg-rose-500' : 'bg-slate-200'} iconTone="bg-rose-50 text-rose-600"
      />
      <ReviewTile
        label="Waiting on phones" n={waitingFills} unit={fills(waitingFills)} icon="smartphone"
        note={waitingFills ? `On ${plural(waitingDrivers, "driver's phone", "drivers' phones")}` : 'Nothing waiting'}
        edge={waitingFills ? 'bg-amber-500' : 'bg-slate-200'} iconTone="bg-amber-50 text-amber-600"
      />
      <ReviewTile
        label="Ready to approve" n={ready} unit={fills(ready)} icon="verified"
        note={ready ? 'In Pending below' : 'Nothing to approve'}
        edge="bg-gradient-to-r from-indigo-600 to-sky-500" iconTone="bg-indigo-50 text-indigo-600"
      />
    </PhoneTotals>
    </PhoneStats>
    <MoneyPopup open={waitingOpen} onOpenChange={setWaitingOpen} title="Fills waiting on drivers’ phones" description="They send by themselves when the phone has signal.">
      <PhoneRows
        label="Drivers with fills waiting"
        empty="Nothing waiting."
        rows={rows.map((r) => ({
          id: r.driverId,
          title: r.driverName || 'Driver',
          sub: [r.vehicleId ? vehicles[r.vehicleId]?.plate : '', `Phone last seen ${sinceLabel(r.lastSeenAt)}`, r.appVersion ? `App ${r.appVersion}` : ''].filter(Boolean).join(' · '),
          value: plural(r.pendingCount, 'fill'),
          valueSub: `Since ${sinceLabel(r.oldestPendingAt)}`,
        }))}
      />
    </MoneyPopup>
    </>
  );
}

/** Stitch screen 1 / 7 — the waiting-on-phones card. Hidden when nothing waits. */
export function FuelPhoneWaitingCard({ rows, vehicles = {} }: { rows: Row[]; vehicles?: Record<string, VehicleLite> }) {
  const phone = usePhoneFrame() !== null;
  if (phone || !rows.length) return null;
  const total = rows.reduce((s, r) => s + (r.pendingCount || 0), 0);
  return (
    <div className="relative mb-6 overflow-hidden rounded-[24px] border border-[#e9ecf5] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="absolute inset-y-0 left-0 w-1 bg-amber-500" />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <span className="material-symbols-outlined text-[24px]">smartphone</span>
        </span>
        <h3 className="text-[17px] md:text-[22px] font-bold leading-7 tracking-[-0.01em] text-slate-900 dark:text-slate-50">Fills waiting on drivers' phones</h3>
        <span className="flex items-center gap-1.5 rounded-full bg-[#ffdbca]/70 px-3 py-1 text-[13px] font-semibold text-[#763300]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#cf6721]" />
          {plural(rows.length, 'driver')} · {plural(total, 'fill')} waiting
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {rows.map((r) => {
          const name = r.driverName || 'Driver';
          const v = r.vehicleId ? vehicles[r.vehicleId] : undefined;
          return (
            <div key={r.driverId} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-slate-50 px-4 py-4 sm:px-5 dark:bg-slate-800/60">
              <div className="flex min-w-0 basis-full sm:basis-auto sm:min-w-[220px] flex-1 items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-100 to-sky-100 text-[15px] font-bold text-indigo-700 dark:bg-zinc-700 dark:text-zinc-200">
                  {initials(name)}
                </span>
                <div className="flex flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[17px] font-semibold text-[#0d1c2e] dark:text-zinc-50">{name}</span>
                    {v?.plate ? (
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[13px] font-bold tracking-wider text-[#0d1c2e] dark:bg-zinc-700 dark:text-zinc-100">{v.plate}</span>
                    ) : null}
                  </div>
                  {v?.car ? (
                    <span className="mt-0.5 flex items-center gap-1 text-[13px] text-[#47464c] dark:text-zinc-400">
                      <span className="material-symbols-outlined text-[15px]">directions_car</span> {v.car}
                    </span>
                  ) : null}
                </div>
              </div>
              <span className="flex items-center gap-1.5 rounded-full bg-[#ffdbca]/70 px-3 py-1.5 text-[13px] font-semibold text-[#763300]">
                <span className="material-symbols-outlined text-[16px] text-[#cf6721]">schedule</span>
                {plural(r.pendingCount, 'fill')} · since {sinceLabel(r.oldestPendingAt)}
              </span>
              <span className="flex items-center gap-1.5 text-[13px] text-[#47464c] dark:text-zinc-400">
                <span className="material-symbols-outlined text-[16px]">signal_cellular_connected_no_internet_4_bar</span>
                Phone last seen {sinceLabel(r.lastSeenAt)}
              </span>
              {r.appVersion ? (
                <span className="rounded-lg bg-white px-2.5 py-1 text-[13px] font-semibold text-[#47464c] dark:bg-zinc-900 dark:text-zinc-300">App {r.appVersion}</span>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="mt-4 flex items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
        <span className="material-symbols-outlined text-[18px] text-[#006c4a]">cloud_sync</span>
        They send by themselves when the phone has signal.
      </p>
    </div>
  );
}

/** "2 on phone" chip on a driver row (Stitch Fleet screen 6). Hidden when nothing waits. */
export function FuelOnPhoneChip({ info, name }: { info?: { count: number; since: string | null }; name?: string }) {
  if (!info || !(info.count > 0)) return null;
  const text = `${info.count} fuel fill${info.count === 1 ? '' : 's'} on ${name ? `${name}'s` : 'the'} phone since ${sinceLabel(info.since)}. They send when the phone has signal.`;
  return (
    <span className="group relative inline-flex w-fit shrink-0">
      <span
        tabIndex={0}
        aria-label={text}
        className="inline-flex cursor-default items-center gap-1.5 rounded-full bg-[#fffbeb] px-2.5 py-1 text-[12px] font-semibold text-[#b45309] shadow-sm hover:bg-[#fef3c7] dark:bg-amber-950/40 dark:text-amber-300"
      >
        <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14zm-1-6h-3V8h-2v5H8l4 4 4-4z" />
        </svg>
        {info.count} on phone
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden w-64 rounded-lg bg-[#0b1c30] p-2.5 text-xs font-medium leading-tight text-white shadow-2xl group-hover:block group-focus-within:block"
      >
        <span className="flex items-start gap-1.5">
          <span className="material-symbols-outlined mt-0.5 shrink-0 text-[14px] text-amber-400">cloud_sync</span>
          <span>{text}</span>
        </span>
      </span>
    </span>
  );
}
