/**
 * WRA-16 / §4.1: how fresh the numbers are, on every Week Reconciliation page.
 * Behind the bell while all is well or updates are waiting; the page's red alert when the
 * calculator is paused (Close is off then).
 */
import React from 'react';
import type { ReconCalculatorStatus } from '../../../services/reconApi';
import { formatAgo, formatDay } from './weekListFormat';
import { PhoneAlert } from '../../phone/PhoneFrame';

export function ReconCalculatorBanner({
  calculator,
  lastComputedAt,
}: {
  calculator: ReconCalculatorStatus | null | undefined;
  /** The saved desk's time, when a week is open (falls back to the calculator's). */
  lastComputedAt?: string | null;
}) {
  const computedAt = lastComputedAt ?? calculator?.lastComputedAt ?? null;
  const ago = formatAgo(computedAt);

  if (calculator?.paused) {
    const since = calculator.pausedSince ? formatDay(calculator.pausedSince.slice(0, 10)) : null;
    return (
      <PhoneAlert
        id="recon-calculator"
        tone="danger"
        title={`Calculator paused${since ? ` since ${since}` : ''}${computedAt ? ` — numbers last updated ${formatDay(computedAt.slice(0, 10))}` : ''}.`}
        body={`${calculator.pendingUnits > 0 ? `${calculator.pendingUnits} changes waiting. ` : ''}Close week stays off until it is running again.`}
        wide="header"
      />
    );
  }

  if (calculator && calculator.pendingUnits > 0) {
    return (
      <PhoneAlert
        id="recon-calculator"
        count={false}
        title={`Updating ${calculator.pendingUnits} ${calculator.pendingUnits === 1 ? 'change' : 'changes'}…`}
        body={ago ? `Numbers as of ${ago}.` : undefined}
        wide="bell"
      />
    );
  }

  return (
    <PhoneAlert id="recon-calculator" wide="bell" count={false} title={ago ? `Numbers updated ${ago}` : 'Numbers are up to date'} />
  );
}
