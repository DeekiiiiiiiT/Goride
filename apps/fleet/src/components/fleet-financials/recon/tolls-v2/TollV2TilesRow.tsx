import React from 'react';
import { createPortal } from 'react-dom';
import { Banknote, Car, CircleDollarSign, Sparkles, Tag, User } from 'lucide-react';
import type { TollV2TileSet, TollV2TileSubcounts } from './tollV2Tiles';
import { fmtTollMinor } from './tollV2Format';
import { usePhoneFrame } from '../../../phone/PhoneFrame';
import { PhoneStats } from '../../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard } from '../../../business-finance/PhoneRow';

export function TollV2TilesRow({
  tiles,
  tilesAddUp,
  subcounts,
  locked,
  rebatesMinor = 0,
  numbersTarget,
}: {
  tiles: TollV2TileSet;
  tilesAddUp: boolean;
  subcounts: TollV2TileSubcounts;
  locked?: boolean;
  /** Fleet rebates T-Tag put back on the tag this week; shown under Fleet pays, never added to the tiles. */
  rebatesMinor?: number;
  /** Phone: where the week's "All numbers" screen takes the full list. */
  numbersTarget?: HTMLElement | null;
}) {
  const onPhone = usePhoneFrame() !== null;
  const items: Array<{
    label: string;
    value: number;
    sub: string;
    icon: React.ReactNode;
    emphasize?: boolean;
    highlight?: boolean;
    testId?: string;
  }> = [
    {
      label: 'Toll spend',
      value: tiles.spendMinor,
      sub: `${subcounts.transactionCount} total transactions`,
      icon: <Tag className="h-4 w-4 text-[#475569]" aria-hidden />,
      emphasize: true,
    },
    {
      // Uber and InDrive both pay tolls back on the trip (toll-core v2 adapters).
      label: 'Paid back by platforms',
      value: tiles.platformMinor,
      sub: `${subcounts.verifiedMatchCount} verified matches`,
      icon: <Sparkles className="h-4 w-4 text-[#4338ca]" aria-hidden />,
    },
    {
      // Includes earlier weeks' disputes that ended this week (each driver's eye in Driver toll charges explains it).
      label: 'Driver pays',
      value: tiles.driverMinor + tiles.earlierDriverMinor,
      sub: subcounts.driverAssignedLabel,
      testId: 'toll-v2-tile-driver-pays',
      icon: <User className="h-4 w-4 text-[#475569]" aria-hidden />,
    },
    {
      label: 'Fleet pays',
      value: tiles.fleetMinor + tiles.earlierFleetMinor,
      sub: rebatesMinor > 0
        ? `${subcounts.fleetAbsorbedCount} absorbed · J${(rebatesMinor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} rebates back`
        : `${subcounts.fleetAbsorbedCount} absorbed`,
      testId: 'toll-v2-tile-fleet-pays',
      icon: <Car className="h-4 w-4 text-[#475569]" aria-hidden />,
    },
    {
      label: 'Still to decide',
      value: tiles.stillToDecideMinor,
      sub: `${subcounts.itemsRemainingCount} items remaining`,
      icon: <CircleDollarSign className="h-4 w-4 text-[#64748b]" aria-hidden />,
      highlight: true,
    },
  ];
  if (onPhone) {
    return (
      <div className="empty:hidden" data-testid="toll-v2-tiles">
        <PhoneStats
          items={[
            { label: 'Toll spend', value: fmtTollMinor(tiles.spendMinor) },
            { label: `Still to decide · ${subcounts.itemsRemainingCount}`, value: fmtTollMinor(tiles.stillToDecideMinor), tone: tiles.stillToDecideMinor > 0 ? 'warn' : undefined },
          ]}
        />
        {!tilesAddUp ? (
          <p className="mb-3 rounded-2xl border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] font-semibold text-[#be123c]" data-testid="toll-v2-tiles-mismatch">
            The toll numbers do not add up to toll spend. Please report this.
          </p>
        ) : null}
        {numbersTarget
          ? createPortal(
              <PhoneRowCard>
                {items.map((it) => (
                  <PhoneRow key={it.label} testId={it.testId} title={it.label} sub={it.sub} value={fmtTollMinor(it.value)} valueClass={it.highlight ? 'text-[#4f46e5]' : undefined} />
                ))}
              </PhoneRowCard>,
              numbersTarget,
            )
          : null}
      </div>
    );
  }
  return (
    <div className="space-y-2" data-testid="toll-v2-tiles">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {items.map((it, i) => (
          <div
            key={it.label}
            data-testid={it.testId}
            className={`min-w-0 rounded-[20px] border p-4 ${locked ? 'opacity-80' : ''} ${
              it.highlight
                ? 'border-[#c7d2fe] bg-[#f5f3ff] dark:border-indigo-900 dark:bg-indigo-950/30'
                : 'border-[#e9ecf5] bg-white dark:border-slate-700 dark:bg-slate-900'
            } ${i === 0 ? 'col-span-2 lg:col-span-1' : ''}`}
          >
            <div className="flex items-center gap-1.5">
              {it.icon ?? <Banknote className="h-4 w-4 opacity-0" aria-hidden />}
              <p className="text-[13px] font-semibold text-[#475569] dark:text-slate-400">{it.label}</p>
            </div>
            <p
              className={`mt-2 text-[20px] font-bold leading-7 tabular-nums ${
                it.highlight ? 'text-[#4f46e5] dark:text-indigo-300' : 'text-[#0b1026] dark:text-slate-50'
              }`}
            >
              {fmtTollMinor(it.value)}
            </p>
            <p className="mt-0.5 text-[13px] text-[#64748b] dark:text-slate-400">{it.sub}</p>
          </div>
        ))}
      </div>
      {!tilesAddUp ? (
        <p className="rounded-2xl border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] font-semibold text-[#be123c]" data-testid="toll-v2-tiles-mismatch">
          The toll tiles do not add up to toll spend — please report this bug.
        </p>
      ) : null}
    </div>
  );
}
