import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CalendarCheck, Check, Clock, MoreHorizontal, X } from 'lucide-react';
import { PhoneRow } from '../../../../business-finance/PhoneRow';
import { PhoneActionSheet } from '../../../../drivers/look/PhoneActionSheet';
import { PhoneHelp, usePhoneFrame } from '../../../../phone/PhoneFrame';
import { PhoneFilters, PhoneStats } from '../../../../phone/PhoneStats';
import type { TollV2CommandIntent, TollV2DisputeRow } from '../types';
import { fmtTollMinor } from '../tollV2Format';
import {
  daysLeftText,
  disputeMoneyLine,
  disputeOwedChip,
  disputeStateChip,
  disputeTitle,
  disputeTripPill,
  type DisputeChip,
} from '../tollV2Parts';
import { useTollV2Commands } from '../useTollV2Commands';
import { Skeleton } from '../../../../ui/skeleton';
import { ListSkeleton } from '../../../../ui/LoadingSkeletons';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../../../ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../../../ui/sheet';
import { useIsMobile } from '../../../../ui/use-mobile';
import { cn } from '../../../../ui/utils';
import {
  btn,
  Grabber,
  headingFont,
  inputCls,
  labelCls,
  MCard,
  Panel,
  rowBtn,
  StateError,
} from '../../../settlements/settlementsLook';
import { disputeTiles, TOLL_V2_DISPUTES_KEY, useTollV2Disputes } from './useTollV2Disputes';

const TONE: Record<DisputeChip['tone'], string> = {
  amber: 'bg-[#fef3c7] text-[#b45309]',
  blue: 'bg-[#ede9fe] text-[#6d28d9]',
  red: 'bg-[#ffe4e6] text-[#be123c]',
  green: 'bg-[#d1fae5] text-[#047857]',
  grey: 'bg-[#f1f5f9] text-[#334155]',
};

const FIRST_ROWS = 6;

const INTRO = 'Tolls Uber paid short. The driver asks Uber for the rest from the Roam Driver app.';

/** "Week of 9 Nov" for the week the toll belongs to. */
export function weekChip(weekKey: string | null | undefined): string | null {
  if (!weekKey) return null;
  const d = new Date(`${weekKey}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return `Week of ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)}`;
}

/** Driver Settlements → Disputes (UI2, audit C3): every open dispute of every driver. No Refund received here. */
export function DriverDisputesTab({ onOpenWeek }: { onOpenWeek: (weekKey: string) => void }) {
  const queryClient = useQueryClient();
  const onPhone = usePhoneFrame() !== null;
  const query = useTollV2Disputes();
  const { runCommand, busy, approvalAsk } = useTollV2Commands('');
  const [driver, setDriver] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [lostFor, setLostFor] = useState<TollV2DisputeRow | null>(null);

  const active = query.data?.active ?? [];
  const byDriver = query.data?.byDriver ?? [];
  const tiles = useMemo(() => disputeTiles(active), [active]);
  const rows = driver ? active.filter((r) => r.driverId === driver) : active;
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const picked = driver ? byDriver.find((b) => b.driverId === driver) : null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: TOLL_V2_DISPUTES_KEY });

  const closeLost = async (d: TollV2DisputeRow) => {
    try {
      const res = await runCommand('close_dispute_lost', { dispute_id: d.id, expected_dispute_version: d.version });
      await refresh();
      if (res === null) return;
      setLostFor(null);
      toast.success('Dispute closed as lost');
    } catch {
      /* error toast shown by runCommand */
    }
  };

  if (query.isLoading) {
    // First load: keep the intro; tiles and the list wait.
    return (
      <div className="flex flex-col gap-5" aria-busy="true">
        <Intro />
        <div className="grid grid-cols-3 gap-3 md:gap-6">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-[20px] md:h-36 md:rounded-[24px]" />
          ))}
        </div>
        <ListSkeleton rows={4} itemClassName="h-24 rounded-[24px]" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-col gap-5">
        <Intro />
        <StateError
          title="Disputes could not be loaded."
          message="Check your connection and try again."
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 md:gap-6" data-testid="toll-v2-disputes-tab">
      <Intro />

      <PhoneStats
        items={[
          { label: 'To send', value: <CountAndMoney t={tiles.toSend} /> },
          { label: 'Waiting on Uber', value: <CountAndMoney t={tiles.sent} /> },
          { label: 'Late', value: <CountAndMoney t={tiles.late} />, tone: tiles.late.count > 0 ? 'bad' : undefined },
        ]}
      >
      <div className="grid grid-cols-3 gap-3 md:gap-6">
        <Tile label="To send" t={tiles.toSend} tone="violet" testId="toll-v2-tab-tile-to-send" />
        <Tile label="Sent, waiting on Uber" t={tiles.sent} tone="sky" testId="toll-v2-tab-tile-sent" />
        <Tile
          label="Late"
          t={tiles.late}
          tone="rose"
          testId="toll-v2-tab-tile-late"
          help="Late counts the sent disputes that are overdue."
        />
      </div>
      </PhoneStats>

      {active.length === 0 ? (
        <MCard className="flex flex-col items-center gap-3 py-12 text-center" data-testid="toll-v2-disputes-tab-empty">
          <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-[#d1fae5]">
            <Check className="h-7 w-7 text-[#047857]" />
          </span>
          <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
            No open disputes
          </p>
          <p className="max-w-md text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">
            When Uber pays back less than a toll, a dispute opens here by itself and the driver sees it in the Roam Driver app.
          </p>
        </MCard>
      ) : (
        <>
          <PhoneFilters active={driver !== null} onClear={() => setDriver(null)} doneLabel="Show disputes">
          <div className="flex items-center justify-between gap-4">
            <div
              className="max-md:mx-0 max-md:flex-wrap max-md:px-0 -mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"
              role="tablist"
              aria-label="Drivers"
            >
              <DriverChip label="All drivers" count={active.length} on={driver === null} onClick={() => setDriver(null)} />
              {byDriver.map((b) => (
                <DriverChip
                  key={b.driverId}
                  label={b.driverName || 'Driver'}
                  count={b.toSend + b.sent}
                  late={b.late > 0}
                  on={driver === b.driverId}
                  onClick={() => setDriver(b.driverId)}
                />
              ))}
            </div>
            <p className="hidden shrink-0 text-[14px] text-[#64748b] lg:block dark:text-slate-400">Pick a driver to filter disputes</p>
          </div>
          </PhoneFilters>

          {picked ? (
            <Panel className="border border-[#e0e7ff] px-5 py-4 max-md:px-4 max-md:py-2 dark:border-slate-700">
              <div data-testid="toll-v2-disputes-driver-card">
                <p className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{picked.driverName || 'Driver'}</p>
                <p className="text-[15px] text-[#475569] dark:text-slate-300">
                  {picked.toSend + picked.sent} open · {fmtTollMinor(picked.leftMinor)} still owed by Uber
                  {picked.late > 0 ? ` · ${picked.late} late` : ''}
                </p>
              </div>
            </Panel>
          ) : null}

          <ul className={onPhone ? PHONE_LIST : 'flex flex-col gap-4'}>
            {shown.map((d) => (
              <DisputeRow
                key={d.id}
                d={d}
                busy={busy}
                onLost={() => setLostFor(d)}
                onOpenWeek={() => d.chargeWeekKey && onOpenWeek(d.chargeWeekKey)}
              />
            ))}
          </ul>
          {rows.length > FIRST_ROWS && !showAll ? (
            <div className="flex justify-center">
              <button type="button" className={btn.secondary} onClick={() => setShowAll(true)}>
                Show all {rows.length} disputes
              </button>
            </div>
          ) : null}
        </>
      )}

      <LostPopup
        dispute={lostFor}
        busy={busy}
        onOpenChange={(o) => !o && setLostFor(null)}
        onConfirm={() => lostFor && void closeLost(lostFor)}
      />
      <ApprovalReasonPopup
        intent={approvalAsk?.intent ?? null}
        amountMinor={approvalAsk?.amountMinor ?? null}
        onDone={(reason) => approvalAsk?.resolve(reason)}
      />
    </div>
  );
}

const PHONE_LIST =
  'divide-y divide-[#f0f2f8] overflow-hidden rounded-[20px] border border-[#e9ecf5] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

function CountAndMoney({ t }: { t: { count: number; amountMinor: number } }) {
  return (
    <>
      {t.count}
      <span className="block text-[13px] font-medium leading-[18px]">{fmtTollMinor(t.amountMinor)}</span>
    </>
  );
}

function Intro() {
  if (usePhoneFrame()) return <PhoneHelp text={`${INTRO} Late counts the sent disputes that are overdue.`} />;
  return <p className="text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">{INTRO}</p>;
}

const tileTone = {
  violet: { dot: 'bg-[#7c3aed]', text: 'text-[#0b1026] dark:text-slate-50' },
  sky: { dot: 'bg-[#0369a1]', text: 'text-[#0b1026] dark:text-slate-50' },
  rose: { dot: '', text: 'text-[#be123c] dark:text-rose-300' },
} as const;

function Tile({
  label,
  t,
  tone,
  testId,
  help,
}: {
  label: string;
  t: { count: number; amountMinor: number };
  tone: keyof typeof tileTone;
  testId: string;
  help?: string;
}) {
  const zero = t.count === 0;
  const c = tileTone[tone];
  const red = tone === 'rose' && !zero;
  return (
    <div
      className="flex min-w-0 flex-col justify-between gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:rounded-[24px] md:p-7 dark:border-slate-800 dark:bg-slate-900"
      data-testid={testId}
    >
      <span
        className={cn(
          'flex items-start gap-2 text-[13px] font-semibold leading-[18px] md:text-[15px] md:leading-5',
          red ? 'text-[#be123c] dark:text-rose-300' : 'text-[#475569] dark:text-slate-300',
        )}
      >
        {tone === 'rose' ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <span aria-hidden className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', c.dot)} />
        )}
        {label}
      </span>
      <span className={cn('flex flex-wrap items-baseline gap-x-1.5 tabular-nums', zero ? 'text-[#64748b] dark:text-slate-400' : c.text)}>
        <span className="text-[24px] font-extrabold leading-8 md:text-[32px] md:leading-10" style={headingFont}>
          {t.count}
        </span>
        <span className="text-[14px] font-semibold md:text-[18px]">· {fmtTollMinor(t.amountMinor)}</span>
      </span>
      {help ? <span className="hidden text-[13px] leading-[18px] text-[#64748b] md:block dark:text-slate-400">{help}</span> : null}
    </div>
  );
}

function DriverChip({
  label,
  count,
  late,
  on,
  onClick,
}: {
  label: string;
  count: number;
  late?: boolean;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn(
        'flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition',
        on
          ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
          : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
      )}
      data-testid={`toll-v2-driver-chip-${label}`}
    >
      {late ? <span className="h-2 w-2 rounded-full bg-[#e11d48]" aria-label="has a late dispute" /> : null}
      {label}
      <span
        className={cn(
          'inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 text-[12px] font-bold leading-5',
          on ? 'bg-white/20 text-white dark:bg-slate-900/20 dark:text-slate-900' : 'bg-[#eef0f6] text-[#334155] dark:bg-slate-800 dark:text-slate-300',
        )}
      >
        {count}
      </span>
    </button>
  );
}

function SoftChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-[#f1f5f9] px-3 py-1 text-[13px] font-medium leading-5 text-[#334155] dark:bg-slate-800 dark:text-slate-300',
        className,
      )}
    >
      {children}
    </span>
  );
}

function DisputeRow({
  d,
  busy,
  onLost,
  onOpenWeek,
}: {
  d: TollV2DisputeRow;
  busy: boolean;
  onLost: () => void;
  onOpenWeek: () => void;
}) {
  const chip = disputeStateChip(d);
  const days = daysLeftText(d);
  const trip = disputeTripPill(d);
  const week = weekChip(d.chargeWeekKey);
  const owedTone = d.state === 'sent' ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#e0f2fe] text-[#0369a1]';
  const [menu, setMenu] = useState(false);
  if (usePhoneFrame()) {
    return (
      <li data-testid={`toll-v2-tab-dispute-${d.id}`}>
        <PhoneRow
          title={d.driverName || disputeTitle(d)}
          sub={
            <>
              {d.driverName ? <span className="block">{disputeTitle(d)}</span> : null}
              {[d.plate, trip, week].filter(Boolean).join(' · ')}
              <span className="block">{disputeMoneyLine(d)}</span>
            </>
          }
          value={fmtTollMinor(d.leftMinor)}
          valueClass={d.state === 'sent' ? 'text-[#be123c]' : undefined}
          under={
            <>
              <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-semibold leading-4', TONE[chip.tone])} data-testid="toll-v2-tab-dispute-state">
                {chip.text}
              </span>
              {days && !d.windowClosed ? <span className={cn('text-[12px] leading-4', d.red ? 'font-semibold text-[#be123c]' : 'text-[#64748b]')}>{days}</span> : null}
            </>
          }
          onOpen={onOpenWeek}
          openLabel="Open week"
          trail={
            d.canLost ? (
              <button type="button" aria-label={`More actions for ${d.driverName || disputeTitle(d)}`} onClick={() => setMenu(true)} className="-ml-2 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569]">
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </button>
            ) : null
          }
        />
        <PhoneActionSheet
          open={menu}
          onOpenChange={setMenu}
          title={d.driverName || disputeTitle(d)}
          actions={[
            { key: 'week', label: 'Open week', icon: <CalendarCheck className="h-5 w-5" />, tint: 'bg-[#e0f2fe] text-[#0284c7]', onSelect: onOpenWeek },
            { key: 'lost', label: 'Close as lost', icon: <X className="h-5 w-5" />, tint: 'bg-[#ffe4e6] text-[#e11d48]', danger: true, disabled: busy, onSelect: onLost },
          ]}
        />
      </li>
    );
  }
  return (
    <li
      className="flex flex-col justify-between gap-4 rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:flex-row lg:items-center lg:p-7 dark:border-slate-800 dark:bg-slate-900"
      data-testid={`toll-v2-tab-dispute-${d.id}`}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center lg:gap-3">
          <span className="text-[14px] text-[#475569] lg:text-[18px] lg:font-bold lg:text-[#0b1026] dark:text-slate-300 lg:dark:text-slate-50" style={headingFont}>
            {disputeTitle(d)}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {d.plate ? (
              <span className="rounded-lg border border-[#d7dbe8] bg-[#f8f9fe] px-2 py-0.5 text-[13px] font-bold leading-5 text-[#0b1026] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                {d.plate}
              </span>
            ) : null}
            {d.driverName ? (
              <span className="text-[17px] font-bold text-[#0b1026] lg:text-[15px] lg:font-medium dark:text-slate-100">{d.driverName}</span>
            ) : null}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f5f6fe] px-4 py-3 lg:justify-start lg:bg-transparent lg:p-0 dark:bg-slate-800/60 lg:dark:bg-transparent">
          <span className="text-[15px] text-[#475569] dark:text-slate-300">{disputeMoneyLine(d)}</span>
          <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-semibold', owedTone)}>
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
            {disputeOwedChip(d)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {trip ? <SoftChip>{trip}</SoftChip> : null}
          <span
            className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold leading-5', TONE[chip.tone])}
            data-testid="toll-v2-tab-dispute-state"
          >
            {chip.text}
          </span>
          {days && !d.windowClosed ? (
            <SoftChip className={d.red ? '!bg-[#fff1f2] font-semibold !text-[#be123c]' : undefined}>
              <Clock className="h-3.5 w-3.5" aria-hidden /> {days}
            </SoftChip>
          ) : null}
          {week ? <SoftChip>{week}</SoftChip> : null}
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-3 lg:flex lg:items-center">
        <button type="button" className={cn(rowBtn.soft, '!h-12 lg:!h-11')} onClick={onOpenWeek} data-testid="toll-v2-tab-open-week">
          Open week
        </button>
        {d.canLost ? (
          <button type="button" className={cn(rowBtn.danger, '!h-12 lg:!h-11')} disabled={busy} onClick={onLost} data-testid="toll-v2-tab-lost">
            Lost
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Phone bottom sheet / desktop 480px pop-up with a test id on the content (Lost, approval reason). */
function DisputePopup({
  open,
  onOpenChange,
  title,
  testId,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  testId: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const phone = useIsMobile();
  const Title = phone ? SheetTitle : DialogTitle;
  const Description = phone ? SheetDescription : DialogDescription;
  const inner = (
    <div data-testid={testId}>
      {phone ? <Grabber /> : null}
      <div className="flex items-start justify-between gap-3">
        <Title className="!text-[20px] !font-bold !leading-7 !text-[#0b1026] dark:!text-slate-50" style={headingFont}>
          {title}
        </Title>
        <button
          type="button"
          aria-label="Close"
          onClick={() => onOpenChange(false)}
          className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <Description className="sr-only">{title}</Description>
      <div className="mt-4 space-y-4 text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">{children}</div>
      <div className={cn('mt-6 flex gap-3', phone ? 'flex-col-reverse' : 'justify-end')}>{footer}</div>
    </div>
  );
  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          hideCloseButton
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 bg-white !px-5 !pb-[max(24px,var(--safe-b))] !pt-3 dark:bg-slate-900"
        >
          {inner}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="gap-0 rounded-[28px] border-0 bg-white p-7 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:max-w-[480px] dark:bg-slate-900"
      >
        {inner}
      </DialogContent>
    </Dialog>
  );
}

function DisputeSummary({ d }: { d: TollV2DisputeRow }) {
  return (
    <Panel className="px-4 py-3">
      <p className="font-semibold text-[#0b1026] dark:text-slate-100">{disputeTitle(d)}</p>
      <p className="text-[14px]">{disputeMoneyLine(d)}</p>
      <p className="mt-1 font-bold text-[#0b1026] dark:text-slate-50">{fmtTollMinor(d.leftMinor)} still owed by Uber</p>
    </Panel>
  );
}

/** Close a dispute as lost: Keep waiting / Close as lost (solid rose). */
function LostPopup({
  dispute,
  busy,
  onOpenChange,
  onConfirm,
}: {
  dispute: TollV2DisputeRow | null;
  busy: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: () => void;
}) {
  if (!dispute) return null;
  return (
    <DisputePopup
      open
      onOpenChange={onOpenChange}
      title="Close this dispute as lost?"
      testId="toll-v2-lost-dialog"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Keep waiting
          </button>
          <button
            type="button"
            className={cn(btn.danger, '!border-transparent !bg-[#e11d48] !text-white hover:!bg-[#be123c]')}
            disabled={busy}
            onClick={onConfirm}
            data-testid="toll-v2-lost-confirm"
          >
            Close as lost
          </button>
        </>
      }
    >
      <DisputeSummary d={dispute} />
      <p>
        Uber won&apos;t be asked for the {fmtTollMinor(dispute.leftMinor)} any more. Who pays it follows your toll policy. A
        refund can still come in the next pay period, so only close it if you know Uber said no.
      </p>
    </DisputePopup>
  );
}

const ASK_WHAT: Partial<Record<TollV2CommandIntent, string>> = {
  close_dispute_lost: 'Closing this dispute as lost',
  undo_decision: 'This undo',
  settle_dispute: 'Linking this refund',
  reopen_week: 'Reopening the week',
  change_toll_settings: 'Changing toll settings',
};

/** The only manager approves their own change with a reason (8+ characters). */
function ApprovalReasonPopup({
  intent,
  amountMinor,
  onDone,
}: {
  intent: TollV2CommandIntent | null;
  amountMinor: number | null;
  onDone: (reason: string | null) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [intent]);
  if (!intent) return null;
  const ok = reason.trim().length >= 8;
  const what = ASK_WHAT[intent] ?? 'This change';
  return (
    <DisputePopup
      open
      onOpenChange={(o) => !o && onDone(null)}
      title="Why are you making this change?"
      testId="toll-v2-approval-dialog"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={() => onDone(null)}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            disabled={!ok}
            onClick={() => onDone(reason.trim())}
            data-testid="toll-v2-approval-confirm"
          >
            Approve and continue
          </button>
        </>
      }
    >
      <p>
        {what}
        {amountMinor != null ? ` (${fmtTollMinor(amountMinor)})` : ''} normally needs a second manager. You are the only
        manager, so write why. It is kept with the change.
      </p>
      <div>
        <label htmlFor="toll-v2-approval-reason" className={labelCls}>
          Reason
        </label>
        <textarea
          id="toll-v2-approval-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="At least 8 characters"
          rows={3}
          className={cn(inputCls, '!h-auto min-h-[96px] resize-none py-3')}
          data-testid="toll-v2-approval-reason"
        />
      </div>
    </DisputePopup>
  );
}
