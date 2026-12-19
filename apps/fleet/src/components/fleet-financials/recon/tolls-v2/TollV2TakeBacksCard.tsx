import React from 'react';
import { TollV2SecondaryButton } from './TollV2Buttons';
import { fmtTollMinor } from './tollV2Format';
import type { TollV2TakeBack } from './types';

export function TollV2TakeBacksCard({
  takeBacks,
  onRecord,
}: {
  takeBacks: TollV2TakeBack[];
  onRecord: (tb: TollV2TakeBack) => void;
}) {
  if (!takeBacks.length) return null;
  return (
    <section className="rounded-[20px] border border-[#c7d2fe] bg-[#f5f3ff] p-4 dark:border-indigo-900 dark:bg-indigo-950/30" data-testid="toll-v2-takebacks">
      <h3 className="text-[15px] font-semibold text-[#0b1026]">Uber took back a toll payment</h3>
      <ul className="mt-3 space-y-2">
        {takeBacks.map((tb) => (
          <li
            key={tb.id}
            className="flex flex-col gap-2 rounded-2xl bg-white/70 p-3 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="text-[15px]">
              <p className="font-medium text-[#0b1026]">
                {tb.driverName ?? 'Driver'} · {fmtTollMinor(tb.amountMinor)}
              </p>
              <p className="text-[13px] text-[#475569]">
                {tb.reference ?? 'Uber adjustment'} · {tb.paidOn ?? '—'}
              </p>
            </div>
            <TollV2SecondaryButton type="button" className="w-full sm:w-auto" onClick={() => onRecord(tb)}>
              Record the take-back
            </TollV2SecondaryButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
