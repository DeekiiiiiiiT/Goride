/** The pump chip, as Stitch draws it: "⛽ At the pump" (emerald), "⚠ Car not at the pump" (red), slate, grey. */
import React from 'react';
import { PUMP_CHIP, type PumpResult } from './pumpCheck';

const TONE: Record<PumpResult, string> = {
  at_pump: 'bg-[#d1fae5] text-[#059669] dark:bg-[#064e3b] dark:text-[#34d399]',
  not_at_pump: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-[#450a0a] dark:text-[#f87171]',
  no_data: 'bg-[#f1f5f9] text-[#475569] dark:bg-[#27272a] dark:text-[#cbd5e1]',
  cant_check: 'bg-[#f4f4f5] text-[#717182] dark:bg-[#27272a] dark:text-[#a1a1aa]',
};

const MARK: Partial<Record<PumpResult, string>> = { at_pump: '⛽', not_at_pump: '⚠' };

export function PumpChip({ result, className = '' }: { result: PumpResult; className?: string }) {
  const mark = MARK[result];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${TONE[result]} ${className}`}
    >
      {mark ? <span aria-hidden>{mark}</span> : null}
      <span>{PUMP_CHIP[result]}</span>
    </span>
  );
}
