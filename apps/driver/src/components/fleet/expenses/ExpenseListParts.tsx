/**
 * Expenses list pieces, Cockpit look (Stitch P2: expenses_refuel_gauge_cluster, _fuel_, _tolls_).
 * Pure display: the list data, filters and the needs-a-look sheet stay in DriverExpenses.
 */
import React from 'react';
import { Check, Eye, Fuel, Receipt, Send, Smartphone, Ticket, Wrench, X, type LucideIcon } from 'lucide-react';
import { Skeleton } from '../../cockpit/CockpitState';

export type ExpenseKind = 'fuel' | 'toll' | 'maintenance' | 'other';
export type ExpenseFilter = 'all' | ExpenseKind;

export const EXPENSE_KIND: Record<ExpenseKind, { label: string; plural: string; icon: LucideIcon }> = {
  fuel: { label: 'Fuel', plural: 'Fuel', icon: Fuel },
  toll: { label: 'Toll', plural: 'Tolls', icon: Ticket },
  maintenance: { label: 'Maintenance', plural: 'Maintenance', icon: Wrench },
  other: { label: 'Other', plural: 'Other', icon: Receipt },
};

export const EXPENSE_FILTERS: ExpenseFilter[] = ['all', 'fuel', 'toll', 'maintenance', 'other'];

export function filterLabel(f: ExpenseFilter): string {
  return f === 'all' ? 'All' : EXPENSE_KIND[f].plural;
}

export function logWord(n: number): string {
  return `${n} log${n === 1 ? '' : 's'}`;
}

type Tone = 'mint' | 'gold' | 'danger' | 'neutral';

const TONE: Record<Tone, string> = {
  mint: 'border-[color-mix(in_srgb,var(--ck-mint)_45%,transparent)] bg-[var(--ck-chip-active-bg)] ck-accent',
  gold: 'border-[color-mix(in_srgb,var(--ck-gold)_55%,transparent)] ck-gold',
  danger: 'border-[color-mix(in_srgb,var(--ck-danger)_55%,transparent)] text-[var(--ck-danger)]',
  neutral: 'border-[var(--ck-raised-border)] ck-muted',
};

export function Chip({ tone, icon: Icon, children }: { tone: Tone; icon?: LucideIcon; children: React.ReactNode }) {
  return (
    <span className={`inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[13px] font-medium ${TONE[tone]}`}>
      {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Status words from the server, in the driver's words (Stitch: Logged / Sent / Fleet will check). */
export function ExpenseStatusChip({ status }: { status: string }) {
  const s = String(status || '').trim();
  const low = s.toLowerCase();
  if (['approved', 'logged', 'added', 'completed', 'reconciled', 'verified'].includes(low)) {
    return (
      <Chip tone="mint" icon={Check}>
        {low === 'added' ? 'Added' : 'Logged'}
      </Chip>
    );
  }
  if (low === 'pending' || low === 'sent' || low === 'submitted') return <Chip tone="neutral" icon={Send}>Sent</Chip>;
  if (low === 'fleet will check' || low === 'flagged' || low === 'review') return <Chip tone="gold" icon={Eye}>Fleet will check</Chip>;
  if (low === 'on this phone') return <Chip tone="gold" icon={Smartphone}>On this phone</Chip>;
  if (low === 'not added' || low === 'rejected' || low === 'void') {
    return (
      <Chip tone="danger" icon={X}>
        {low === 'not added' ? 'Not added' : 'Not accepted'}
      </Chip>
    );
  }
  return <Chip tone="neutral">{s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Sent'}</Chip>;
}

/** Small arc ring for a category tile: share of the week's total. */
function MiniRing({ share }: { share: number | null }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const arc = c * (240 / 360);
  const fill = share == null ? 0 : Math.min(1, Math.max(0, share));
  return (
    <svg viewBox="0 0 40 40" className="h-8 w-8 shrink-0" aria-hidden>
      <circle cx="20" cy="20" r={r} fill="none" stroke="var(--ck-track)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${arc} ${c}`} transform="rotate(150 20 20)" />
      {fill > 0 ? (
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="var(--ck-mint)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.5, arc * fill)} ${c}`}
          transform="rotate(150 20 20)"
        />
      ) : null}
    </svg>
  );
}

/** Category tile under the big gauge. Tapping it filters the list to that category. */
export function CategoryTile({
  kind,
  amount,
  share,
  selected,
  loading,
  onSelect,
}: {
  kind: ExpenseKind;
  amount: string;
  share: number | null;
  selected: boolean;
  loading: boolean;
  onSelect: () => void;
}) {
  const k = EXPENSE_KIND[kind];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${k.plural} ${amount}`}
      className={`ck-glass flex min-h-[88px] min-w-0 flex-col justify-between gap-2 p-3.5 text-left transition-colors ${
        selected ? '!border-[var(--ck-mint)]' : ''
      }`}
    >
      <span className="flex items-center gap-2">
        <MiniRing share={share} />
        <span className="text-[14px] ck-muted">{k.plural}</span>
      </span>
      {loading ? (
        <Skeleton className="h-6 w-24" />
      ) : (
        <span className="ck-num block whitespace-nowrap text-[18px] font-bold leading-6 ck-text">{amount}</span>
      )}
    </button>
  );
}

/** One expense row (list card). Fuel rows get the mint side bar and their chips; others a status chip. */
export function ExpenseRow({
  kind,
  title,
  meta,
  amount,
  chips,
  onOpen,
  openLabel,
}: {
  kind: ExpenseKind;
  title: string;
  meta: string;
  /** Formatted J$ amount, or null when the amount is still coming. */
  amount: string | null;
  chips: React.ReactNode;
  /** Only rows that need the driver (needs a look) open a sheet. */
  onOpen?: () => void;
  openLabel?: string;
}) {
  const Icon = EXPENSE_KIND[kind].icon;
  const body = (
    <>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-3">
          <span className="line-clamp-2 min-w-0 text-[16px] font-semibold leading-snug ck-text">{title}</span>
          {amount ? (
            <span className="ck-num shrink-0 text-[16px] font-bold ck-text">{amount}</span>
          ) : (
            <span className="shrink-0 text-[14px] italic ck-muted">Amount coming</span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-[13px] ck-muted">{meta}</span>
        <span className="mt-2 flex flex-wrap items-center gap-2">{chips}</span>
      </span>
    </>
  );
  const cls = `flex w-full min-w-0 items-start gap-3 px-4 py-3.5 text-left ${kind === 'fuel' ? 'border-l-[3px] border-l-[var(--ck-mint)]' : ''}`;
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} aria-label={openLabel} className={`${cls} hover:bg-[var(--ck-raised)]`}>
        {body}
      </button>
    );
  }
  return <div className={cls}>{body}</div>;
}

/** Loading rows inside the list card. */
export function ExpenseRowsLoading() {
  return (
    <div role="status" aria-label="Loading" className="divide-y divide-[var(--ck-glass-border)]">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-4">
          <Skeleton className="h-11 w-11 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
