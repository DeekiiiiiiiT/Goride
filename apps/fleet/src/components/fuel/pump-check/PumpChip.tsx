/** The pump chip (Stitch: fuel_log_tracker_section_states): green At the pump, red Car not at the pump, slate, grey. */
import React from 'react';
import { AlertTriangle, Fuel } from 'lucide-react';
import { PUMP_CHIP, type PumpResult } from './pumpCheck';

const TONE: Record<PumpResult, string> = {
  at_pump: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  not_at_pump: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  no_data: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-slate-300',
  cant_check: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400',
};

export function PumpChip({ result, className = '' }: { result: PumpResult; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[result]} ${className}`}
    >
      {result === 'at_pump' ? (
        <Fuel aria-hidden className="h-3.5 w-3.5" />
      ) : result === 'not_at_pump' ? (
        <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
      ) : (
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      )}
      {PUMP_CHIP[result]}
    </span>
  );
}
