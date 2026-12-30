/**
 * Ledgers › Statement summary (Stitch ledgers_statement_summary_uber_whole_fleet, statement_summary_all_platforms,
 * statement_summary_one_driver, statement_summary_not_checked_yet…, statement_summary_no_statement_yet_loading_failed,
 * phone_390px_statement_summary).
 * Same reads as the old PlatformStatementSummary: getStatementSummary for this week and last week, getDriversRoster.
 */
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Download, FileText, Info, Lock, Printer, RotateCw } from 'lucide-react';
import { addIsoDays } from '@roam/finance-core';
import { api } from '../../../services/api';
import type { StatementPlatform, StatementSummary } from '../../../types/statementSummary';
import { useLedgerPeriod } from '../../../contexts/LedgerPeriodContext';
import { formatUpdatedHhMm } from '../../../utils/ledgerCursor';
import { Chip, cx, num, r, type Tone } from '../../reports/reportsUi';
import { ErrorBox, PillSwitch, Person, SelectBox, dayLabel, jmd } from '../ledgerUi';
import { Initials, PhoneSelect, SoftChip, deskCard, phoneCard, softPanel, useLedgerMore } from '../ledgerPhone';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters } from '../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard } from '../../business-finance/PhoneRow';

/** Phone: one half of the page at a time, picked in the page's row of tabs. */
export type StatementPart = 'apps' | 'drivers';

type OpenTollReconOpts = { startYmd: string; endYmd: string };
type Tab = StatementPlatform | 'all';

const HELP = {
  priority: 'Uber pays extra for priority trips. When the file has no priority line, Roam works it out from what is left over.',
  toll: 'Toll money Uber added on top of earnings. Open Toll Reconciliation to match it to the tolls paid.',
  adjustments: 'Money carried from an earlier week.',
  cash: 'Cash the rider paid the driver. The driver keeps it, so it comes off what Uber pays to the bank.',
};

export function hasActivity(row: StatementSummary): boolean {
  return (
    Math.abs(row.totalEarnings) > 0.009 ||
    Math.abs(row.cashCollected) > 0.009 ||
    Math.abs(row.tollRefund ?? row.platformTollCredits ?? 0) > 0.009 ||
    (row.tripCount ?? 0) > 0
  );
}

function openTrips(platform: string, status?: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('ledgerTab', 'trips');
  url.searchParams.set('platform', platform);
  url.searchParams.delete('page');
  if (status) url.searchParams.set('status', status);
  else url.searchParams.delete('status');
  // Keep the current page in history. A real popstate would read "/" as Dashboard.
  window.history.replaceState(window.history.state, '', url.toString());
  window.dispatchEvent(new Event('goride:ledger-nav'));
}

export function tieStateOf(s: StatementSummary): 'ties' | 'off' | 'not_checked' {
  if (s.tieState) return s.tieState;
  if (s.bankSource === 'computed') return 'not_checked';
  const gap = s.tieOutDifference ?? s.payoutReconciliationGap;
  if (gap == null) return 'not_checked';
  return Math.abs(gap) < 0.01 ? 'ties' : 'off';
}

function TieChip({ s }: { s: StatementSummary }) {
  const t = tieStateOf(s);
  if (t === 'ties') return <Chip tone="green"><Check className="w-3.5 h-3.5" aria-hidden="true" /> Ties</Chip>;
  if (t === 'off')
    return (
      <Chip tone="amber">
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Off by {jmd(Math.abs(s.tieOutDifference ?? s.payoutReconciliationGap ?? 0))}
      </Chip>
    );
  return <Chip tone="grey">Not checked yet</Chip>;
}

const PLATFORM_TONE: Record<string, Tone> = { Uber: 'grey', InDrive: 'green', Roam: 'indigo' };

function netOf(s: StatementSummary): number {
  return s.netEarnings ?? s.bankTransfer;
}

function Delta({ n, money = true, what }: { n: number; money?: boolean; what: string }) {
  if (!n) return null;
  return (
    <span className={cx(r.small, n > 0 ? 'text-[#005338] dark:text-[#68dba9]' : 'text-[#ba1a1a] dark:text-[#ffb4ab]')}>
      {n > 0 ? '+' : '−'}
      {money ? jmd(Math.abs(n)) : num(Math.abs(n))}
      {what ? ` ${what}` : ''} vs last week
    </span>
  );
}

function SeeTrips({ onClick, label = 'See trips' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#c7c4d8] bg-[#ffffff] text-[13px] font-medium text-[#131b2e] hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] print:hidden"
    >
      {label} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  );
}

function HelpDot({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={text}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center justify-center w-11 h-11 -m-3 rounded-full text-[#777587] hover:text-[#131b2e] dark:hover:text-[#f8fafc]"
      >
        <Info className="w-4 h-4" />
      </button>
      {open ? (
        <span className={cx('absolute left-0 top-7 z-20 w-64 rounded-xl border border-[#c7c4d8] bg-[#ffffff] p-3 shadow-lg dark:bg-[#16161f] dark:border-[#2a2a35]', r.small)}>
          {text}
        </span>
      ) : null}
    </span>
  );
}

function Line({
  label,
  amount,
  sub,
  help,
  action,
  strong,
  className,
  text,
}: {
  label: string;
  amount?: number;
  sub?: boolean;
  help?: string;
  action?: React.ReactNode;
  strong?: boolean;
  className?: string;
  text?: string;
}) {
  return (
    <div className={cx('flex items-center justify-between gap-3 min-h-[44px] py-1', sub && 'pl-6')}>
      <span className={cx('flex flex-wrap items-center gap-2', strong ? 'font-semibold' : r.body)}>
        {label}
        {help ? <HelpDot text={help} /> : null}
        {action}
      </span>
      <span className={cx('tabular-nums whitespace-nowrap', strong && 'font-semibold', className)}>{text ?? jmd(amount ?? 0)}</span>
    </div>
  );
}

function Group({
  title,
  amount,
  open,
  onToggle,
  children,
  amountClass,
}: {
  title: string;
  amount: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  amountClass?: string;
}) {
  return (
    <div className="border-t border-[#c7c4d8]/60 dark:border-[#2a2a35] first:border-t-0 py-2">
      <button type="button" className="w-full flex items-center justify-between gap-3 min-h-[44px] max-md:min-h-12" onClick={onToggle} aria-expanded={open}>
        <span className="inline-flex items-center gap-2 font-semibold">
          {open ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />}
          {title}
        </span>
        <span className={cx('tabular-nums font-semibold', amountClass)}>{jmd(amount)}</span>
      </button>
      {open ? <div className="pl-6">{children}</div> : null}
    </div>
  );
}

function PlatformCard({
  s,
  prior,
  compact,
  onToll,
}: {
  s: StatementSummary;
  prior?: StatementSummary;
  compact: boolean;
  onToll: () => void;
}) {
  const onPhone = usePhoneFrame() !== null;
  const start = !compact && !onPhone;
  const [openG, setOpenG] = useState<Record<string, boolean>>(() => ({ fares: start, tips: start, refunds: start, payout: start }));
  const toggle = (k: string) => setOpenG((o) => ({ ...o, [k]: !o[k] }));
  const p = s.platform;
  const net = netOf(s);
  const toll = s.tollRefund ?? s.platformTollCredits ?? s.uberTollCredits ?? 0;
  const t = tieStateOf(s);
  const noFee = (p === 'Roam' || p === 'InDrive') && !s.commissionRecorded;
  const d = prior
    ? { earnings: (s.totalEarnings || 0) - (prior.totalEarnings || 0), net: net - netOf(prior), trips: (s.tripCount ?? 0) - (prior.tripCount ?? 0) }
    : null;
  const fares = (s.fare ?? s.netFare ?? 0) + (s.cancellation ?? 0) + (s.timeAtStop ?? 0) + (s.priority ?? 0) + (s.waitTime ?? 0);

  return (
    <article className={cx(phoneCard, 'statement-print lg:p-6')} data-testid={`statement-${p}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Chip tone={PLATFORM_TONE[p] || 'grey'}>{p}</Chip>
          <button type="button" className="inline-flex items-center min-h-[44px] px-3 rounded-lg border border-[#c7c4d8] bg-[#ffffff] text-[13px] font-medium text-[#131b2e] hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] print:pointer-events-none" onClick={() => openTrips(p)}>
            {num(s.tripCount ?? 0)} {s.tripCount === 1 ? 'trip' : 'trips'}
            {s.distanceKm ? ` · ${num(s.distanceKm, 1)} km` : ''}
          </button>
          {s.driverName ? <span className={r.label}>{s.driverName}</span> : null}
        </div>
        <div className="text-right space-y-1">
          <TieChip s={s} />
          {p === 'Uber' && s.actualDeposit != null ? (
            <p className={cx(r.small, r.muted)}>
              Bank deposit {jmd(s.actualDeposit)}
              {s.actualDepositDate ? ` on ${dayLabel(s.actualDepositDate)}` : ''}
            </p>
          ) : p === 'Uber' && t === 'not_checked' ? (
            <p className={cx(r.small, r.muted)}>No Uber bank deposit found for this week yet</p>
          ) : p === 'InDrive' ? (
            <p className={cx(r.small, r.muted)}>InDrive pays no bank deposit; drivers keep the cash</p>
          ) : null}
          {t === 'ties' && s.importFileHash ? <p className={cx(r.xs, r.muted)}>File {String(s.importFileHash).slice(0, 6)}</p> : null}
        </div>
      </header>

      <div className="grid gap-4 max-md:my-3 max-md:grid-cols-3 max-md:gap-2 max-md:py-3 sm:grid-cols-3 py-5 my-4 border-y border-[#c7c4d8]/60 dark:border-[#2a2a35]">
        <div>
          <p className={cx(r.small, r.muted)}>{p === 'Uber' ? 'Total earnings' : 'Fares'}</p>
          <p className="text-[28px] leading-9 max-md:text-[15px] max-md:leading-6 font-semibold tabular-nums">{jmd(s.totalEarnings)}</p>
          {d ? (
            <p className="flex flex-wrap gap-x-2">
              <Delta n={d.earnings} what="" />
              <Delta n={d.trips} money={false} what="trips" />
            </p>
          ) : null}
        </div>
        <div>
          <p className={cx(r.small, r.muted)}>Cash drivers kept</p>
          <p className="text-[28px] leading-9 max-md:text-[15px] max-md:leading-6 font-semibold tabular-nums text-[#4f46e5] dark:text-[#a5b4fc]">{jmd(s.cashCollected)}</p>
        </div>
        <div>
          <p className={cx(r.small, r.muted)}>{p === 'Uber' ? 'Paid to bank' : p === 'Roam' ? 'Net to fleet' : 'Net income'}</p>
          <p className="text-[28px] leading-9 max-md:text-[15px] max-md:leading-6 font-semibold tabular-nums">{noFee ? '—' : jmd(net)}</p>
          {noFee ? <p className={cx(r.small, r.muted)}>{p === 'InDrive' ? 'Service fee not recorded' : 'No commission recorded'}</p> : d ? <Delta n={d.net} what="" /> : null}
          {s.bankSource === 'computed' && !noFee ? <p className={cx(r.small, r.muted)}>Worked out from driver payments</p> : null}
        </div>
      </div>

      {p === 'Uber' ? (
        <div>
          <Group title="Fares" amount={fares} open={openG.fares} onToggle={() => toggle('fares')}>
            <Line label="Fare" amount={s.fare ?? s.netFare} action={<SeeTrips onClick={() => openTrips(p)} />} />
            <Line label="Cancellation" amount={s.cancellation ?? 0} action={<SeeTrips onClick={() => openTrips(p, 'Cancelled')} />} />
            <Line label="Time at stop" amount={s.timeAtStop ?? 0} />
            <Line label={s.prioritySource === 'residual' ? 'UberX Priority (worked out)' : 'UberX Priority'} amount={s.priority ?? 0} help={HELP.priority} />
            <Line label="Wait time at pick-up" amount={s.waitTime ?? 0} />
          </Group>
          <Group title="Tips" amount={s.tips} open={openG.tips} onToggle={() => toggle('tips')}>
            <Line label="Extra (tip given by rider)" amount={s.tips} action={<SeeTrips onClick={() => openTrips(p)} />} />
          </Group>
          <Group title="Refunds" amount={toll} open={openG.refunds} onToggle={() => toggle('refunds')}>
            <Line label="Toll refund" amount={toll} help={HELP.toll} action={<SeeTrips label="Open Toll Reconciliation" onClick={onToll} />} />
          </Group>
          {Math.abs(s.periodAdjustments ?? 0) > 0.009 ? (
            <div className="border-t border-[#c7c4d8]/60 dark:border-[#2a2a35] py-2">
              <Line label="Adjustments from earlier weeks" amount={s.periodAdjustments} help={HELP.adjustments} strong />
              {(s.carriedFromWeeks ?? []).map((w) => (
                <p key={w} className={cx(r.small, r.muted, 'pl-6')}>
                  Carried from week {w}
                </p>
              ))}
            </div>
          ) : null}
          <Group title="Payout" amount={net} open={openG.payout} onToggle={() => toggle('payout')}>
            <Line label="Cash collected" text={jmd(-Math.abs(s.cashCollected))} className="text-[#4f46e5] dark:text-[#a5b4fc]" help={HELP.cash} />
            <div className="border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
              <Line label="Net earnings (paid to bank)" amount={net} strong />
            </div>
          </Group>
        </div>
      ) : (
        <div>
          <Line label="Fare" amount={s.totalEarnings} action={<SeeTrips onClick={() => openTrips(p)} />} />
          {p === 'Roam' ? <Line label="Tips" amount={s.tips} /> : null}
          {p === 'InDrive' ? (
            s.commissionRecorded ? (
              <Line label="InDrive service fee" text={jmd(-Math.abs(s.platformFee ?? 0))} />
            ) : (
              <Line label="InDrive service fee" text="Not recorded" className={r.muted} />
            )
          ) : s.commissionRecorded ? (
            <Line label="Commission" text={jmd(-Math.abs(s.platformFee ?? 0))} />
          ) : (
            <Line label="Commission" text="None recorded" className={r.muted} />
          )}
          {!noFee ? (
            <div className="border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
              <Line label={p === 'Roam' ? 'Net to fleet' : 'Net income'} amount={net} strong />
            </div>
          ) : null}
        </div>
      )}

      {t !== 'ties' && s.importedAt ? (
        <p className={cx(r.small, r.muted, 'mt-3')}>Last import {new Date(s.importedAt).toLocaleString('en-GB', { timeZone: 'America/Jamaica' })}</p>
      ) : null}
    </article>
  );
}

export function StatementSummaryView({
  onOpenTollRecon,
  phonePart = 'apps',
}: { onOpenTollRecon?: (opts: OpenTollReconOpts) => void; phonePart?: StatementPart } = {}) {
  const onPhone = usePhoneFrame() !== null;
  const { period } = useLedgerPeriod();
  const [tab, setTab] = useState<Tab>('Uber');
  const [scope, setScope] = useState<'fleet' | 'driver'>('fleet');
  const [driverId, setDriverId] = useState('');
  const startDate = period.startDate;
  const endDate = period.endDate;
  const prevStart = startDate ? addIsoDays(startDate, -7) : '';
  const prevEnd = endDate ? addIsoDays(endDate, -7) : '';
  const scopedDriver = scope === 'driver' && driverId ? driverId : undefined;

  const rosterQuery = useQuery({
    queryKey: ['drivers-roster', 'ledgers-statement'],
    queryFn: () => api.getDriversRoster(),
    staleTime: 60_000,
  });
  const statementQuery = useQuery({
    queryKey: ['statement-summary', 'ledgers', startDate, endDate, scopedDriver ?? 'fleet'],
    queryFn: () => api.getStatementSummary({ platform: 'all', startDate, endDate, driverId: scopedDriver }),
    enabled: Boolean(startDate && endDate),
    staleTime: 30_000,
  });
  const priorQuery = useQuery({
    queryKey: ['statement-summary', 'ledgers', prevStart, prevEnd, scopedDriver ?? 'fleet'],
    queryFn: () => api.getStatementSummary({ platform: 'all', startDate: prevStart, endDate: prevEnd, driverId: scopedDriver }),
    enabled: Boolean(prevStart && prevEnd),
    staleTime: 30_000,
  });

  const summaries = (statementQuery.data?.summaries ?? []) as StatementSummary[];
  const driverRows = ((statementQuery.data as { drivers?: StatementSummary[] } | undefined)?.drivers ?? []) as StatementSummary[];
  const meta = statementQuery.data as { meta?: { weekClosed?: boolean; updatedAt?: string; last_entry_at?: string }; updatedAt?: string } | undefined;
  const weekClosed = Boolean(meta?.meta?.weekClosed);
  const updated = formatUpdatedHhMm(meta?.updatedAt || meta?.meta?.updatedAt || meta?.meta?.last_entry_at);
  const imported = summaries.some((row) => row.importFileHash || row.importedAt);
  const reconciled = summaries.some((row) => row.platform === 'Uber' && row.tieState === 'ties');
  const priorRows = (priorQuery.data?.summaries ?? []) as StatementSummary[];
  const roster = rosterQuery.data?.data ?? [];
  const nameById = useMemo(() => {
    const names = new Map<string, string>();
    for (const d of roster) {
      if (!d.name) continue;
      names.set(d.id, d.name);
      if (d.uberDriverId) names.set(d.uberDriverId, d.name);
      if (d.inDriveDriverId) names.set(d.inDriveDriverId, d.name);
    }
    return names;
  }, [roster]);

  const visible = useMemo(() => summaries.filter((row) => tab === 'all' || row.platform === tab), [summaries, tab]);
  const active = visible.filter(hasActivity);
  const quiet = visible.filter((row) => !hasActivity(row));
  const byDriver = driverRows.filter((row) => (tab === 'all' || row.platform === tab) && hasActivity(row));
  const anyActivity = summaries.some(hasActivity);
  const showDrivers = byDriver.length > 0 && scope === 'fleet' && !statementQuery.isLoading && !statementQuery.isError;
  const toll = () => startDate && endDate && onOpenTollRecon?.({ startYmd: startDate, endYmd: endDate });

  function downloadCsv() {
    const lines = ['platform,line,amount'];
    for (const row of active) {
      lines.push(`${row.platform},Total earnings,${row.totalEarnings}`);
      lines.push(`${row.platform},Fare,${row.fare ?? ''}`);
      lines.push(`${row.platform},Cancellation,${row.cancellation ?? ''}`);
      lines.push(`${row.platform},Time at stop,${row.timeAtStop ?? ''}`);
      lines.push(`${row.platform},UberX Priority,${row.priority ?? ''}`);
      lines.push(`${row.platform},Wait time,${row.waitTime ?? ''}`);
      lines.push(`${row.platform},Tip,${row.tips}`);
      lines.push(`${row.platform},Toll refund,${row.tollRefund ?? row.platformTollCredits ?? ''}`);
      lines.push(`${row.platform},Cash collected,${row.cashCollected}`);
      lines.push(`${row.platform},Net earnings,${netOf(row)}`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `statement-${startDate}-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Phone: downloads and Refresh sit in the page's ⋯ sheet.
  useLedgerMore('statement', {
    actions: [
      { id: 'csv', label: 'Download CSV', icon: <Download />, onClick: downloadCsv, disabled: !active.length },
      { id: 'pdf', label: 'Download PDF', icon: <Printer />, onClick: () => window.print(), disabled: !active.length },
      {
        id: 'refresh',
        label: 'Refresh',
        icon: <RotateCw />,
        onClick: () => {
          void statementQuery.refetch();
          void priorQuery.refetch();
        },
      },
    ],
  });

  return (
    <section className={cx(deskCard, 'lg:overflow-hidden space-y-4 lg:space-y-0', r.text)} data-testid="statement-summary">
      {updated && !statementQuery.isLoading ? <PhoneHelp text={`What the platforms paid this week, and what reached the bank. Updated ${updated}.`}>{null}</PhoneHelp> : null}
      <div className="flex flex-wrap items-start justify-between gap-4 max-md:hidden lg:px-8 lg:pt-8 lg:pb-6 lg:border-b border-[#c7c4d8]/60 dark:border-[#2a2a35]">
        <div className="flex items-start gap-3 lg:gap-4 min-w-0">
          <span className="inline-flex max-md:hidden items-center justify-center w-12 h-12 rounded-2xl bg-[#e2dfff] text-[#4f46e5] shrink-0 dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
            <FileText className="w-6 h-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={cx(r.h2, 'max-md:hidden max-lg:text-[22px] max-lg:leading-7 max-lg:font-bold')}>Statement summary</h2>
              <span className="inline-flex flex-wrap gap-1.5 lg:hidden">
                {imported ? <SoftChip>Imported</SoftChip> : null}
                {reconciled ? <SoftChip tone="green">Reconciled</SoftChip> : null}
                {weekClosed ? <SoftChip tone="amber">Closed week</SoftChip> : null}
              </span>
            </div>
            <p className={cx(r.body, r.muted, 'mt-1 max-md:hidden')}>What the platforms paid this week, and what reached the bank.</p>
          </div>
        </div>
        <div className="hidden lg:flex flex-wrap items-center gap-2 w-auto print:hidden">
          {imported ? <Chip tone="grey">Imported</Chip> : null}
          {reconciled ? <Chip tone="green">Reconciled</Chip> : null}
          {weekClosed ? (
            <Chip tone="amber">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Closed week
            </Chip>
          ) : null}
          <button type="button" className={r.btn} onClick={downloadCsv} disabled={!active.length}>
            <Download className="w-4 h-4" /> Download CSV
          </button>
          <button type="button" className={r.btn} onClick={() => window.print()} disabled={!active.length}>
            <Printer className="w-4 h-4" /> Download PDF
          </button>
        </div>
      </div>

      {onPhone && (imported || reconciled || weekClosed) ? (
        <div className="flex flex-wrap gap-1.5 print:hidden">
          {imported ? <SoftChip>Imported</SoftChip> : null}
          {reconciled ? <SoftChip tone="green">Reconciled</SoftChip> : null}
          {weekClosed ? <SoftChip tone="amber">Closed week</SoftChip> : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 max-md:hidden lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:px-8 lg:pt-6 print:hidden">
        <PhoneFilters
          active={tab !== 'Uber' || scope !== 'fleet'}
          onClear={() => {
            setTab('Uber');
            setScope('fleet');
          }}
          doneLabel="Show statement"
        >
        <PillSwitch<Tab>
          label="Statement platform"
          value={tab}
          onChange={setTab}
          fullOnPhone
          options={[
            { value: 'all', label: 'All' },
            { value: 'Uber', label: 'Uber' },
            { value: 'Roam', label: 'Roam' },
            { value: 'InDrive', label: 'InDrive' },
          ]}
        />
        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
          <PillSwitch
            label="Statement scope"
            value={scope}
            onChange={setScope}
            fullOnPhone
            options={[
              { value: 'fleet', label: 'Whole fleet' },
              { value: 'driver', label: 'One driver' },
            ]}
          />
          {scope === 'driver' ? (
            <>
              <div className="hidden lg:block">
                <SelectBox label="Driver" value={driverId} onChange={setDriverId}>
                  <option value="">Choose a driver</option>
                  {roster.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || d.id}
                    </option>
                  ))}
                </SelectBox>
              </div>
              <div className="lg:hidden">
                <PhoneSelect label="Driver" value={driverId} onChange={setDriverId}>
                  <option value="">Choose a driver</option>
                  {roster.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || d.id}
                    </option>
                  ))}
                </PhoneSelect>
              </div>
            </>
          ) : null}
          {updated && !statementQuery.isLoading ? <span className={cx(r.small, r.muted, 'max-md:hidden')}>Updated {updated}</span> : null}
        </div>
        </PhoneFilters>
      </div>

      <div hidden={onPhone && phonePart === 'drivers' && showDrivers} className="lg:px-8 lg:py-6 space-y-4">
        {!startDate || !endDate ? (
          <p className={cx(r.body, r.muted)}>Choose a pay week to see the statement.</p>
        ) : statementQuery.isError ? (
          <ErrorBox title="Couldn't load the statement" error={statementQuery.error} onRetry={() => void statementQuery.refetch()} />
        ) : statementQuery.isLoading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading statement">
            {[0, 1].map((i) => (
              <div key={i} className={cx(phoneCard, 'lg:p-6 space-y-4')}>
                <span className={cx(r.skeleton, 'block h-6 w-40')} />
                <span className={cx(r.skeleton, 'block h-10 w-full')} />
                <span className={cx(r.skeleton, 'block h-24 w-full')} />
              </div>
            ))}
          </div>
        ) : scope === 'driver' && !driverId ? (
          <p className={cx(r.body, r.muted)}>Choose a driver to see their statement.</p>
        ) : !anyActivity ? (
          <div className={cx(phoneCard, 'text-center py-8 lg:rounded-none lg:border-0 lg:bg-transparent dark:lg:bg-transparent lg:shadow-none')}>
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#e2dfff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
              <FileText className="w-6 h-6" aria-hidden="true" />
            </span>
            <h3 className={cx(r.h3, 'mt-4')}>No statement for this week yet</h3>
            <p className={cx(r.body, r.muted, 'mt-1 max-w-[520px] mx-auto')}>
              {dayLabel(startDate)} – {dayLabel(endDate)}. It shows here after the week's Uber file is uploaded in Week Reconciliation, or trips are logged.
            </p>
          </div>
        ) : (
          <>
            {active.map((row) => (
              <PlatformCard
                key={`${row.platform}-${tab}-${active.length > 1}`}
                s={row}
                prior={priorRows.find((x) => x.platform === row.platform)}
                compact={tab === 'all' && active.length > 1 && row.platform === 'Uber'}
                onToll={toll}
              />
            ))}
            {visible.length === 0 && tab !== 'all' ? (
              <div className={cx(phoneCard, 'lg:p-6 flex flex-wrap items-center gap-3')}>
                <Chip tone={PLATFORM_TONE[tab] || 'grey'}>{tab}</Chip>
                <span className={cx(r.body, r.muted)}>No {tab} trips or money this week</span>
              </div>
            ) : null}
            {quiet.map((row) => (
              <div key={row.platform} className={cx(phoneCard, 'lg:p-6 flex flex-wrap items-center gap-3')}>
                <Chip tone={PLATFORM_TONE[row.platform] || 'grey'}>{row.platform}</Chip>
                <span className={cx(r.body, r.muted)}>No {row.platform} trips or money this week</span>
              </div>
            ))}
          </>
        )}
      </div>

      {showDrivers && (!onPhone || phonePart === 'drivers') ? (
        <div className="lg:px-8 lg:pb-8">
          <h3 className={cx(r.h3, 'mb-3 max-md:hidden')}>By driver</h3>
          <div className="hidden lg:block overflow-x-auto rounded-2xl border border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            <table className="w-full min-w-[760px]">
              <thead className="bg-[#f2f3ff] dark:bg-[#1f1f2a]">
                <tr>
                  <th className={cx(r.th, 'first:pl-4')}>Driver</th>
                  <th className={r.th}>Platform</th>
                  <th className={cx(r.th, 'text-right')}>Earnings</th>
                  <th className={cx(r.th, 'text-right')}>Cash kept</th>
                  <th className={cx(r.th, 'text-right')}>Paid to bank</th>
                  <th className={cx(r.th, 'text-right last:pr-4')}>Ties?</th>
                </tr>
              </thead>
              <tbody>
                {byDriver.map((row) => (
                  <tr key={`${row.driverId}-${row.platform}`} className={r.row}>
                    <td className={cx(r.td, 'first:pl-4')}>
                      <Person name={row.driverName || nameById.get(row.driverId ?? '') || row.driverId || 'Unknown driver'} />
                    </td>
                    <td className={r.td}>
                      <Chip tone={PLATFORM_TONE[row.platform] || 'grey'}>{row.platform}</Chip>
                    </td>
                    <td className={cx(r.td, 'text-right tabular-nums')}>{jmd(row.totalEarnings)}</td>
                    <td className={cx(r.td, 'text-right tabular-nums text-[#4f46e5] dark:text-[#a5b4fc]')}>{jmd(row.cashCollected)}</td>
                    <td className={cx(r.td, 'text-right tabular-nums')}>{jmd(netOf(row))}</td>
                    <td className={cx(r.td, 'text-right last:pr-4')}>
                      <TieChip s={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {onPhone ? (
            <PhoneRowCard aria-label="By driver">
              {byDriver.map((row) => {
                const who = row.driverName || nameById.get(row.driverId ?? '') || 'Unknown driver';
                return (
                  <PhoneRow
                    key={`${row.driverId}-${row.platform}`}
                    testId="statement-driver-card"
                    lead={<Initials name={who} />}
                    title={who}
                    sub={
                      <>
                        {row.platform} · cash kept {jmd(row.cashCollected)}
                        <br />
                        {row.platform === 'InDrive' ? 'Net income' : 'To bank'} {jmd(netOf(row))}
                      </>
                    }
                    value={jmd(row.totalEarnings)}
                    under={<TieChip s={row} />}
                  />
                );
              })}
            </PhoneRowCard>
          ) : (
          <ul className="lg:hidden space-y-3" aria-label="By driver">
            {byDriver.map((row) => {
              const who = row.driverName || nameById.get(row.driverId ?? '') || row.driverId || 'Unknown driver';
              return (
                <li key={`${row.driverId}-${row.platform}`} className={cx(phoneCard, 'space-y-3')} data-testid="statement-driver-card">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <Initials name={who} />
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{who}</span>
                        <span className="block text-[13px] text-[#64748b] dark:text-slate-400">{row.platform}</span>
                      </span>
                    </span>
                    <TieChip s={row} />
                  </div>
                  <dl className={cx(softPanel, 'grid grid-cols-3 gap-2 px-3 py-2.5 text-[12px] text-[#64748b] dark:text-slate-400')}>
                    <div>
                      <dt>Earnings</dt>
                      <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{jmd(row.totalEarnings)}</dd>
                    </div>
                    <div>
                      <dt>Cash kept</dt>
                      <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-[#4f46e5] dark:text-[#a5b4fc]">{jmd(row.cashCollected)}</dd>
                    </div>
                    <div>
                      <dt>{row.platform === 'InDrive' ? 'Net income' : 'To bank'}</dt>
                      <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{jmd(netOf(row))}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
