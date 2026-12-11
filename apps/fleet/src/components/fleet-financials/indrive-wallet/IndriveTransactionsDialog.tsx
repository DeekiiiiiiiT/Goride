/**
 * One driver's InDrive wallet transactions for the chosen dates: top-ups, bonuses and the
 * InDrive fee on each cash trip, with which balance each one came off.
 * Opened from "View transactions" on the driver card (in-app overlay, never a browser pop-up).
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Loader2 } from 'lucide-react';
import { api } from '../../../services/api';
import type { LedgerEntry } from '../../../types/data';
import { CardError } from '../../reports/reportsUi';
import { WChip, WalletDialog, cx, r, w, wDay, wj } from './walletUi';

export type WalletCreditItem = {
  id: string;
  dayKey: string;
  amount: number;
  note: string;
  kind: 'load' | 'bonus';
  transactionId?: string;
};

export type WalletTxRow = {
  id: string;
  dayKey: string;
  kind: 'load' | 'bonus' | 'fee';
  detail: string;
  /** Change to the InDrive balance (negative = taken off). */
  main: number;
  /** Change to the bonus balance (negative = taken off). */
  bonus: number;
  credit?: WalletCreditItem;
};

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The fee each cash InDrive trip took from the wallet, the same way the wallet adds up:
 * bonus part = bonusFee; InDrive balance part = fare − what the driver kept (none when the bonus paid it all,
 * none on Card trips). A reversal (deleted trip) gives back what its trip took.
 */
export function tripFeeRows(entries: LedgerEntry[]): WalletTxRow[] {
  const out: WalletTxRow[] = [];
  for (const e of entries) {
    if (e.eventType !== 'fare_earning') continue;
    const m = (e.metadata || {}) as Record<string, unknown>;
    const pay = String(e.paymentMethod || m.paymentMethod || '').toLowerCase();
    const reversal = m.reversal === true || m.reversal === 'true';
    const gross = Math.abs(num(e.grossAmount || m.grossAmount));
    const net = Math.abs(num(e.netAmount));
    const fromBonus = r2(Math.max(0, num(m.bonusFee)));
    const allBonus = m.feePaidFrom === 'bonus';
    // Same rule as the wallet: every payment except Card takes the fee off the InDrive balance.
    const fromMain = pay !== 'card' && !allBonus ? r2(Math.max(0, gross - net)) : 0;
    if (fromMain <= 0.005 && fromBonus <= 0.005) continue;
    const fee = r2(fromMain + fromBonus);
    const sign = reversal ? 1 : -1;
    const pct = gross > 0 ? ` (${r2((fee / gross) * 100)}%)` : '';
    out.push({
      id: e.id,
      dayKey: String(e.date || '').split('T')[0],
      kind: 'fee',
      detail: `${reversal ? 'Trip removed — fee given back · ' : ''}Trip fare ${wj(gross)} · fee ${wj(fee, true)}${pct}`,
      main: sign * fromMain,
      bonus: sign * fromBonus,
    });
  }
  return out;
}

export function creditRows(credits: WalletCreditItem[]): WalletTxRow[] {
  return credits.map((c) => ({
    id: c.id,
    dayKey: c.dayKey,
    kind: c.kind,
    detail: c.note || (c.kind === 'bonus' ? 'Bonus from InDrive' : 'Money put on the InDrive app'),
    main: c.kind === 'load' ? c.amount : 0,
    bonus: c.kind === 'bonus' ? c.amount : 0,
    credit: c,
  }));
}

async function fetchTripFees(driverId: string, from: string, to: string): Promise<LedgerEntry[]> {
  const all: LedgerEntry[] = [];
  let cursor: string | undefined;
  for (let p = 0; p < 20; p++) {
    const res = await api.getLedgerEntries({
      driverIds: [driverId],
      startDate: from,
      endDate: to,
      eventTypes: ['fare_earning'],
      platform: 'InDrive',
      limit: 200,
      cursor,
      sortBy: 'date',
      sortDir: 'desc',
    });
    all.push(...(res.data || []));
    if (!res.hasMore || !res.data?.length || !res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return all;
}

const signed = (n: number) => (Math.abs(n) < 0.005 ? '—' : `${n > 0 ? '+' : '−'}${wj(Math.abs(n), true)}`);

export function IndriveTransactionsDialog({
  driverId,
  driverName,
  from,
  to,
  periodWord,
  credits,
  creditsLoading,
  canEdit,
  onDelete,
  onClose,
}: {
  driverId: string;
  driverName: string;
  from: string;
  to: string;
  periodWord: string;
  credits: WalletCreditItem[];
  creditsLoading?: boolean;
  canEdit: boolean;
  onDelete: (c: WalletCreditItem) => void;
  onClose: () => void;
}) {
  const feesQuery = useQuery({
    queryKey: ['indrive-wallet-center', 'trip-fees', driverId, from, to],
    queryFn: () => fetchTripFees(driverId, from, to),
  });
  const rows = [...creditRows(credits), ...tripFeeRows(feesQuery.data || [])].sort(
    (a, b) => b.dayKey.localeCompare(a.dayKey) || a.kind.localeCompare(b.kind),
  );
  const totMain = r2(rows.reduce((s, x) => s + x.main, 0));
  const totBonus = r2(rows.reduce((s, x) => s + x.bonus, 0));
  const loading = feesQuery.isLoading || creditsLoading;

  return (
    <WalletDialog
      title={`${driverName}'s transactions`}
      subtitle={`Top-ups, bonuses and InDrive's fee on each cash trip ${periodWord}.`}
      icon={<Eye className="w-5 h-5" />}
      iconClass={w.indigoTile}
      onClose={onClose}
      width={760}
      testId="indrive-wallet-transactions"
      footer={
        <button type="button" className={cx(w.btn, 'min-h-[48px] px-6')} onClick={onClose}>
          Close
        </button>
      }
    >
      {feesQuery.isError ? (
        <CardError title="Trip fees" error={feesQuery.error} onRetry={() => void feesQuery.refetch()} />
      ) : loading ? (
        <p className={cx(r.body, r.muted, 'flex items-center gap-2 py-6')}>
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : rows.length === 0 ? (
        <p className={cx(r.body, r.muted, 'py-6')}>{`No top-ups, bonuses or trip fees ${periodWord}.`}</p>
      ) : (
        <div>
          <div className={cx(r.small, r.muted, 'hidden sm:grid grid-cols-[88px_1fr_110px_110px] gap-3 pb-2')}>
            <span>Day</span>
            <span>What</span>
            <span className="text-right">InDrive balance</span>
            <span className="text-right">Bonus balance</span>
          </div>
          <ul>
            {rows.map((x, i) => (
              <li
                key={`${x.kind}-${x.id}`}
                className={cx('grid grid-cols-2 sm:grid-cols-[88px_1fr_110px_110px] gap-x-3 gap-y-1 py-3 items-center', i > 0 && r.row)}
                data-testid="indrive-wallet-tx-row"
              >
                <span className={cx(r.body, r.muted, 'tabular-nums')}>{wDay(x.dayKey)}</span>
                <span className="flex items-center gap-2 min-w-0 col-span-2 sm:col-span-1 order-first sm:order-none">
                  <WChip tone={x.kind === 'bonus' ? 'teal' : x.kind === 'load' ? 'indigo' : 'grey'}>
                    {x.kind === 'bonus' ? 'Bonus' : x.kind === 'load' ? 'Top-up' : 'Trip fee'}
                  </WChip>
                  <span className={cx(r.body, 'truncate')}>{x.detail}</span>
                  {canEdit && x.credit?.transactionId ? (
                    <button
                      type="button"
                      className={cx(w.btnDanger, 'px-3 ml-auto')}
                      aria-label={x.kind === 'bonus' ? 'Delete bonus' : 'Delete top-up'}
                      onClick={() => onDelete(x.credit!)}
                    >
                      Delete
                    </button>
                  ) : null}
                </span>
                <span className={cx('text-[15px] font-semibold tabular-nums sm:text-right', x.main < 0 && r.red)}>
                  <span className={cx(r.small, r.muted, 'sm:hidden mr-1 font-normal')}>InDrive</span>
                  {signed(x.main)}
                </span>
                <span className={cx('text-[15px] font-semibold tabular-nums text-right', x.bonus < 0 ? r.red : x.bonus > 0 && w.teal)}>
                  <span className={cx(r.small, r.muted, 'sm:hidden mr-1 font-normal')}>Bonus</span>
                  {signed(x.bonus)}
                </span>
              </li>
            ))}
          </ul>
          <div className={cx('grid grid-cols-2 sm:grid-cols-[88px_1fr_110px_110px] gap-3 pt-3 mt-1 border-t-2 border-[#e2e8f0] dark:border-[#2a2a35]')}>
            <span className={cx(r.body, 'font-semibold col-span-2 sm:col-span-2')}>{`Change ${periodWord}`}</span>
            <span className="text-[15px] font-semibold tabular-nums sm:text-right" data-testid="indrive-wallet-tx-main">
              {signed(totMain)}
            </span>
            <span className="text-[15px] font-semibold tabular-nums text-right" data-testid="indrive-wallet-tx-bonus">
              {signed(totBonus)}
            </span>
          </div>
        </div>
      )}
    </WalletDialog>
  );
}
