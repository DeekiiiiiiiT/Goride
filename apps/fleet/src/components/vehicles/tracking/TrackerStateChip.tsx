import React from 'react';
import type { TrackerState } from './trackingNow';

export type ChipTone = TrackerState | 'none' | 'error';

const TONE: Record<ChipTone, string> = {
  online: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  last_seen: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  offline: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  not_reporting: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  none: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  error: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
};

const DOT: Record<ChipTone, string> = {
  online: 'bg-emerald-500',
  last_seen: 'bg-amber-500',
  offline: 'bg-slate-400',
  not_reporting: 'bg-slate-400',
  none: '',
  error: '',
};

/** A rounded pill with a small dot and a word: "Online", "Last seen 25 min ago", "Offline 3 days". */
export function TrackerStateChip({ tone, label, title }: { tone: ChipTone; label: string; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[tone]}`}
    >
      {DOT[tone] ? <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} /> : null}
      {label}
    </span>
  );
}
