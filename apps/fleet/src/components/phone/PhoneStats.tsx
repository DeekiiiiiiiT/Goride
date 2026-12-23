/** Phone parts that keep a page to its first view: one slim number card, and filters behind one icon. */
import React, { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { MoneyPopup, btn } from '../money/moneyLook';
import { cn } from '../ui/utils';
import { BarIcon, PhoneActions, PhoneTotals, usePhoneFrame } from './PhoneFrame';

export interface PhoneStat {
  label: string;
  value: React.ReactNode;
  tone?: 'good' | 'bad' | 'warn' | 'brand';
  /** Tapping the number filters or opens what is behind it. */
  onClick?: () => void;
  active?: boolean;
  testId?: string;
}
const TONE = { good: 'text-emerald-700', bad: 'text-rose-700', warn: 'text-amber-700', brand: 'text-indigo-700' } as const;

/**
 * A page's numbers. Phone: one slim card that stays still above the list (2 to 4 numbers; the rest belong behind
 * "All numbers", see `more`). Tablet and desktop: `children`, the page's own cards.
 */
export function PhoneStats({
  items,
  children,
  label = 'Totals',
  more,
  moreTitle = 'All numbers',
  still = true,
}: {
  items: PhoneStat[];
  children?: React.ReactNode;
  label?: string;
  /** The page's other numbers and their explanations: opened from the card. */
  more?: React.ReactNode;
  moreTitle?: string;
  /** False: the card is the page itself, not something above a list. */
  still?: boolean;
}) {
  const phone = usePhoneFrame() !== null;
  const [open, setOpen] = useState(false);
  if (!phone) return <>{children}</>;
  // Money needs half the card; short counts fit three or four across.
  const long = items.some((i) => typeof i.value === 'string' && i.value.length > 8);
  const across = items.length === 1 ? 1 : items.length === 2 || (long && items.length !== 3) ? 2 : long ? 2 : Math.min(items.length, 4);
  const card = (
    <section aria-label={label} className="rounded-[20px] border border-[#e9ecf5] bg-white px-2 py-1.5 shadow-[0_10px_24px_-18px_rgba(79,70,229,0.35)]" data-testid="phone-stats">
      <dl className="grid" style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const body = (
            <>
              <dt className="text-[13px] leading-[18px] text-[#64748b]">{i.label}</dt>
              <dd className={cn('break-words text-[17px] font-bold leading-6 tabular-nums', i.tone ? TONE[i.tone] : 'text-[#0b1026]')}>{i.value}</dd>
            </>
          );
          const box = cn('flex min-w-0 flex-col justify-end rounded-xl px-2 py-1 text-left', items.length === 1 && 'flex-row items-center justify-between', i.active && 'bg-indigo-50 ring-1 ring-indigo-200');
          return i.onClick ? (
            <div key={i.label} className="min-w-0" data-testid={i.testId}>
              <button type="button" aria-pressed={i.active} onClick={i.onClick} className={cn(box, 'min-h-12 w-full')}>
                {body}
              </button>
            </div>
          ) : (
            <div key={i.label} className={box} data-testid={i.testId}>{body}</div>
          );
        })}
      </dl>
      {more ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 min-h-12 w-full rounded-xl bg-indigo-50 text-[14px] font-semibold text-indigo-700">
          {moreTitle}
        </button>
      ) : null}
    </section>
  );
  return (
    <>
      {still ? <PhoneTotals>{card}</PhoneTotals> : card}
      {more ? (
        <MoneyPopup open={open} onOpenChange={setOpen} title={moreTitle}>
          <div className="space-y-3">{more}</div>
        </MoneyPopup>
      ) : null}
    </>
  );
}

/** A page's filters. Phone: one icon in the top bar (a dot when something is switched on) that opens them in a sheet. */
export function PhoneFilters({
  children,
  active = false,
  onClear,
  title = 'Filters',
  doneLabel = 'Show results',
}: {
  children: React.ReactNode;
  active?: boolean;
  onClear?: () => void;
  title?: string;
  doneLabel?: string;
}) {
  const phone = usePhoneFrame() !== null;
  const [open, setOpen] = useState(false);
  if (!phone) return <>{children}</>;
  return (
    <>
      <PhoneActions order={5}>
        <BarIcon label={active ? `${title}, on` : title} icon={SlidersHorizontal} dot={active} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      </PhoneActions>
      <MoneyPopup
        open={open}
        onOpenChange={setOpen}
        title={title}
        footer={
          <>
            {onClear ? <button type="button" className={btn.secondary} onClick={onClear} disabled={!active}>Clear all</button> : null}
            <button type="button" className={btn.primary} onClick={() => setOpen(false)}>{doneLabel}</button>
          </>
        }
      >
        <div className="space-y-4">{children}</div>
      </MoneyPopup>
    </>
  );
}
