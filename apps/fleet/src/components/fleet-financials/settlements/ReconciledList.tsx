import { MONEY_EPS } from '@roam/finance-core';
import { cn } from '../../ui/utils';
import { weekLabel } from './MovementHistoryTable';
import { OverpaidChip, SettledChip, rowOverpaidAmount, type ReconciledTableRow } from './ReconciledTable';
import { DriverAvatar, MCard, StateEmpty, StateLoading, headingFont, jd, rowBtn } from './settlementsLook';

export type ReconciledListProps = {
  rows: ReconciledTableRow[];
  loading?: boolean;
  onOpenDriver?: (driverId: string) => void;
  onOpenPeriod?: (row: ReconciledTableRow) => void;
  onOpenCloseWeek?: (weekKey: string) => void;
};

/** Phone cards for reconciled weeks. Tap the card for Fleet vs Driver. */
export function ReconciledList({
  rows,
  loading,
  onOpenDriver,
  onOpenPeriod,
  onOpenCloseWeek,
}: ReconciledListProps) {
  if (loading && rows.length === 0) {
    return <StateLoading label="Loading reconciled weeks…" />;
  }

  if (!loading && rows.length === 0) {
    return (
      <StateEmpty
        icon="task_alt"
        title="No reconciled weeks in view"
        message="Closed weeks show here after the week is closed in Week Reconciliation."
      />
    );
  }

  return (
    <ul className="space-y-4">
      {rows.map((r) => {
        const overpaid = rowOverpaidAmount(r);
        const key = `${r.driverId}|${r.periodAnchor}`;
        return (
          <li key={key}>
            <MCard className="!p-5">
              <button type="button" className="w-full text-left" onClick={() => onOpenPeriod?.(r)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <DriverAvatar id={r.driverId} name={r.driverName || r.driverId} size={48} />
                    <div className="min-w-0">
                      <p className="truncate text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                        {r.driverName || r.driverId}
                      </p>
                      <p className="text-[14px] leading-5 text-[#475569] dark:text-slate-400">{weekLabel(r.periodAnchor, r.periodEnd)}</p>
                    </div>
                  </div>
                  <SettledChip signed={Boolean(r.periodFrozen)} />
                </div>
                <p className="mt-4 text-[26px] font-extrabold leading-8 tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
                  {jd(r.payoutNet)}
                </p>
                <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-400">
                  Cash collected {jd(r.cashCollected)} · Fleet share {jd(r.fleetShare)}
                </p>
                {overpaid > MONEY_EPS ? (
                  <div className="mt-2">
                    <OverpaidChip amount={overpaid} />
                  </div>
                ) : null}
              </button>
              {onOpenDriver || onOpenCloseWeek ? (
                <div className="mt-4 grid grid-cols-2 gap-3">
                  {onOpenDriver ? (
                    <button type="button" className={cn(rowBtn.soft, '!h-12 w-full')} onClick={() => onOpenDriver(r.driverId)}>
                      Driver
                    </button>
                  ) : null}
                  {onOpenCloseWeek ? (
                    <button type="button" className={cn(rowBtn.secondary, '!h-12 w-full')} onClick={() => onOpenCloseWeek(r.periodAnchor)}>
                      Open week
                    </button>
                  ) : null}
                </div>
              ) : null}
            </MCard>
          </li>
        );
      })}
    </ul>
  );
}
