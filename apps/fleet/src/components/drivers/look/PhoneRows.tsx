/** Phone lists: one compact card per row (name, a fact or two, the number, a status). Tapping it opens the rest in a sheet. */
import React, { useState } from 'react';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { MoneyPopup } from '../../money/moneyLook';
import { cn } from '../../ui/utils';

export type RowTone = 'good' | 'bad' | 'warn' | 'brand' | 'quiet';
const TONE: Record<RowTone, string> = {
  good: 'text-emerald-700',
  bad: 'text-rose-700',
  warn: 'text-amber-700',
  brand: 'text-indigo-700',
  quiet: 'text-[#64748b]',
};
const CARD = 'rounded-[20px] border border-[#eef0f6] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

export function PhoneRowList({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <ul aria-label={label} className="list-none space-y-2.5 p-0" data-testid={testId}>
      {children}
    </ul>
  );
}

/** "Dec 7 – Dec 13, 2026" without the year when it is this year, so the row stays on one line. */
export const rowDates = (label: string) => label.replace(`, ${new Date().getFullYear()}`, '');

export interface PhoneRowProps {
  title: React.ReactNode;
  sub?: React.ReactNode;
  value?: React.ReactNode;
  valueTone?: RowTone;
  /** Under the number: a status chip or a short word. */
  chip?: React.ReactNode;
  /** Before the name: an avatar or an icon. */
  lead?: React.ReactNode;
  onClick?: () => void;
  label?: string;
  onMore?: () => void;
  moreLabel?: string;
  testId?: string;
}

export function PhoneRow({ title, sub, value, valueTone, chip, lead, onClick, label, onMore, moreLabel, testId }: PhoneRowProps) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[16px] font-semibold leading-[22px] text-[#0b1026]">{title}</span>
        {sub ? <span className="mt-0.5 block break-words text-[13px] leading-[18px] text-[#64748b]">{sub}</span> : null}
      </span>
      {value !== undefined || chip ? (
        <span className="flex max-w-[48%] shrink-0 flex-col items-end gap-1 text-right">
          {value !== undefined ? (
            <span className={cn('text-[16px] font-bold leading-[22px] tabular-nums', valueTone ? TONE[valueTone] : 'text-[#0b1026]')}>{value}</span>
          ) : null}
          {chip}
        </span>
      ) : null}
      {onClick && !onMore ? <ChevronRight className="h-5 w-5 shrink-0 text-[#94a3b8]" aria-hidden /> : null}
    </>
  );
  const box = 'flex min-h-[68px] min-w-0 flex-1 items-center gap-3 rounded-[20px] px-4 py-2.5 text-left';
  return (
    <li className={cn(CARD, 'flex items-center', onMore && 'pr-1')} data-testid={testId}>
      {onClick ? (
        <button type="button" onClick={onClick} aria-label={label} className={cn(box, onMore && 'pr-1')}>{body}</button>
      ) : (
        <div className={box}>{body}</div>
      )}
      {onMore ? (
        <button type="button" onClick={onMore} aria-label={moreLabel} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569]">
          <MoreHorizontal className="h-5 w-5" aria-hidden />
        </button>
      ) : null}
    </li>
  );
}

/** A row that opens its own sheet. */
export function PhoneSheetRow({ sheetTitle, children, footer, ...row }: Omit<PhoneRowProps, 'onClick' | 'onMore'> & { sheetTitle: string; children: React.ReactNode | ((close: () => void) => React.ReactNode); footer?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PhoneRow {...row} onClick={() => setOpen(true)} />
      <MoneyPopup open={open} onOpenChange={setOpen} title={sheetTitle} footer={footer}>
        {typeof children === 'function' ? children(() => setOpen(false)) : children}
      </MoneyPopup>
    </>
  );
}

export interface Fact {
  label: React.ReactNode;
  value: React.ReactNode;
  tone?: RowTone;
  note?: React.ReactNode;
  strong?: boolean;
}

/** Name and number lines inside a sheet or a card. Empty ones are left out. */
export function PhoneFacts({ items }: { items: Array<Fact | null | undefined | false | ''> }) {
  return (
    <dl className="m-0 divide-y divide-[#eef0f6]">
      {items.filter((i): i is Fact => Boolean(i)).map((i, n) => (
        <div key={n} className="flex items-start justify-between gap-4 py-2.5">
          <dt className={cn('min-w-0 text-[14px] leading-5 text-[#475569]', i.strong && 'font-semibold text-[#0b1026]')}>
            {i.label}
            {i.note ? <span className="block text-[13px] leading-[18px] text-[#64748b]">{i.note}</span> : null}
          </dt>
          <dd className={cn('m-0 shrink-0 text-right text-[15px] font-semibold leading-5 tabular-nums', i.tone ? TONE[i.tone] : 'text-[#0b1026]', i.strong && 'font-bold')}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
