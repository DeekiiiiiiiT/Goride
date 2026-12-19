import React from 'react';
import { Check } from 'lucide-react';
import type { BlockerGroup } from './tollV2DeskLogic';
import { progressCounts } from './tollV2Tiles';
import { tileSumLine, type TollV2TileSet } from './tollV2Tiles';
import type { TollV2Charge } from './types';
import { formatWeekTitle } from '../weekListFormat';
import { TollV2PrimaryButton } from './TollV2Buttons';

export function TollV2SealBox({
  weekKey,
  tiles,
  charges,
  blockers,
  blockerGroups,
  sealed,
  sealing,
  onSeal,
  onScrollTo,
}: {
  weekKey: string;
  tiles: TollV2TileSet;
  charges: TollV2Charge[];
  blockers: unknown[];
  blockerGroups: BlockerGroup[];
  sealed: boolean;
  sealing: boolean;
  onSeal: () => void;
  onScrollTo: (id: string) => void;
}) {
  const ready = blockers.length === 0;
  const left = progressCounts(charges).left;
  const sealLabel = ready
    ? `Seal tolls for ${formatWeekTitle(weekKey)}`
    : `${left} toll${left === 1 ? '' : 's'} left to decide`;

  return (
    <div className="mt-6 rounded-[20px] border border-[#e9ecf5] bg-[#f8f9fe] p-5 dark:border-slate-700 dark:bg-slate-800/50" data-testid="toll-v2-seal-box">
      <h3 className="text-[20px] font-bold text-[#0b1026]">Seal tolls</h3>
      <p className="mt-1 text-[15px] tabular-nums text-[#475569]" data-testid="toll-v2-seal-sum-line">
        {tileSumLine(tiles)}
      </p>
      {ready && !sealed ? (
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <Check className="h-5 w-5 shrink-0 text-[#059669]" aria-hidden />
          <p className="text-[15px] font-medium text-[#059669]">Everything adds up perfectly.</p>
        </div>
      ) : null}
      {!ready && !sealed ? (
        <div className="mt-3 space-y-2">
          <p className="text-[15px] font-semibold text-[#0b1026]">Before you can seal</p>
          <ul className="space-y-1 text-[15px] text-[#475569]">
            {blockerGroups.map((g) => (
              <li key={g.sectionId} className="flex flex-wrap items-center justify-between gap-2">
                <span>{g.label}</span>
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[14px] font-semibold text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  onClick={() => onScrollTo(g.sectionId)}
                >
                  Show
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {sealed ? (
        <p className="mt-3 text-[15px] text-[#475569]">After sealing, this week&apos;s tolls can&apos;t change.</p>
      ) : (
        <>
          <p className="mt-2 text-[13px] text-[#475569]">After sealing, this week&apos;s tolls can&apos;t change.</p>
          <TollV2PrimaryButton
            type="button"
            className="mt-4"
            disabled={!ready || sealing}
            onClick={onSeal}
            data-testid="toll-v2-seal-button"
          >
            {sealing ? 'Sealing…' : sealLabel}
          </TollV2PrimaryButton>
        </>
      )}
    </div>
  );
}
