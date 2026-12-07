/** Shared bits of the Trackers screen: state chip, plate box, secondary button. */
import React from "react";
import type { TrackerRowState } from "./trackersService";

export const STATE_CHIP: Record<TrackerRowState | 'not_on_car', { label: string; cls: string }> = {
  online: { label: 'Online', cls: 'bg-[#064e3b] text-[#34d399]' },
  last_seen: { label: 'Last seen', cls: 'bg-[#451a03] text-[#fbbf24]' },
  offline: { label: 'Offline', cls: 'bg-[#93000a] text-[#ffdad6]' },
  never: { label: 'Never sent anything', cls: 'bg-[#1e293b] text-[#cbd5e1]' },
  not_connected: { label: 'Not connected', cls: 'bg-[#2d3449] text-[#c4c7c9]' },
  cant_reach: { label: 'Can’t reach', cls: 'bg-[#27272a] text-[#a1a1aa]' },
  not_on_car: { label: 'Not on a car', cls: 'bg-[#2d3449] text-[#dae2fd]' },
};

export function StateChip({ state }: { state: keyof typeof STATE_CHIP }) {
  const s = STATE_CHIP[state];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${s.cls}`}>
      <span aria-hidden className="text-[9px] leading-none">●</span>
      {s.label}
    </span>
  );
}

export const PlateBox = ({ plate }: { plate: string }) => (
  <span className="shrink-0 rounded bg-[#2d3449] px-2 py-1 text-xs font-medium tabular-nums text-[#dae2fd]">{plate}</span>
);

export const btnSecondary =
  'inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border border-[#444749] px-4 text-xs font-medium text-[#dae2fd] transition-colors hover:bg-[#222a3d] disabled:cursor-not-allowed disabled:opacity-40';
