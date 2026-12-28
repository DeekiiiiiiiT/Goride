/**
 * Bank & Cards — "Not seen in the bank" (F9, docs/plans/driver-bank-payments.md). Driver payments and
 * payouts logged as bank transfers that the statements should show but don't. "Find it" looks for that
 * amount among the lines not linked yet; linking moves no money, so a closed week is fine.
 * Desktop: right-hand panel. Phone: full-screen page with a back arrow.
 */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, Info, X } from 'lucide-react';
import { bankCardsService, type MoneyAccount, type NotSeenPayment, type StatementLine } from '../../../services/bankCardsService';
import { amountDiffers, driverNoticesApi, noticeSplit } from '../../../services/driverNotices';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { usePermissions } from '../../../hooks/usePermissions';
import { Initials } from '../../finance/ledgerPhone';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { bcKeys, useNotSeen } from './bankCardsData';
import { LinePill, SidePanel, SignedMoney, accountShort, errText, lineHint } from './bcParts';
import { BcChip, InfoPanel, LoadError, SkeletonRows, bc, btn, headingFont, helpCls, inputCls, labelCls, rowBtn } from './bcLook';
import { GapChip, acceptBank, driverMoneyError, weekWords } from './driverMoney';

type Way = 'all' | 'from' | 'to';
const AGES = [30, 60, 90] as const;
const isPayout = (p: NotSeenPayment) => p.kind === 'payout';
const isMessage = (p: NotSeenPayment) => p.kind === 'notice';
const wayWords = (p: NotSeenPayment) => (isPayout(p) ? 'To driver' : isMessage(p) ? 'Says they sent it' : 'From driver');
const howMuch = (p: NotSeenPayment) => (p.amount == null ? 'another amount' : jd(p.amount));
const REASONS = ["It's not in the bank", 'The receipt is hard to read', 'It went to another account'];
const weeksText = (p: NotSeenPayment) => (p.weeks.length === 1 ? `week ${weekWords(p.weeks[0])}` : p.weeks.length ? `${p.weeks.length} weeks` : 'kept for the next week');
const roundBtn =
  'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#e2e8f0] text-[#0b1026] hover:bg-[#f5f6fe] disabled:opacity-50 md:h-11 md:w-11 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800';

function DaysChip({ days }: { days: number }) {
  return <BcChip tone={days >= 90 ? 'rose' : days >= 30 ? 'amber' : 'neutral'}>{days} days</BcChip>;
}

export function StageChip({ stage }: { stage: NotSeenPayment['stage'] }) {
  return stage === 'yet' ? <BcChip tone="amber">Not in the bank yet</BcChip> : <BcChip tone="rose">Not in the bank</BcChip>;
}

export function NotSeenPanel({
  accounts,
  canEdit,
  onClose,
  onChanged,
  onOpenLine,
  onOpenWeek,
}: {
  accounts: MoneyAccount[];
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Opens the payment panel on a line that was sorted some other way. */
  onOpenLine: (id: string) => void;
  onOpenWeek: (monday: string) => void;
}) {
  const q = useNotSeen();
  const [way, setWay] = React.useState<Way>('all');
  const [age, setAge] = React.useState(0);
  const { can } = usePermissions();
  const [picked, setPicked] = React.useState<NotSeenPayment | null>(null);
  /** Telling the driver, not looking for it. */
  const [telling, setTelling] = React.useState(false);
  const open = (p: NotSeenPayment, tell: boolean) => {
    setTelling(tell);
    setPicked(p);
  };
  const mayTell = (p: NotSeenPayment) => canEdit && !isPayout(p) && can('settlements.collect') && (isMessage(p) || can('settlements.reverse'));
  const done = () => {
    setPicked(null);
    onChanged();
  };
  const [busy, setBusy] = React.useState(false);
  const [info, setInfo] = React.useState(false);
  const data = q.data;
  const all = data?.items ?? [];
  const items = all.filter((p) => (way === 'all' || (way === 'to') === isPayout(p)) && p.days >= age);
  const title = !picked ? 'Not seen in the bank' : telling ? 'Tell driver' : 'Find it';

  return (
    // While the (i) note is open, Escape and outside taps belong to it.
    <SidePanel labelledBy="bc-not-seen-title" onClose={onClose} busy={busy || info} wide>
      <header className="sticky top-0 z-10 flex items-center gap-3 bg-white px-5 pb-3 pt-[max(12px,var(--safe-t))] md:px-8 md:pb-5 md:pt-8 dark:bg-slate-900">
        <button
          type="button"
          aria-label={picked ? 'Back to the list' : 'Back'}
          className={cn(roundBtn, !picked && 'md:hidden')}
          disabled={busy}
          onClick={() => (picked ? setPicked(null) : onClose())}
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h2 id="bc-not-seen-title" className={cn('min-w-0 flex-1 text-center text-[18px] font-bold leading-7 md:flex-none md:text-left md:text-[22px]', bc.ink)} style={headingFont}>
          {title}
        </h2>
        {!picked && data?.count ? (
          <span className="hidden rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[13px] font-bold tabular-nums text-[#b45309] md:inline-flex dark:bg-amber-950/60 dark:text-amber-300">{data.count}</span>
        ) : null}
        <Popover open={info} onOpenChange={setInfo}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="What this list means" className={cn(roundBtn, 'md:border-0')}>
              <Info className="h-5 w-5" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent className={cn('w-72 rounded-2xl p-4', bc.text, bc.body)}>
            {picked
              ? telling
                ? 'The driver sees your reason and can send it again.'
                : 'The same amount up to 45 days before or after, then other amounts from about that day.'
              : 'Bank transfers no statement shows. "Not in the bank yet" comes after 3 days of statements, "Not in the bank" after 10.'}
          </PopoverContent>
        </Popover>
        <button type="button" aria-label="Close" className={cn(roundBtn, 'ml-auto max-md:hidden')} disabled={busy} onClick={onClose}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <div className="flex-1 px-5 pb-[max(24px,var(--safe-b))] md:px-8 md:pb-8">
        {picked && telling ? (
          <TellDriver payment={picked} busy={busy} setBusy={setBusy} onTold={done} />
        ) : picked ? (
          <FindIt
            payment={picked}
            accounts={accounts}
            busy={busy}
            setBusy={setBusy}
            onOpenLine={onOpenLine}
            onLinked={done}
            onTell={mayTell(picked) ? () => setTelling(true) : undefined}
          />
        ) : q.isLoading ? (
          <SkeletonRows rows={3} label="Checking your statements…" />
        ) : !data ? (
          <LoadError message={errText(q.error, "Couldn't check your statements.")} onRetry={() => void q.refetch()} />
        ) : data.count === 0 ? (
          <div className="flex flex-col items-center gap-3 py-14 text-center" data-testid="bc-not-seen-none">
            <CheckCircle2 className="h-12 w-12 text-[#059669]" aria-hidden />
            <p className={cn(bc.text, bc.ink)}>Nothing is missing from the bank right now.</p>
          </div>
        ) : (
          <div className="space-y-4 md:space-y-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div role="group" aria-label="Show" className="grid grid-cols-[auto_1fr_1fr] gap-1 rounded-[16px] bg-[#eef0f6] p-1 md:inline-grid md:grid-cols-3 dark:bg-slate-800">
                {(
                  [
                    ['all', 'All', data.count],
                    ['from', 'From drivers', data.fromDrivers],
                    ['to', 'To drivers', data.toDrivers],
                  ] as Array<[Way, string, number]>
                ).map(([id, label, n]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={way === id}
                    onClick={() => setWay(id)}
                    className={cn(
                      'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-xl px-3 text-[14px] font-semibold transition md:min-h-11',
                      way === id ? 'bg-white text-[#4338ca] shadow-[0_4px_12px_-6px_rgba(79,70,229,0.35)] dark:bg-slate-900 dark:text-indigo-300' : 'text-[#475569] dark:text-slate-300',
                    )}
                  >
                    {label} {n}
                  </button>
                ))}
              </div>
              {/* A phone has few rows, oldest first: the days filter shows there only on a long list. */}
              <div role="group" aria-label="Waiting at least" className={cn('flex gap-2', all.length <= 5 && 'max-md:hidden')}>
                {AGES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={age === d}
                    aria-label={`Waiting ${d} days or more`}
                    onClick={() => setAge((a) => (a === d ? 0 : d))}
                    className={cn(
                      'inline-flex min-h-12 flex-1 items-center justify-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[14px] font-semibold md:min-h-11 md:flex-none',
                      age === d
                        ? 'border-[#4f46e5] bg-[#eef2ff] text-[#4338ca] dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-[#d7dbe8] bg-white text-[#475569] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300',
                    )}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            </div>
            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                <p className={cn(bc.text, bc.body)}>None of these.</p>
                <button
                  type="button"
                  className={btn.secondary}
                  onClick={() => {
                    setWay('all');
                    setAge(0);
                  }}
                >
                  Show all
                </button>
              </div>
            ) : (
              <ul className="space-y-4 md:space-y-0 md:overflow-hidden md:rounded-[24px] md:border md:border-[#eef0f6] md:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:md:border-slate-800">
                {items.map((p) => (
                  <li key={p.id} data-testid="bc-not-seen-row" className={cn(bc.card, 'p-5 md:rounded-none md:border-x-0 md:border-b-0 md:shadow-none md:first:border-t-0')}>
                    <Payment payment={p} />
                    <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <StageChip stage={p.stage} />
                        <DaysChip days={p.days} />
                        {p.waiting ? <BcChip tone="amber">Waiting for the bank</BcChip> : null}
                        <span className={cn(bc.small, bc.muted, 'md:hidden first-letter:uppercase inline-block')}>{weeksText(p)}</span>
                      </div>
                      <div className="flex gap-3 max-md:flex-wrap max-md:[&>*]:min-w-[40%] max-md:[&>*]:flex-1">
                        {canEdit ? (
                          <button type="button" className={rowBtn.soft} aria-label={`Find it: ${p.driverName} ${howMuch(p)}`} onClick={() => open(p, false)}>
                            Find it
                          </button>
                        ) : null}
                        {mayTell(p) ? (
                          <button type="button" className={rowBtn.secondary} aria-label={`Tell driver: ${p.driverName} ${howMuch(p)}`} onClick={() => open(p, true)}>
                            Tell driver
                          </button>
                        ) : null}
                        {p.weeks.length ? (
                          <button type="button" className={rowBtn.secondary} aria-label={`Open week ${weekWords(p.weeks[0])}`} onClick={() => onOpenWeek(p.weeks[0])}>
                            Open week
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {data.count > all.length ? <p className={cn(bc.small, bc.muted)}>Showing the oldest {all.length}.</p> : null}
          </div>
        )}
      </div>
    </SidePanel>
  );
}

/** Who, which way, how much and when. */
function Payment({ payment: p }: { payment: NotSeenPayment }) {
  return (
    <div className="flex items-start gap-3">
      <Initials name={p.driverName} size={40} />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-[16px] font-semibold leading-6', bc.ink)}>{p.driverName}</p>
        <p className={cn(bc.small, bc.muted)}>
          {wayWords(p)}
          <span className="md:hidden"> · {dayLabel(p.paidOn)}</span>
          <span className="max-md:hidden"> · {weeksText(p)}</span>
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn('text-[17px] font-bold leading-6 tabular-nums', bc.ink)}>{p.amount == null ? 'On the receipt' : jd(p.amount)}</p>
        <p className={cn(bc.small, bc.muted, 'max-md:hidden')}>{dayLabel(p.paidOn)}</p>
      </div>
    </div>
  );
}

/** It never came: the driver is told why. A payment already logged is taken back, so they owe it again. */
function TellDriver({ payment: p, busy, setBusy, onTold }: { payment: NotSeenPayment; busy: boolean; setBusy: (v: boolean) => void; onTold: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState(REASONS[0]);
  const [problem, setProblem] = React.useState('');
  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      await bankCardsService.neverCame(p, reason.trim());
      invalidateSettlementQueries(qc);
      toast.success(`${p.driverName} was told`);
      onTold();
    } catch (e) {
      const message = driverMoneyError(e);
      setProblem(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5" data-testid="bc-tell-driver">
      <div className={cn(bc.panel, 'p-4 md:p-5')}>
        <Payment payment={p} />
      </div>
      {problem ? (
        <div role="alert">
          <InfoPanel tone="rose">{problem}</InfoPanel>
        </div>
      ) : null}
      {!isMessage(p) ? (
        <InfoPanel tone="amber" testId="bc-tell-owes">
          This payment is taken back, so {p.driverName} owes {howMuch(p)} again.
        </InfoPanel>
      ) : null}
      <div>
        <p className={labelCls}>What should {p.driverName} know?</p>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              disabled={busy}
              onClick={() => setReason(r)}
              className={cn(rowBtn.secondary, '!h-12 !px-4', reason === r && '!border-[#4f46e5] !bg-[#eef2ff] !text-[#4338ca] dark:!bg-indigo-950/60 dark:!text-indigo-200')}
            >
              {r}
            </button>
          ))}
        </div>
        <label htmlFor="bc-tell-reason" className={cn(labelCls, 'mt-5')}>In your words</label>
        <input id="bc-tell-reason" className={inputCls} value={reason} maxLength={200} disabled={busy} onChange={(e) => setReason(e.target.value)} />
        {reason.trim().length < 3 ? <p className={helpCls}>A few words, at least 3 letters.</p> : null}
      </div>
      <button type="button" className={cn(btn.primary, 'w-full')} disabled={busy || reason.trim().length < 3} onClick={() => void send()}>
        {busy ? 'Sending…' : 'Tell driver'}
      </button>
    </div>
  );
}

function FindIt({
  payment: p,
  accounts,
  busy,
  setBusy,
  onLinked,
  onOpenLine,
  onTell,
}: {
  onTell?: () => void;
  payment: NotSeenPayment;
  accounts: MoneyAccount[];
  busy: boolean;
  setBusy: (v: boolean) => void;
  onLinked: () => void;
  onOpenLine: (id: string) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canLink = can(isPayout(p) ? 'settlements.pay' : 'settlements.collect');
  const [problem, setProblem] = React.useState('');
  const amount = p.amount == null ? null : isPayout(p) ? -p.amount : p.amount;
  const lines = useQuery({
    queryKey: [...bcKeys.notSeen, 'lines', p.id],
    queryFn: async () => await bankCardsService.notSeenLines(amount, p.paidOn, isPayout(p) ? undefined : p.driverId),
    staleTime: 0,
    gcTime: 0,
  });

  const link = async (line: StatementLine) => {
    setBusy(true);
    setProblem('');
    try {
      if (p.kind === 'payout') await bankCardsService.driverPayout(line.id, p.id);
      else if (p.kind === 'notice') {
        const { notice } = await driverNoticesApi.one(p.id);
        await bankCardsService.driverTransfer(line.id, { driverId: notice.driverId, noticeId: p.id, ...noticeSplit(notice, line.amount), acceptAmount: amountDiffers(notice, line.amount) });
      } else {
        const same = Math.abs(line.amount - (p.amount ?? 0)) < 0.005;
        const which = { paymentId: p.kind === 'transfer' ? p.id : null, movementIds: [p.id] };
        await bankCardsService.driverTransfer(line.id, !same ? acceptBank(which, p.amount ?? 0) : p.kind === 'transfer' ? { paymentId: p.id } : { movementIds: [p.id] });
      }
      invalidateSettlementQueries(qc);
      toast.success(p.waiting ? 'Linked and marked cleared' : 'Linked');
      onLinked();
    } catch (e) {
      const message = driverMoneyError(e);
      setProblem(message);
      toast.error(message);
      void lines.refetch();
    } finally {
      setBusy(false);
    }
  };

  const items = lines.data?.items ?? [];
  const others = lines.data?.others ?? [];
  const row = (l: StatementLine, other: boolean) => {
    const open = l.status === 'to_review' || l.status === 'suggested';
    const hint = lineHint(l);
    const gap = other && p.amount != null ? Math.round((l.amount - p.amount) * 100) / 100 : 0;
    return (
      <li key={l.id} data-testid={other ? 'bc-find-other' : 'bc-find-line'} className={cn(bc.card, 'flex flex-col gap-3 p-4 md:flex-row md:items-center')}>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-3">
            <p className={cn('min-w-0 text-[15px] font-semibold', bc.ink)}>{l.displayText}</p>
            <SignedMoney amount={l.amount} className="text-[15px]" />
          </div>
          <p className={cn(bc.small, bc.muted)}>
            {[dayLabel(l.postedOn), accountShort(accounts.find((a) => a.id === l.accountId)), hint].filter(Boolean).join(' · ')}
          </p>
          <div className="flex flex-wrap gap-2">
            <LinePill status={l.status} />
            {gap ? <GapChip gap={gap} /> : null}
          </div>
        </div>
        {/* Sorted as something else: it has to go back to To review first, from its own panel. */}
        {!open ? (
          <button type="button" className={cn(rowBtn.secondary, 'w-full shrink-0 md:w-auto')} disabled={busy} onClick={() => onOpenLine(l.id)}>
            Open
          </button>
        ) : canLink ? (
          <button type="button" className={cn(rowBtn.soft, 'w-full shrink-0 md:w-auto')} disabled={busy} onClick={() => void link(l)}>
            {p.waiting ? 'Link and mark cleared' : other ? 'This is that money' : 'Link'}
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <div className="space-y-5" data-testid="bc-find-it">
      <div className={cn(bc.panel, 'p-4 md:p-5')}>
        <Payment payment={p} />
      </div>
      {problem ? (
        <div role="alert">
          <InfoPanel tone="rose">{problem}</InfoPanel>
        </div>
      ) : null}
      {!canLink ? <InfoPanel>{isPayout(p) ? 'Linking a payout needs the right to pay drivers.' : 'Linking needs the right to collect from drivers.'}</InfoPanel> : null}
      {lines.isLoading ? (
        <SkeletonRows rows={2} label="Looking for this amount…" />
      ) : !lines.data ? (
        <LoadError message={errText(lines.error, "Couldn't look for this amount.")} onRetry={() => void lines.refetch()} />
      ) : !items.length && !others.length ? (
        <div className="space-y-5 py-8 text-center" data-testid="bc-find-none">
          <div>
            <p className={cn('text-[17px] font-semibold', bc.ink)}>{p.amount == null ? 'No bank payment about that day' : `No bank payment of ${jd(p.amount)}`}</p>
            <p className={cn('mx-auto mt-1 max-w-[420px]', bc.text, bc.body)}>
              {isPayout(p) ? 'Ask the driver if it reached them. If not, reverse it from its week.' : 'It may be in a statement you have not uploaded.'}
            </p>
          </div>
          {onTell ? (
            <button type="button" className={cn(btn.secondary, 'max-md:w-full')} disabled={busy} onClick={onTell}>
              Tell driver
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {items.length ? <ul className="space-y-3">{items.map((l) => row(l, false))}</ul> : null}
          {others.length ? (
            <section data-testid="bc-find-others">
              <h3 className={cn('mb-3', bc.section)} style={headingFont}>{items.length ? 'Other amounts about that day' : p.amount == null ? 'Money in about that day' : `No ${jd(p.amount)}, but these came in`}</h3>
              <ul className="space-y-3">{others.map((l) => row(l, true))}</ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
