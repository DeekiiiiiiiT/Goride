/**
 * Informational dialog when residual settle-up is provisional (fuel/tolls not clear).
 * Log Cash is receipt-first and must NOT use this as a hard block — callers should
 * only open this for Pay residual or legacy paths, never to refuse a cash receipt.
 */
import React from 'react';
import { WeekGatePopup } from './PeriodFrozenDialog';

export type MoneyLockedDialogState = {
  weekKey: string;
  driverName?: string;
} | null;

export function MoneyLockedDialog({
  state,
  onOpenChange,
  onOpenCloseWeek,
  openLabel,
}: {
  state: MoneyLockedDialogState;
  onOpenChange: (open: boolean) => void;
  onOpenCloseWeek: (weekKey: string) => void;
  openLabel?: string;
}) {
  const weekKey = state?.weekKey?.slice(0, 10) || '';
  return (
    <WeekGatePopup
      open={!!state}
      onOpenChange={onOpenChange}
      tone="amber"
      title="Settlement residual still provisional"
      driverName={state?.driverName?.trim()}
      weekKey={weekKey}
      onOpenWeek={() => {
        if (weekKey) onOpenCloseWeek(weekKey);
      }}
      openLabel={openLabel}
      testId="residual-provisional-popup"
    >
      Fuel and toll reconciliation for this week is not finished yet, so who owes what may still change. You can still
      log cash tagged to this week — finish reconciliation when ready so the residual settles cleanly.
    </WeekGatePopup>
  );
}
