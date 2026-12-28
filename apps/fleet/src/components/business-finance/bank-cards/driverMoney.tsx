/**
 * Bank & Cards — driver money: the small pieces the payment panel and its two windows share
 * (docs/plans/driver-bank-payments.md F3 to F7).
 */
import React from 'react';
import { Check, Info, PiggyBank } from 'lucide-react';
import { gapWords } from '@roam/finance-core';
import { BankCardsError, type DriverChoice } from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { Initials } from '../../finance/ledgerPhone';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { BcChip, bc, choiceCls, headingFont, helpCls, inputCls, labelCls } from './bcLook';
import { errText } from './bcParts';
import { mondayToSunday } from './bankCardsData';

export const cents = (n: number) => Math.round((Number(n) || 0) * 100);

/** "Mon 14 – Sun 20 Dec" / "Mon 28 Dec – Sun 3 Jan". */
export function weekWords(monday: string): string {
  const a = dayLabel(monday);
  const b = dayLabel(mondayToSunday(monday));
  const month = (s: string) => s.split(' ')[2];
  return month(a) === month(b) ? `${a.split(' ').slice(0, 2).join(' ')} – ${b}` : `${a} – ${b}`;
}

/** Refusals in plain words; anything else as the server said it. */
export function driverMoneyError(e: unknown): string {
  const code = e instanceof BankCardsError ? String(e.payload?.code || '') : '';
  if (code === 'PERIOD_FROZEN') return 'That week is closed. Reopen it first, or pick another week.';
  if (code === 'MONEY_LOCKED') return "Finish that week's fuel and tolls first.";
  return errText(e, 'That did not work. Try again.');
}

/** "J$500 short" / "J$250 extra": the bank against what was said. */
export function GapChip({ gap }: { gap: number }) {
  return <BcChip tone={gap < 0 ? 'amber' : 'sky'} testId="bc-gap">{gapWords(gap)}</BcChip>;
}

/** What the person said yes to, for a payment of another amount. */
export const acceptBank = (p: { paymentId: string | null; movementIds: string[] }, seenAmount: number) =>
  ({ ...(p.paymentId ? { paymentId: p.paymentId } : { movementIds: p.movementIds }), acceptAmount: true as const, seenAmount });

export function ReasonChips({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {reasons.map((r) => (
        <li
          key={r}
          className="rounded-full border border-[#dfe3f3] bg-white px-3 py-1 text-[13px] font-medium leading-5 text-[#475569] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
        >
          {r}
        </li>
      ))}
    </ul>
  );
}

export function choiceKey(c: DriverChoice): string {
  if (c.kind === 'payout') return c.movementId;
  if (c.kind === 'notice') return c.noticeId;
  return c.kind === 'logged' || c.kind === 'differs' ? c.paymentId || c.movementIds.join(',') : `log-${c.driverId}`;
}

/** The right a person needs to accept this choice. */
export const choiceRight = (c: DriverChoice) => (c.kind === 'payout' ? 'settlements.pay' : 'settlements.collect');

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className={cn(bc.text, bc.muted)}>{label}</dt>
      <dd className={cn('text-right text-[15px] font-semibold tabular-nums', bc.ink)}>{children}</dd>
    </div>
  );
}

export function KeptRow({ amount, className }: { amount: number; className?: string }) {
  return (
    <div
      data-testid="bc-kept"
      className={cn('flex items-center gap-3 rounded-2xl bg-[#e0f2fe] py-1.5 pl-4 pr-1.5 dark:bg-sky-950/50', className)}
    >
      <PiggyBank className="h-5 w-5 shrink-0 text-[#0369a1] dark:text-sky-300" aria-hidden />
      <span className={cn('min-w-0 flex-1', bc.text, bc.ink)}>Kept for the next week</span>
      <strong className={cn('text-[16px] tabular-nums', bc.ink)}>{jd(amount)}</strong>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="What kept money means"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#0369a1] hover:bg-white/60 md:h-11 md:w-11 dark:text-sky-300 dark:hover:bg-slate-800"
          >
            <Info className="h-5 w-5" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent className={cn('w-72 rounded-2xl p-4', bc.text, bc.body)}>
          More than the open weeks need. You hold it for the driver: use it when they next owe, or give it back.
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Weeks this money goes on, with what each still owes after. */
export function WeekRows({ weeks }: { weeks: Array<{ week: string; amount: number; owed?: number }> }) {
  return (
    <ul className="divide-y divide-[#e3e7f5] dark:divide-slate-700">
      {weeks.map((w) => {
        const left = w.owed == null ? null : cents(w.owed) - cents(w.amount);
        return (
          <li key={w.week} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3" data-testid={`bc-week-${w.week}`}>
            <span className={cn('min-w-0 flex-1 whitespace-nowrap', bc.text, bc.ink)}>{weekWords(w.week)}</span>
            <span className={cn('text-[15px] font-semibold tabular-nums', bc.ink)}>{jd(w.amount)}</span>
            {left == null ? null : (
              <span className="max-md:w-full">
                {left <= 0 ? <BcChip tone="emerald">Paid off</BcChip> : <BcChip tone="amber">{jd(left / 100)} left</BcChip>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Two amounts for the same money, and what happens to the gap. */
function TwoAmounts({ label, said, bank, gap }: { label: string; said: number; bank: number; gap: number }) {
  return (
    <div data-testid="bc-two-amounts">
      <dl className="mt-3 divide-y divide-[#e3e7f5] dark:divide-slate-700">
        <Row label={label}>{jd(said)}</Row>
        <Row label="The bank shows">{jd(bank)}</Row>
      </dl>
      <div className="flex justify-end pb-3"><GapChip gap={gap} /></div>
    </div>
  );
}

/** The best fit, in full. */
export function DriverChoiceCard({ choice, reasons = choice.reasons }: { choice: DriverChoice; reasons?: string[] }) {
  const payout = choice.kind === 'payout';
  if (choice.kind === 'differs') {
    return (
      <section className={cn(bc.panel, 'p-5')} data-testid="bc-driver-choice" data-kind="differs">
        <div className="flex items-center gap-3">
          <Initials name={choice.driverName} size={44} />
          <div className="min-w-0 flex-1">
            <h3 className={bc.section} style={headingFont}>Payment from {choice.driverName}</h3>
            <p className={cn(bc.small, bc.muted)}>
              {dayLabel(choice.paidOn)} · {[...new Set(choice.weeks.map((w) => w.week))].map(weekWords).join(', ') || 'kept'}
            </p>
          </div>
        </div>
        <TwoAmounts label="You logged" said={choice.said} bank={choice.said + choice.gap} gap={choice.gap} />
        {choice.gap > 0 ? <KeptRow amount={choice.gap} className="bg-white dark:bg-slate-900" /> : null}
      </section>
    );
  }
  const total = payout ? choice.amount : choice.weeks.reduce((t, w) => t + w.amount, 0) + (choice.kind === 'logged' ? 0 : choice.kept);
  return (
    <section className={cn(bc.panel, 'p-5')} data-testid="bc-driver-choice" data-kind={choice.kind}>
      <div className="flex items-start gap-3 md:items-center">
        <Initials name={choice.driverName} size={44} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 md:flex-row md:items-center md:justify-between">
          <h3 className={cn(bc.section, 'min-w-0')} style={headingFont}>
            {payout ? 'Payout to' : 'Payment from'} {choice.driverName}
          </h3>
          {payout ? (
            <BcChip tone={choice.waiting ? 'amber' : 'emerald'}>{choice.waiting ? 'Waiting for the bank' : 'Already cleared'}</BcChip>
          ) : choice.kind === 'logged' ? (
            <BcChip tone="emerald">Already logged</BcChip>
          ) : choice.kind === 'notice' ? (
            <BcChip tone="sky">Driver sent this</BcChip>
          ) : null}
        </div>
      </div>
      {payout ? (
        <>
          <dl className="mt-3 divide-y divide-[#e3e7f5] dark:divide-slate-700">
            <Row label="Week">{weekWords(choice.week)}</Row>
            <Row label="Logged">{dayLabel(choice.paidOn)}</Row>
            {choice.reference ? <Row label="Reference">{choice.reference}</Row> : null}
            <Row label="Amount">{jd(choice.amount)}</Row>
          </dl>
          <div className="mt-3">
            <ReasonChips reasons={reasons} />
          </div>
        </>
      ) : (
        <>
          {choice.kind === 'notice' && choice.said != null && choice.gap ? (
            <TwoAmounts label="They said" said={choice.said} bank={choice.said + choice.gap} gap={choice.gap} />
          ) : (
            <div className="mt-4">
              <ReasonChips reasons={reasons} />
            </div>
          )}
          <div className="mt-3">
            <WeekRows weeks={choice.weeks} />
            {choice.kind !== 'logged' && choice.kept > 0 ? <KeptRow amount={choice.kept} className="my-2 bg-white dark:bg-slate-900" /> : null}
            <p className={cn('flex items-center justify-between border-t border-[#d5daee] pt-3 text-[16px] font-bold dark:border-slate-700', bc.ink)}>
              <span>Total</span>
              <span className="tabular-nums">{jd(total)}</span>
            </p>
          </div>
        </>
      )}
    </section>
  );
}

/** How far a payment is from the bank's amount, when it is another amount. */
export const choiceGap = (c: DriverChoice) => (c.kind === 'differs' || c.kind === 'notice' ? c.gap || 0 : 0);

/** One line under another match: what it is, short. */
export function choiceLine(c: DriverChoice): string {
  if (c.kind === 'payout') return `Payout ${jd(c.amount)} · ${weekWords(c.week)}${c.waiting ? ' · waiting for the bank' : ''}`;
  const several = new Set(c.weeks.map((w) => w.week)).size;
  const weeks = several === 0 ? 'kept' : several === 1 ? weekWords(c.weeks[0].week) : `${several} weeks`;
  if (c.kind === 'logged') return `Already logged ${jd(c.weeks.reduce((t, w) => t + w.amount, 0))} · ${weeks} · ${dayLabel(c.paidOn)}`;
  if (c.kind === 'differs') return `Logged ${jd(c.said)} · ${weeks} · ${dayLabel(c.paidOn)}`;
  if (c.kind === 'notice') return `Says they sent ${c.said == null ? 'it' : jd(c.said)} ${dayLabel(c.sentOn)}${c.weeks.length ? ` · ${weeks}` : ''}${c.kept > 0 ? ` · ${jd(c.kept)} kept` : ''}`;
  const owes = c.weeks.reduce((t, w) => t + (w.owed ?? w.amount), 0);
  return c.weeks.length ? `Owes ${jd(owes)} · ${weeks}` : 'Owes nothing now';
}

/** Why two amounts differ: a reason and a few words. */
export function DifferenceFields({
  difference,
  label,
  note,
  onLabel,
  onNote,
}: {
  difference: number;
  label: string;
  note: string;
  onLabel: (v: string) => void;
  onNote: (v: string) => void;
}) {
  const ready = Boolean(label) && note.trim().length >= 3;
  return (
    <div className={cn(bc.card, 'space-y-4 p-5')}>
      <p className={cn('text-[17px] font-semibold', bc.ink)}>The amounts are {jd(Math.abs(difference))} apart. Why?</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Why the amounts differ">
        {[
          ['timing', 'Timing'],
          ['correction', 'Correction'],
          ['look_into', 'Look into it'],
        ].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={label === v} className={choiceCls(label === v)} onClick={() => onLabel(v)}>
            {label === v ? <Check className="h-4 w-4" aria-hidden /> : null}
            {l}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor="bc-diff-note" className={labelCls}>A few words</label>
        <input id="bc-diff-note" className={inputCls} value={note} maxLength={300} onChange={(e) => onNote(e.target.value)} />
        {!ready ? <p className={helpCls}>{!label ? 'Pick a reason, then say a few words.' : 'A few words, at least 3 letters.'}</p> : null}
      </div>
    </div>
  );
}
