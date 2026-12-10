/**
 * Expense Hub (simple) — small shared pieces: dialog frame, status chip, plate box,
 * pill buttons, segmented choice, field styles. Stitch "Roam Fleet Business Finance" look.
 */
import React from 'react';
import { AlertCircle, X } from 'lucide-react';
import { bf } from '../bfUi';
import type { DocState } from './hubUi';

export const hub = {
  input:
    'w-full min-h-[44px] px-4 rounded-lg border border-[#c7c4d8] bg-[#ffffff] text-[16px] text-[#191c1e] placeholder:text-[#777587] outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#e2dfff] disabled:opacity-60 dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] dark:focus:ring-[#1e1b4b]',
  fieldLabel: 'block text-[14px] leading-[20px] font-medium text-[#191c1e] dark:text-[#f8fafc] mb-2',
  sectionHead: 'text-[12px] leading-[16px] font-semibold tracking-[0.08em] uppercase text-[#464555] dark:text-[#a1a1aa]',
  danger:
    'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-[#ffffff] border border-[#ba1a1a] text-[#ba1a1a] text-[14px] font-medium hover:bg-[#ffdad6] transition-colors disabled:opacity-50 dark:bg-[#16161f] dark:text-[#ffb4ab] dark:border-[#ffb4ab]',
  dangerSoft:
    'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-[#ffdad6] border border-[#ffdad6] text-[#93000a] text-[14px] font-medium hover:bg-[#ffb4ab] transition-colors disabled:opacity-50 dark:bg-[#3b1414] dark:border-[#3b1414] dark:text-[#ffb4ab]',
  amberBubble: 'inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#fef3c7] text-[#92400e] text-[12px] font-semibold tabular-nums dark:bg-[#3a2a0a] dark:text-[#fcd34d]',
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
    <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-4 overflow-y-auto bg-[#191c1e]/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby={labelledBy} className={`${bf.card} w-full ${width} p-6 sm:p-8 my-auto`}>
        {children}
      </div>
    </div>
  );
}

export function CloseButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={bf.btn} onClick={onClick} disabled={disabled}>
      Close <X className="w-4 h-4" aria-hidden />
    </button>
  );
}

const STATE_STYLE: Record<DocState, { label: string; chip: string; dot: string }> = {
  draft: { label: 'Draft', chip: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]', dot: 'bg-[#777587]' },
  waiting: { label: 'Waiting approval', chip: 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]', dot: 'bg-[#d97706]' },
  approved: { label: 'Approved', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]', dot: 'bg-[#005338]' },
  part_paid: { label: 'Partly paid', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]', dot: 'bg-[#005338]' },
  paid: { label: 'Paid', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]', dot: 'bg-[#005338]' },
  overdue: { label: 'Overdue', chip: 'bg-[#ffdad6] text-[#93000a] dark:bg-[#3b1414] dark:text-[#ffb4ab]', dot: 'bg-[#ba1a1a]' },
  rejected: { label: 'Rejected', chip: 'bg-[#ffdad6] text-[#93000a] dark:bg-[#3b1414] dark:text-[#ffb4ab]', dot: 'bg-[#ba1a1a]' },
  voided: { label: 'Voided', chip: 'bg-[#e6e8ea] text-[#464555] line-through dark:bg-[#2a2a35] dark:text-[#a1a1aa]', dot: 'bg-[#777587]' },
};

export function StatusChip({ state }: { state: DocState }) {
  const s = STATE_STYLE[state];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] leading-[18px] font-medium whitespace-nowrap ${s.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}

/** Number-plate box: "PK1234". */
export function PlateBox({ plate }: { plate: string }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#777587] bg-[#ffffff] text-[13px] font-bold tracking-[0.04em] text-[#191c1e] whitespace-nowrap dark:bg-[#16161f] dark:text-[#f8fafc] dark:border-[#a1a1aa]">
      {plate}
    </span>
  );
}

/** "3 cars" box when a bill covers several cars. */
export function CarsBox({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#c7c4d8] bg-[#f2f4f6] text-[13px] font-medium text-[#191c1e] whitespace-nowrap dark:bg-[#1f1f2a] dark:text-[#f8fafc] dark:border-[#2a2a35]">
      {count} cars
    </span>
  );
}

/** Rounded filter pill (selected = indigo). */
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
    ? 'bg-[#eceef0] text-[#191c1e] border-[#eceef0] hover:bg-[#e6e8ea] dark:bg-[#1f1f2a] dark:text-[#f8fafc] dark:border-[#1f1f2a]'
    : 'bg-[#ffffff] text-[#191c1e] border-[#c7c4d8] hover:bg-[#f2f4f6] dark:bg-[#16161f] dark:text-[#f8fafc] dark:border-[#2a2a35]';
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 rounded-full border text-[14px] font-medium whitespace-nowrap transition-colors ${
        on ? 'bg-[#4f46e5] text-[#ffffff] border-[#4f46e5]' : off
      }`}
    >
      {children}
    </button>
  );
}

/** Segmented choice ("Bank transfer / Card / Cash", "Every month / …"). */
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
    <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 p-1 rounded-lg bg-[#f2f4f6] border border-[#c7c4d8] dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-[44px] sm:min-h-[40px] px-3 rounded-md text-[14px] font-medium transition-colors ${
            value === id
              ? 'bg-[#4f46e5] text-[#ffffff]'
              : 'text-[#191c1e] hover:bg-[#e6e8ea] dark:text-[#f8fafc] dark:hover:bg-[#2a2a35]'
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
          <span key={i} className={`h-1.5 w-10 rounded-full ${i < step ? 'bg-[#4f46e5]' : 'bg-[#e6e8ea] dark:bg-[#2a2a35]'}`} />
        ))}
      </div>
      <span className={`${bf.body} ${bf.muted}`}>
        Step {step} of {of} · {label}
      </span>
    </div>
  );
}

export function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="py-8 px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <p className={`flex items-center gap-2 ${bf.body} ${bf.text}`}>
        <AlertCircle className={`w-[18px] h-[18px] shrink-0 ${bf.red}`} aria-hidden />
        {message}
      </p>
      <button type="button" className={`${bf.btn} shrink-0`} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 sm:px-6 py-5 flex items-center gap-4">
          <div className={`${bf.skeleton} h-4 w-20`} />
          <div className="flex-1 space-y-2">
            <div className={`${bf.skeleton} h-4 w-48`} />
            <div className={`${bf.skeleton} h-3 w-28`} />
          </div>
          <div className={`${bf.skeleton} h-6 w-24 rounded-full`} />
        </div>
      ))}
    </div>
  );
}
