/** In-app dialogs and side panels for Reports (never browser pop-ups). */
import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cx, r } from './reportsUi';

function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 600,
  testId,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  testId?: string;
}) {
  useEscape(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-6">
      <div className="absolute inset-0 bg-[#131b2e]/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className={cx(
          'relative w-full max-h-[92vh] flex flex-col rounded-t-[20px] max-md:rounded-t-[28px] sm:rounded-[20px] bg-[#ffffff] shadow-[0_24px_64px_rgba(19,27,46,0.24)] outline-none dark:bg-[#16161f]',
          r.text,
        )}
        style={{ maxWidth: width }}
      >
        <span aria-hidden className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-[#d7dbe8] sm:hidden" />
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 max-sm:pt-2 sm:pt-6 pb-4">
          <div className="min-w-0">
            <h2 className={r.h2}>{title}</h2>
            {subtitle ? <p className={cx(r.small, r.muted, 'mt-1')}>{subtitle}</p> : null}
          </div>
          <button type="button" className={r.round} onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 sm:px-6 pb-5 overflow-y-auto flex-1">{children}</div>
        {footer ? (
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 sm:px-6 py-4 max-md:pb-[calc(1rem+var(--phone-b))] border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            {footer}
          </div>
        ) : (
          <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />
        )}
      </div>
    </div>
  );
}

export function SidePanel({
  title,
  subtitle,
  onClose,
  children,
  footer,
  testId,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[70] flex justify-end max-md:items-end">
      <div className="absolute inset-0 bg-[#131b2e]/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        data-testid={testId}
        className={cx('relative w-full max-w-[560px] h-full max-md:h-auto max-md:max-h-[92dvh] max-md:max-w-none max-md:rounded-t-[28px] flex flex-col bg-[#faf8ff] shadow-[-16px_0_48px_rgba(19,27,46,0.18)] dark:bg-[#0b0b14]', r.text)}
      >
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-6 max-md:pt-5 pb-4 border-b border-[#c7c4d8]/60 dark:border-[#2a2a35]">
          <div className="min-w-0">
            <h2 className={r.h2}>{title}</h2>
            {subtitle ? <p className={cx(r.small, r.muted, 'mt-1')}>{subtitle}</p> : null}
          </div>
          <button type="button" className={r.round} onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">{children}</div>
        {footer ? <div className="px-5 sm:px-6 py-4 max-md:pb-[calc(1rem+var(--phone-b))] border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">{footer}</div> : <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />}
      </aside>
    </div>
  );
}

/** Pill segmented control (Week / Month / …). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap p-1 rounded-full bg-[#eaedff] border border-[#c7c4d8]/60 gap-1 dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cx(
            'min-h-[44px] max-md:min-h-[48px] max-md:px-3 px-4 rounded-full text-[14px] font-medium transition-colors',
            value === o.value
              ? 'bg-[#ffffff] text-[#131b2e] shadow-[0_1px_3px_rgba(19,27,46,0.12)] dark:bg-[#16161f] dark:text-[#f8fafc]'
              : 'text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa]',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A tick chip used for "What to include". */
export function TickChip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        'inline-flex items-center gap-1.5 min-h-[48px] sm:min-h-[40px] px-3.5 rounded-full border text-[14px] font-medium transition-colors',
        on
          ? 'bg-[#e2dfff] border-[#c3c0ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:border-[#3730a3] dark:text-[#a5b4fc]'
          : 'bg-[#ffffff] border-[#c7c4d8] text-[#464555] hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#a1a1aa]',
      )}
    >
      {on ? '✓ ' : ''}
      {label}
    </button>
  );
}

export const fieldClass =
  'w-full min-h-[44px] max-md:min-h-[48px] px-3 rounded-xl bg-[#ffffff] border border-[#c7c4d8] text-[14px] text-[#131b2e] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/40 dark:bg-[#0b0b14] dark:border-[#2a2a35] dark:text-[#f8fafc]';
