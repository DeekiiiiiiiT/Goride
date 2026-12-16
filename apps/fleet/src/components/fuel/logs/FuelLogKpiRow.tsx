import React from 'react';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';
import { cn } from '../../ui/utils';
import type { CycleKpis, TransactionKpis } from '../../../utils/fuelLogKpiMetrics';

/**
 * Summary tiles for Transaction Logs.
 * Look: Stitch docs/stitch/fuel-review-and-logs-fleet/transaction_logs_* (summary tiles).
 * Pure display — callers pass already-computed KPI objects (no data fetching here).
 * Clickable tiles call onTileClick with the tile id (e.g. 'imbalanced').
 */

export type KpiTile = {
  id: string;
  label: string;
  value: string;
  /** Small unit after the number ("km", "L"). */
  unit?: string;
  hint?: string;
  /** Material Symbols icon name for the round badge top-right. */
  icon?: string;
  /** Cash vs gas card lines under Spend. Shown only when they add up to the total. */
  split?: { cash: string; gasCard: string; companyPaid?: string };
  tone?: 'default' | 'warning' | 'danger' | 'success';
  /** When set, tile is a filter control. */
  filterable?: boolean;
  active?: boolean;
};

type Tone = NonNullable<KpiTile['tone']>;

const toneCard: Record<Tone, string> = {
  default: 'bg-white dark:bg-slate-900',
  warning: 'bg-white dark:bg-slate-900',
  danger: 'bg-white dark:bg-slate-900',
  success: 'bg-white dark:bg-slate-900',
};
const toneText: Record<Tone, string> = {
  default: 'text-slate-500 dark:text-zinc-400',
  warning: 'text-[#b45309] dark:text-[#fbbf24]',
  danger: 'text-[#ba1a1a] dark:text-[#f87171]',
  success: 'text-[#069669] dark:text-[#34d399]',
};
const toneValue: Record<Tone, string> = {
  default: 'text-slate-900 dark:text-zinc-50',
  warning: 'text-[#b45309] dark:text-[#fbbf24]',
  danger: 'text-[#ba1a1a] dark:text-[#f87171]',
  success: 'text-[#069669] dark:text-[#34d399]',
};
const toneEdge: Record<Tone, string> = {
  default: 'bg-gradient-to-r from-indigo-600 to-sky-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  success: 'bg-emerald-500',
};
const toneIcon: Record<Tone, string> = {
  default: 'bg-indigo-50 text-indigo-600 dark:bg-zinc-800 dark:text-zinc-300',
  warning: 'bg-amber-50 text-amber-600',
  danger: 'bg-rose-50 text-rose-600',
  success: 'bg-emerald-50 text-emerald-600',
};

export function FuelLogKpiRow({
  tiles,
  onTileClick,
}: {
  tiles: KpiTile[];
  onTileClick?: (tileId: string) => void;
}) {
  if (!tiles.length) return null;
  return (
    <div
      className={cn(
        'grid gap-2.5 sm:gap-5',
        tiles.length <= 3 ? 'grid-cols-3' : 'grid-cols-2 lg:grid-cols-4',
      )}
    >
      {tiles.map((t) => {
        const tone: Tone = t.tone || 'default';
        const clickable = !!onTileClick && (t.filterable || t.id === 'imbalanced' || t.id === 'exceptions');
        return (
          <div
            key={t.id}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-pressed={t.active || undefined}
            onClick={clickable ? () => onTileClick?.(t.id) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onTileClick?.(t.id);
                    }
                  }
                : undefined
            }
            className={cn(
              'relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-[20px] border border-[#e9ecf5] p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] transition-colors sm:rounded-[24px] sm:p-5 dark:border-slate-800',
              toneCard[tone],
              clickable && 'cursor-pointer hover:ring-2 hover:ring-indigo-200',
              t.active && 'ring-2 ring-amber-500',
            )}
          >
            <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1', toneEdge[tone])} />
            <div className="flex items-start justify-between gap-2">
              <span className={cn('text-[12px] font-semibold sm:text-[13px]', toneText[tone])}>{t.label}</span>
              {t.icon ? (
                <span
                  aria-hidden
                  className={cn(
                    'hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:flex',
                    toneIcon[tone],
                  )}
                >
                  <span className="material-symbols-outlined text-[18px] leading-none">{t.icon}</span>
                </span>
              ) : null}
            </div>
            <div className={cn('whitespace-nowrap text-[17px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums sm:text-[32px] max-[380px]:text-[15px]', toneValue[tone])}>
              {t.value}
              {t.unit ? <span className="ml-1 text-[12px] sm:ml-1.5 sm:text-[15px] font-medium text-slate-500 dark:text-zinc-400">{t.unit}</span> : null}
            </div>
            {t.split ? (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px] leading-tight">
                <span>
                  <span className="text-slate-500 dark:text-zinc-400">Cash</span>{' '}
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-zinc-100">{t.split.cash}</span>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-zinc-400">Gas Card</span>{' '}
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-zinc-100">{t.split.gasCard}</span>
                </span>
                {t.split.companyPaid ? (
                  <span>
                    <span className="text-slate-500 dark:text-zinc-400">Company paid</span>{' '}
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-zinc-100">{t.split.companyPaid}</span>
                  </span>
                ) : null}
              </div>
            ) : null}
            {t.hint ? (
              <div className={cn('line-clamp-2 text-[11px] leading-[14px] sm:text-[13px] sm:leading-tight', toneText[tone])} title={t.hint}>
                {t.hint}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Map Full Tanks CycleKpis to display tiles (clipped totals from trustedPeriodTotals preferred by caller). */
export function cycleKpisToTiles(
  kpis: CycleKpis,
  opts?: { distanceKm?: number; exceptionsActive?: boolean },
): KpiTile[] {
  const distance = opts?.distanceKm ?? kpis.totalDistance;
  return [
    {
      id: 'cycles',
      label: 'Full tanks',
      value: String(kpis.totalCycles),
      icon: 'local_gas_station',
      hint: `${kpis.completed} done · ${kpis.active} still filling`,
    },
    { id: 'distance', label: 'Distance', value: Math.round(distance).toLocaleString(), unit: 'km', icon: 'route' },
    {
      id: 'fuel',
      label: 'Fuel used',
      value: kpis.totalFuel.toLocaleString(),
      unit: 'L',
      icon: 'water_drop',
      hint: kpis.totalFuel > 0 && distance > 0 ? `${(distance / kpis.totalFuel).toFixed(1)} km a litre average` : undefined,
    },
    {
      id: 'exceptions',
      label: 'Needs a look',
      value: String(kpis.exceptions),
      icon: kpis.exceptions > 0 ? 'warning' : 'check',
      hint: kpis.exceptions > 0 ? 'Tap to see them' : 'Nothing to check',
      tone: kpis.exceptions > 0 ? 'warning' : 'success',
      filterable: kpis.exceptions > 0,
      active: opts?.exceptionsActive,
    },
  ];
}

/** Hide the split when it would not add up to the total on the card. */
function spendSplit(kpis: TransactionKpis): KpiTile['split'] {
  const cash = Number(kpis.cashSpend) || 0;
  const gas = Number(kpis.gasCardSpend) || 0;
  const company = Number(kpis.companyCashSpend) || 0;
  if (Math.abs(cash + gas + company - (Number(kpis.totalSpend) || 0)) > 0.05) return undefined;
  return {
    cash: formatFuelMoney(cash, 0),
    gasCard: formatFuelMoney(gas, 0),
    ...(company > 0.005 ? { companyPaid: formatFuelMoney(company, 0) } : {}),
  };
}

/** Map Transaction KPIs to display tiles. */
export function transactionKpisToTiles(
  kpis: TransactionKpis,
  opts?: {
    integrityActive?: boolean;
    sourceHint?: string;
  },
): KpiTile[] {
  return [
    {
      id: 'fills',
      label: 'Fills',
      value: String(kpis.totalFills),
      icon: 'local_gas_station',
      hint: opts?.sourceHint,
    },
    {
      id: 'spend',
      label: 'Spend',
      value: formatFuelMoney(kpis.totalSpend, 0),
      icon: 'payments',
      split: spendSplit(kpis),
    },
    {
      id: 'imbalanced',
      label: 'Needs fixing',
      value: String(kpis.imbalancedCount),
      icon: kpis.imbalancedCount > 0 ? 'warning' : 'check',
      tone: kpis.imbalancedCount > 0 ? 'warning' : 'success',
      hint: kpis.imbalancedCount > 0 ? 'Tap to show them' : 'All fills add up',
      filterable: true,
      active: opts?.integrityActive,
    },
  ];
}

export default FuelLogKpiRow;
