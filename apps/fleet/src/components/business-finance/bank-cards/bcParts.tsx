/**
 * Bank & Cards — small shared pieces (Stitch "Roam Fleet Bank & Cards" look).
 */
import React from 'react';
import type { LineStatus, MoneyAccount, StatementLine } from '../../../services/bankCardsService';
import { bf, jmd } from '../simple/bfUi';

export const STATUS_PILL: Record<LineStatus, { label: string; chip: string }> = {
  to_review: { label: 'To review', chip: 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]' },
  suggested: { label: 'Suggested', chip: 'bg-[#e2dfff] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]' },
  linked: { label: 'Linked', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]' },
  recorded: { label: 'Recorded', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]' },
  transfer: { label: 'Transfer', chip: 'bg-[#dae2fd] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]' },
  not_business: { label: 'Not business', chip: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]' },
  income: { label: 'Income', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]' },
};

export function LinePill({ status }: { status: LineStatus }) {
  const s = STATUS_PILL[status];
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[13px] leading-[18px] font-medium whitespace-nowrap ${s.chip}`}>
      {s.label}
    </span>
  );
}

/** "+J$48,920.40" (indigo) / "−J$3,500.00". */
export function SignedMoney({ amount, className = '' }: { amount: number; className?: string }) {
  const body = jmd(Math.abs(amount), true);
  return amount > 0 ? (
    <span className={`tabular-nums font-semibold ${bf.indigo} ${className}`}>+{body}</span>
  ) : (
    <span className={`tabular-nums font-semibold ${bf.text} ${className}`}>−{body}</span>
  );
}

export function accountKindLabel(a: Pick<MoneyAccount, 'kind' | 'cardType'>): string {
  if (a.kind === 'bank') return 'Bank account';
  return a.cardType === 'credit' ? 'Credit card' : 'Debit card';
}

/** "Visa ••1234" / "Sagicor ••4821" short tag for a list row. */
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
    return [line.suggestion.category, line.suggestion.vendorName].filter(Boolean).join(' · ');
  }
  if (line.status === 'not_business') return line.ignoreReason || '';
  if (line.status === 'income') return 'Business income';
  return line.linkLabel || '';
}

/** One button per row, named for what it does. */
export function rowButtonLabel(line: StatementLine): string {
  if (line.status === 'to_review') return 'Review';
  if (line.status === 'suggested') return line.suggestion?.type === 'record' ? 'Record' : 'Review';
  if (line.linkType === 'deposit_week') return 'Open week';
  if (line.status === 'recorded') return 'Open bill';
  return 'Open';
}

/** Right-hand side panel (same frame as the Expense Hub detail panel). */
export function SidePanel({
  labelledBy,
  onClose,
  busy = false,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#191c1e]/40 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="w-full sm:max-w-[560px] h-full bg-[#ffffff] dark:bg-[#16161f] shadow-[-12px_0_40px_rgba(25,28,30,0.12)] flex flex-col overflow-y-auto"
      >
        {children}
      </aside>
    </div>
  );
}

export function Tick({ checked, onChange, children, id }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; id: string }) {
  return (
    <label htmlFor={id} className={`flex items-start gap-3 min-h-[44px] py-2 cursor-pointer ${bf.body} ${bf.text}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-5 h-5 shrink-0 rounded border-[#c7c4d8] accent-[#4f46e5]"
      />
      <span>{children}</span>
    </label>
  );
}

export function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
