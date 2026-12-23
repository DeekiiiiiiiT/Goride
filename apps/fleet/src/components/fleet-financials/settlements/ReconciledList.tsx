import { useState } from 'react';
import { CalendarCheck, MoreHorizontal, User } from 'lucide-react';
import { MONEY_EPS } from '@roam/finance-core';
import { PhoneRow, PhoneRowCard } from '../../business-finance/PhoneRow';
import { PhoneActionSheet } from '../../drivers/look/PhoneActionSheet';
import { weekLabel } from './MovementHistoryTable';
import { OverpaidChip, rowOverpaidAmount, type ReconciledTableRow } from './ReconciledTable';
import { DriverAvatar, StateEmpty, StateLoading, jd } from './settlementsLook';

export type ReconciledListProps = {
  rows: ReconciledTableRow[];
  loading?: boolean;
  onOpenDriver?: (driverId: string) => void;
  onOpenPeriod?: (row: ReconciledTableRow) => void;
  onOpenCloseWeek?: (weekKey: string) => void;
};

/** Phone rows for reconciled weeks. Tap a row for Fleet vs Driver. */
export function ReconciledList({
  rows,
  loading,
  onOpenDriver,
  onOpenPeriod,
  onOpenCloseWeek,
}: ReconciledListProps) {
  const [menuFor, setMenuFor] = useState<ReconciledTableRow | null>(null);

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
    <>
      <PhoneRowCard>
        {rows.map((r) => {
          const overpaid = rowOverpaidAmount(r);
          const name = r.driverName || r.driverId;
          return (
            <PhoneRow
              key={`${r.driverId}|${r.periodAnchor}`}
              lead={<DriverAvatar id={r.driverId} name={name} size={36} />}
              title={name}
              sub={
                <>
                  {weekLabel(r.periodAnchor, r.periodEnd)}
                  <span className="block whitespace-nowrap">Cash {jd(r.cashCollected)}</span>
                  <span className="block whitespace-nowrap">Fleet share {jd(r.fleetShare)}</span>
                </>
              }
              value={jd(r.payoutNet)}
              under={
                <>
                  <span className={r.periodFrozen ? 'text-[13px] font-semibold leading-[18px] text-[#047857]' : 'text-[13px] font-semibold leading-[18px] text-[#b45309]'}>
                    Payout · {r.periodFrozen ? 'signed' : 'not signed'}
                  </span>
                  {overpaid > MONEY_EPS ? <OverpaidChip amount={overpaid} /> : null}
                </>
              }
              openLabel="Fleet vs Driver"
              onOpen={() => onOpenPeriod?.(r)}
              trail={
                onOpenDriver || onOpenCloseWeek ? (
                  <button
                    type="button"
                    aria-label={`More actions for ${name}, ${weekLabel(r.periodAnchor, r.periodEnd)}`}
                    onClick={() => setMenuFor(r)}
                    className="-ml-2 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569]"
                  >
                    <MoreHorizontal className="h-5 w-5" aria-hidden />
                  </button>
                ) : null
              }
            />
          );
        })}
      </PhoneRowCard>
      <PhoneActionSheet
        open={menuFor != null}
        onOpenChange={(o) => !o && setMenuFor(null)}
        title={menuFor ? `${menuFor.driverName || menuFor.driverId} · ${weekLabel(menuFor.periodAnchor, menuFor.periodEnd)}` : 'Week'}
        actions={
          menuFor
            ? [
                ...(onOpenDriver ? [{ key: 'driver', label: 'Open driver', icon: <User className="h-5 w-5" />, tint: 'bg-[#e0e7ff] text-[#4f46e5]', onSelect: () => onOpenDriver(menuFor.driverId) }] : []),
                ...(onOpenCloseWeek ? [{ key: 'week', label: 'Open week', icon: <CalendarCheck className="h-5 w-5" />, tint: 'bg-[#e0f2fe] text-[#0284c7]', onSelect: () => onOpenCloseWeek(menuFor.periodAnchor) }] : []),
              ]
            : []
        }
      />
    </>
  );
}
