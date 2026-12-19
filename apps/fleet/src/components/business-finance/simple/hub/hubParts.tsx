/**
 * Expense Hub (simple) — small shared pieces: dialog frame, status chip, plate box,
 * pill buttons, segmented choice, field styles. Stitch file 13 look (Roam dusk), shared with Bank & Cards.
 * Same exports and props as before; only the look changed.
 */
import React from 'react';
import { AlertCircle, X } from 'lucide-react';
import { btn, headingFont, inputCls, labelCls } from '../../bfLook';
import type { DocState } from './hubUi';

export const hub = {
  /** The kit input with a min height, so textareas can grow. */
  input: `${inputCls.replace('h-[52px]', 'min-h-[52px]').replace('md:h-12', 'md:min-h-12')} disabled:opacity-60`,
  fieldLabel: labelCls,
  sectionHead: 'text-[13px] leading-5 font-semibold text-[#64748b] dark:text-slate-400',
  danger: `${btn.danger} disabled:opacity-50`,
  dangerSoft:
    'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#ffe4e6] bg-[#ffe4e6] px-5 text-[15px] font-semibold text-[#be123c] transition hover:bg-[#fecdd3] disabled:opacity-50 md:h-12 dark:border-rose-950 dark:bg-rose-950/50 dark:text-rose-300',
  amberBubble:
    'inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#fef3c7] text-[#b45309] text-[12px] font-bold tabular-nums dark:bg-amber-950/60 dark:text-amber-300',
} as const;

/** Fixed overlay + centred card. Esc and the labelled "Close ×" button both close it. */
export function HubDialog({
  labelledBy,
  onClose,
  busy = false,
  width = 'max-w-[640px]',
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  busy?: boolean;
  width?: string;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-4 overflow-y-auto bg-[#0b1026]/40 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`w-full ${width} my-auto rounded-[28px] bg-white p-6 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:p-8 dark:bg-slate-900`}
      >
        {children}
      </div>
    </div>
  );
}

export function CloseButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={`${btn.secondary} !h-11 !px-4`} onClick={onClick} disabled={disabled}>
      Close <X className="w-4 h-4" aria-hidden />
    </button>
  );
}

const STATE_STYLE: Record<DocState, { label: string; chip: string }> = {
  draft: { label: 'Draft', chip: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300' },
  waiting: { label: 'Waiting approval', chip: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300' },
  approved: { label: 'Approved', chip: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-300' },
  part_paid: { label: 'Partly paid', chip: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-950/60 dark:text-sky-300' },
  paid: { label: 'Paid', chip: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300' },
  overdue: { label: 'Overdue', chip: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/60 dark:text-rose-300' },
  rejected: { label: 'Rejected', chip: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/60 dark:text-rose-300' },
  voided: { label: 'Voided', chip: 'bg-[#f1f5f9] text-[#64748b] line-through dark:bg-slate-800 dark:text-slate-400' },
};

export function StatusChip({ state }: { state: DocState }) {
  const s = STATE_STYLE[state];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5 ${s.chip}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden />
      {s.label}
    </span>
  );
}

/** Number-plate box: "PK1234". */
export function PlateBox({ plate }: { plate: string }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold leading-5 text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
      {plate}
    </span>
  );
}

/** "3 cars" box when a bill covers several cars. */
export function CarsBox({ count }: { count: number }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#d7dbe8] bg-[#f5f6fe] px-2 py-0.5 text-[13px] font-semibold leading-5 text-[#0b1026] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
      {count} cars
    </span>
  );
}

/** Rounded filter pill (selected = soft indigo with an indigo ring). */
export function Pill({
  on,
  onClick,
  children,
  soft = false,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
  soft?: boolean;
}) {
  const off = soft
    ? 'bg-[#f1f5f9] text-[#334155] border-[#f1f5f9] hover:bg-[#e2e8f0] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-800'
    : 'bg-white text-[#475569] border-[#d7dbe8] hover:bg-[#f8f9fe] dark:bg-slate-900 dark:text-slate-300 dark:border-slate-600';
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex items-center justify-center min-h-[44px] px-4 rounded-full border-[1.5px] text-[14px] font-semibold whitespace-nowrap transition-colors ${
        on ? 'bg-[#e0e7ff] text-[#4338ca] border-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-400' : off
      }`}
    >
      {children}
    </button>
  );
}

/** Segmented choice ("Bank transfer / Card / Cash", "Every month / …"). Wraps on narrow phones. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-[16px] bg-[#f1f5f9] p-1 dark:bg-slate-800">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-[44px] flex-1 basis-[calc(50%-4px)] sm:basis-0 whitespace-nowrap rounded-[12px] px-3 text-[14px] font-semibold transition-colors ${
            value === id
              ? 'bg-white text-[#4338ca] shadow-[0_4px_12px_-4px_rgba(79,70,229,0.35)] dark:bg-slate-900 dark:text-indigo-300'
              : 'text-[#475569] hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-900/60'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Step bar: "Step 1 of 2 · Details". */
export function StepBar({ step, of = 2, label }: { step: number; of?: number; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1.5" aria-hidden>
        {Array.from({ length: of }).map((_, i) => (
          <span key={i} className={`h-1.5 w-10 rounded-full ${i < step ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]' : 'bg-[#e9ecf5] dark:bg-slate-700'}`} />
        ))}
      </div>
      <span className="text-[13px] text-[#64748b] dark:text-slate-400">
        Step {step} of {of} · {label}
      </span>
    </div>
  );
}

export function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="py-8 px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <p className="flex items-center gap-2 text-[15px] text-[#0b1026] dark:text-slate-100" style={headingFont}>
        <AlertCircle className="w-[18px] h-[18px] shrink-0 text-[#e11d48]" aria-hidden />
        {message}
      </p>
      <button type="button" className={`${btn.secondary} shrink-0`} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[#f0f2f8] dark:divide-slate-800" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 sm:px-6 py-5 flex items-center gap-4">
          <div className="h-4 w-20 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-48 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
            <div className="h-3 w-28 animate-pulse rounded-full bg-[#f5f6fe] dark:bg-slate-800/60" />
          </div>
          <div className="h-6 w-24 animate-pulse rounded-full bg-[#f5f6fe] dark:bg-slate-800/60" />
        </div>
      ))}
    </div>
  );
}
