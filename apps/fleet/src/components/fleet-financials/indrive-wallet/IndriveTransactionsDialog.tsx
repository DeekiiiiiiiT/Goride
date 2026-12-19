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
import { StateError } from '../../business-finance/bfLook';
import { WChip, WalletDialog, cx, w, wDay, wj } from './walletUi';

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
      full
      testId="indrive-wallet-transactions"
      footer={
        <button type="button" className={w.btn} onClick={onClose}>
          Close
        </button>
      }
    >
      {feesQuery.isError ? (
        <StateError
          title="Couldn't load trip fees"
          message={feesQuery.error instanceof Error ? feesQuery.error.message : 'Check your connection and try again.'}
          onRetry={() => void feesQuery.refetch()}
        />
      ) : loading ? (
        <p role="status" className={cx('flex items-center gap-2 py-6 text-[15px]', w.slate)}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : rows.length === 0 ? (
        <div className={cx(w.panel, 'px-4 py-8 text-center text-[15px]', w.slate)}>{`No top-ups, bonuses or trip fees ${periodWord}.`}</div>
      ) : (
        <div>
          <div className={cx('hidden lg:grid grid-cols-[96px_1fr_130px_130px] gap-3 pb-2 text-[13px] font-semibold', w.quiet)}>
            <span>Day</span>
            <span>What</span>
            <span className="text-right">InDrive balance</span>
            <span className="text-right">Bonus balance</span>
          </div>
          <ul className="space-y-3 lg:space-y-0">
            {rows.map((x, i) => (
              <li
                key={`${x.kind}-${x.id}`}
                className={cx(
                  'grid grid-cols-2 items-center gap-x-3 gap-y-2 rounded-2xl border border-[#eef0f6] p-4 dark:border-slate-800',
                  'lg:grid-cols-[96px_1fr_130px_130px] lg:gap-y-1 lg:rounded-none lg:border-0 lg:border-[#eef0f6] lg:p-0 lg:py-3',
                  i > 0 && 'lg:border-t',
                )}
                data-testid="indrive-wallet-tx-row"
              >
                <span className={cx('col-span-2 text-[14px] tabular-nums lg:col-span-1', w.slate)}>{wDay(x.dayKey)}</span>
                <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 lg:col-span-1 lg:flex-nowrap">
                  <WChip tone={x.kind === 'bonus' ? 'teal' : x.kind === 'load' ? 'indigo' : 'grey'}>
                    {x.kind === 'bonus' ? 'Bonus' : x.kind === 'load' ? 'Top-up' : 'Trip fee'}
                  </WChip>
                  <span className="min-w-0 flex-1 text-[15px] lg:truncate">{x.detail}</span>
                  {canEdit && x.credit?.transactionId ? (
                    <button
                      type="button"
                      className={cx(w.btnDanger, '!px-4 lg:ml-auto')}
                      aria-label={x.kind === 'bonus' ? 'Delete bonus' : 'Delete top-up'}
                      onClick={() => onDelete(x.credit!)}
                    >
                      Delete
                    </button>
                  ) : null}
                </span>
                <span className={cx('text-[15px] font-semibold tabular-nums lg:text-right', x.main < 0 && w.rose)}>
                  <span className={cx('mr-1 text-[13px] font-normal lg:hidden', w.quiet)}>InDrive balance</span>
                  {signed(x.main)}
                </span>
                <span className={cx('text-right text-[15px] font-semibold tabular-nums', x.bonus < 0 ? w.rose : x.bonus > 0 && w.teal)}>
                  <span className={cx('mr-1 text-[13px] font-normal lg:hidden', w.quiet)}>Bonus</span>
                  {signed(x.bonus)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-3 border-t-2 border-[#e5e7ff] pt-3 lg:grid-cols-[96px_1fr_130px_130px] dark:border-slate-700">
            <span className="col-span-2 text-[15px] font-semibold">{`Change ${periodWord}`}</span>
            <span className="text-[15px] font-bold tabular-nums lg:text-right" data-testid="indrive-wallet-tx-main">
              {signed(totMain)}
            </span>
            <span className="text-right text-[15px] font-bold tabular-nums" data-testid="indrive-wallet-tx-bonus">
              {signed(totBonus)}
            </span>
          </div>
          <p className={cx(w.help, 'mt-3')}>
            A fee comes off the InDrive balance first; any part paid by the bonus shows in the Bonus line.
          </p>
        </div>
      )}
    </WalletDialog>
  );
}
