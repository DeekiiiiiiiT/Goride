/**
 * Bank & Cards — small shared pieces (Stitch Business Finance phone look, desktop same colours).
 */
import React from 'react';
import type { LineStatus, MoneyAccount, StatementLine } from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { jd } from '../bfLook';
import { BcChip, bc, chipTone } from './bcLook';

export const STATUS_PILL: Record<LineStatus, { label: string; tone: keyof typeof chipTone }> = {
  to_review: { label: 'To review', tone: 'rose' },
  suggested: { label: 'Suggested', tone: 'indigo' },
  linked: { label: 'Linked', tone: 'sky' },
  recorded: { label: 'Recorded', tone: 'violet' },
  transfer: { label: 'Transfer', tone: 'neutral' },
  not_business: { label: 'Not business', tone: 'neutral' },
  income: { label: 'Income', tone: 'emerald' },
};

export function LinePill({ status }: { status: LineStatus }) {
  const s = STATUS_PILL[status];
  return <BcChip tone={s.tone}>{s.label}</BcChip>;
}

/** "+J$48,920.40" (money in, indigo) / "−J$3,500.00" (money out, ink). Sign is always in the words. */
export function SignedMoney({ amount, className = '' }: { amount: number; className?: string }) {
  return amount > 0 ? (
    <span className={cn('whitespace-nowrap font-semibold tabular-nums', bc.indigo, className)}>{jd(amount, { sign: 'always' })}</span>
  ) : (
    <span className={cn('whitespace-nowrap font-semibold tabular-nums', bc.ink, className)}>{jd(-Math.abs(amount))}</span>
  );
}

export function accountKindLabel(a: Pick<MoneyAccount, 'kind' | 'cardType'>): string {
  if (a.kind === 'bank') return 'Bank account';
  return a.cardType === 'credit' ? 'Credit card' : 'Debit card';
}

/** "Visa ••1234" / "Sagicor ••4821" short tag for a list row. Only ever the last 4 digits. */
export function accountShort(a: MoneyAccount | undefined): string {
  if (!a) return '';
  const first = a.nickname.split(/\s+/)[0] || a.bankName;
  return a.last4 ? `${first} ••${a.last4}` : first;
}

export function accountLong(a: MoneyAccount | undefined): string {
  if (!a) return '';
  return a.last4 ? `${a.nickname} ••${a.last4}` : a.nickname;
}

/** What a row says under its name (the link, suggestion or reason). */
export function lineHint(line: StatementLine): string {
  if (line.status === 'suggested' && line.suggestion) {
    if (line.suggestion.type === 'link') return line.suggestion.title;
    if (line.suggestion.type === 'driver') {
      const c = line.suggestion.choice;
      return c.kind === 'payout' ? `Payout to ${c.driverName}` : `Payment from ${c.driverName}`;
    }
    return [line.suggestion.category, line.suggestion.vendorName].filter(Boolean).join(' · ');
  }
  if (line.status === 'not_business') return line.ignoreReason || '';
  if (line.status === 'income') return 'Business income';
  return line.linkLabel || '';
}

export const ONE_BY_ONE = 'Open these one by one: they log a driver payment or have more than one match.';

/** These log a driver payment, clear a payout, or need a pick, so each one is looked at on its own (F8). */
export function needsOwnLook(line: StatementLine): boolean {
  const s = line.suggestion?.type === 'driver' ? line.suggestion : null;
  if (!s) return false;
  return s.choice.kind === 'log' || s.choice.kind === 'notice' || (s.choice.kind === 'payout' && s.choice.waiting) || s.others.length > 0 || s.also.length > 0;
}

/** One button per row, named for what it does. */
export function rowButtonLabel(line: StatementLine): string {
  if (line.status === 'to_review') return 'Review';
  if (line.status === 'suggested') return line.suggestion?.type === 'record' ? 'Record' : 'Review';
  if (line.linkType === 'deposit_week') return 'Open week';
  if (line.status === 'recorded') return 'Open bill';
  return 'Open';
}

/**
 * Payment panel frame: a right-hand panel on desktop, a full-screen white step on a phone.
 * `busy` (saving, or a pop-up open on top) stops Escape and outside taps closing it.
 */
export function SidePanel({
  labelledBy,
  onClose,
  busy = false,
  wide = false,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  busy?: boolean;
  /** A list with buttons on each row (720px) instead of one payment. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    // defaultPrevented: a note or menu open on top already used this Escape to close itself.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0b1026]/40 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={cn(
          'flex h-full w-full flex-col overflow-y-auto bg-white shadow-[-12px_0_40px_rgba(15,23,42,0.18)] md:rounded-l-[28px] dark:bg-slate-900',
          wide ? 'md:max-w-[720px]' : 'md:max-w-[560px]',
        )}
      >
        {children}
      </aside>
    </div>
  );
}

/** Tick box with a 44px tap row and the words beside it. */
export function Tick({ checked, onChange, children, id }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; id: string }) {
  return (
    <label htmlFor={id} className={cn('flex min-h-[44px] cursor-pointer items-start gap-3 py-2', bc.text, bc.ink)}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 rounded-md border-[#c7cde0] accent-[#4f46e5]"
      />
      <span>{children}</span>
    </label>
  );
}

export function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
