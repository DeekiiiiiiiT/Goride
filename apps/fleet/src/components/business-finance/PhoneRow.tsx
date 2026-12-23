/** Compact phone rows for Business Finance, Driver Settlements and Week Reconciliation: name, the facts that matter, tap to open. */
import React, { useLayoutEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../ui/utils';

/** One white card holding rows with thin lines between them. */
export function PhoneRowCard({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('divide-y divide-[#f0f2f8] overflow-hidden rounded-[20px] border border-[#e9ecf5] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Names the rows under it inside the same card. */
export function PhoneRowGroup({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 bg-[#f5f6fe] px-4 py-2 text-[13px] font-bold text-[#4338ca]">
      <span>{children}</span>
      {right}
    </div>
  );
}

export function PhoneRow({
  title,
  sub,
  value,
  valueClass,
  under,
  lead,
  bold = false,
  onOpen,
  openLabel,
  trail,
  testId,
  buttonTestId,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  value?: React.ReactNode;
  valueClass?: string;
  /** Below the value: a status chip or a second number. */
  under?: React.ReactNode;
  /** Before the name: an icon or a picture. */
  lead?: React.ReactNode;
  bold?: boolean;
  onOpen?: () => void;
  /** What tapping does, for a screen reader: "Open Fuel". */
  openLabel?: string;
  /** Beside the row, with its own tap: a 48px icon button. */
  trail?: React.ReactNode;
  testId?: string;
  buttonTestId?: string;
}) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words text-[15px] leading-5 text-[#0b1026]', bold ? 'font-bold' : 'font-medium')}>{title}</span>
        {sub ? <span className="mt-0.5 block break-words text-[13px] leading-[18px] text-[#64748b]">{sub}</span> : null}
      </span>
      {value != null || under ? (
        <span className="flex max-w-[60%] shrink-0 flex-col items-end gap-1 text-right">
          {value != null ? <span className={cn('text-[15px] leading-5 tabular-nums text-[#0b1026]', bold ? 'font-bold' : 'font-semibold', valueClass)}>{value}</span> : null}
          {under}
        </span>
      ) : null}
    </>
  );
  const box = 'flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left';
  if (!onOpen) return <div className={cn(box, trail && 'pr-1')} data-testid={testId}>{body}{trail}</div>;
  return (
    <div className="flex items-center" data-testid={testId}>
      <button type="button" className={cn(box, 'min-w-0 flex-1 pr-2.5 active:bg-[#f5f6fe]')} onClick={onOpen} data-testid={buttonTestId}>
        {openLabel ? <span className="sr-only">{openLabel}. </span> : null}
        {body}
        {trail ? null : <ChevronRight className="h-5 w-5 shrink-0 text-[#94a3b8]" aria-hidden />}
      </button>
      {trail}
    </div>
  );
}

/** A sliding row of tabs keeps the chosen one (`aria-selected`) in view. Put the ref on the part that slides. */
export function useChosenTabInView<T extends HTMLElement = HTMLDivElement>(chosen: string) {
  const row = useRef<T>(null);
  useLayoutEffect(() => {
    const box = row.current;
    const on = box?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="step"]');
    if (!box || !on) return;
    const place = () => {
      const a = on.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      box.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    return () => watch.disconnect();
  }, [chosen]);
  return row;
}
