/**
 * Expense Hub look pieces (Stitch file 13, phone screens 8–12, 31–40, 62). Look only, no data.
 * Built on the Business Finance kit (bfLook). Light: safe for node tests.
 */
import React from 'react';
import { MoreHorizontal, Search, SlidersHorizontal, X } from 'lucide-react';
import { cn } from '../../../ui/utils';
import { btn, headingFont } from '../../bfLook';
import { PhoneFooter } from '../../../phone/PhoneFrame';

/** Soft indigo button for a repeated per-card main action (Approve, Renew). Never a second gradient in one view. */
export const tonalBtn = cn(
  'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 md:h-12',
  'border-[1.5px] border-[#c7d2fe] bg-[#e0e7ff] text-[#4338ca] hover:bg-[#c7d2fe] dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200',
);

/** Page canvas with the soft colour wash across the top. */
export const hubPage =
  'relative min-h-full max-md:!bg-transparent max-md:before:hidden bg-[#f7f8fc] text-[#0b1026] dark:bg-slate-950 dark:text-slate-100 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-[360px] before:bg-gradient-to-r before:from-[#e0e7ff] before:via-[#e0f2fe] before:to-[#fce7f3] before:opacity-70 before:[mask-image:linear-gradient(to_bottom,black,transparent)] dark:before:opacity-10';

export const ink = 'text-[#0b1026] dark:text-slate-50';
export const body = 'text-[#475569] dark:text-slate-300';
export const quiet = 'text-[#64748b] dark:text-slate-400';

/** White 24px card used for every list item and block. */
export const cardCls =
  'rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900';

/** 22px section title. */
export function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h2 className={cn('text-[22px] font-bold leading-[30px]', ink, className)} style={headingFont}>
      {children}
    </h2>
  );
}

/** Sentence-case small heading inside a card or panel. */
export function SmallHead({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h3 className={cn('text-[13px] font-semibold leading-5 text-[#64748b] dark:text-slate-400', className)}>{children}</h3>;
}

/** 52px search box with a magnifier. */
export function SearchBox({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <label className={cn('relative block min-w-0 flex-1', className)}>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-11 pr-4 text-[15px] text-[#0b1026] outline-none placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12"
      />
    </label>
  );
}

/** 52px square secondary icon button (filter, ⋯). `dot` shows an indigo dot when filters are on. */
export function IconBtn({
  label,
  onClick,
  kind,
  dot = false,
  className,
}: {
  label: string;
  onClick: () => void;
  kind: 'filter' | 'more';
  dot?: boolean;
  className?: string;
}) {
  const Icon = kind === 'filter' ? SlidersHorizontal : MoreHorizontal;
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cn(btn.secondary, 'relative !w-[52px] shrink-0 !px-0 md:!w-12', className)}>
      <Icon className="h-5 w-5" aria-hidden />
      {dot ? <span aria-hidden className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-[#4f46e5] ring-2 ring-white dark:ring-slate-900" /> : null}
    </button>
  );
}

/** 44px soft indigo chip with a remove ×, e.g. "Car: 5179KZ". */
export function RemoveChip({ children, onRemove, label }: { children: React.ReactNode; onRemove: () => void; label: string }) {
  return (
    <span className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#e0e7ff] pl-4 pr-1 text-[14px] font-semibold text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-200">
      {children}
      <button
        type="button"
        aria-label={label}
        onClick={onRemove}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-[#c7d2fe] dark:hover:bg-indigo-900"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </span>
  );
}

/** Choice pill inside a filter sheet or desktop toolbar (selected = gradient). */
export function ChoicePill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition',
        on
          ? 'bg-[#e0e7ff] text-[#4338ca] ring-[1.5px] ring-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-200'
          : 'border-[1.5px] border-[#d7dbe8] bg-white text-[#475569] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300',
      )}
    >
      {children}
    </button>
  );
}

/** Short number card with a 4px coloured top edge. */
export function NumberCard({
  label,
  value,
  edge,
  valueTone,
  helper,
  action,
}: {
  label: string;
  value: React.ReactNode;
  edge: 'indigo' | 'amber' | 'rose';
  valueTone?: string;
  helper?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const edgeCls = edge === 'amber' ? 'bg-[#f59e0b]' : edge === 'rose' ? 'bg-[#f43f5e]' : 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]';
  return (
    <article className={cn(cardCls, 'relative flex items-center justify-between gap-3 overflow-hidden p-4 lg:min-h-[152px] lg:flex-col lg:items-stretch lg:p-6')}>
      <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1', edgeCls)} />
      <div className="min-w-0">
        <p className={cn('text-[13px] font-semibold', quiet)}>{label}</p>
        <div className={cn('mt-1 text-[24px] font-bold leading-8 tabular-nums lg:text-[32px] lg:font-extrabold lg:leading-10', valueTone || ink)} style={headingFont}>
          {value}
        </div>
        {helper ? <div className={cn('mt-1 text-[13px] tabular-nums', quiet)}>{helper}</div> : null}
      </div>
      {action ? <div className="shrink-0 lg:self-start">{action}</div> : null}
    </article>
  );
}

/** The one main action on the page: full width at the bottom on a phone, a floating pill on a tablet. */
export function FloatingAction({ label, onClick, icon }: { label: string; onClick: () => void; icon: React.ReactNode }) {
  return (
    <PhoneFooter>
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full max-md:min-h-[52px] max-md:w-full max-md:rounded-2xl md:fixed md:right-4 md:z-40 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] px-6 text-[16px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.55)] active:scale-[0.98] lg:hidden"
      style={{ bottom: 'calc(var(--safe-b) + 92px)' }}
    >
      {icon}
      {label}
    </button>
    </PhoneFooter>
  );
}

/** One row in a bottom-sheet action list ("Refresh", "Spending summary"). */
export function SheetAction({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[56px] w-full items-center gap-4 rounded-2xl px-3 text-left hover:bg-[#f5f6fe] dark:hover:bg-slate-800"
    >
      <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300">
        {icon}
      </span>
      <span className="min-w-0">
        <span className={cn('block text-[15px] font-semibold', ink)}>{label}</span>
        {hint ? <span className={cn('block text-[13px]', quiet)}>{hint}</span> : null}
      </span>
    </button>
  );
}
