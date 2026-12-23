/**
 * Bank & Cards look (Stitch "Roam Fleet Business Finance" phone file, screens 13–17 and 41–63).
 * Built on the Business Finance kit (bfLook). Look only: no data here.
 * Phone (under lg) uses phone parts; desktop keeps its layout with the same colours.
 */
import React from 'react';
import { AlertCircle, ChevronDown, Info, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { MoneyPopup, btn, headingFont, inputCls, labelCls, helpCls } from '../bfLook';

export { btn, headingFont, inputCls, labelCls, helpCls };

/** Text, card and line colours shared by every Bank & Cards screen. */
export const bc = {
  page: 'min-h-full max-md:!bg-transparent bg-[#f7f8fc] text-[#0b1026] dark:bg-slate-950 dark:text-slate-50',
  main: 'mx-auto w-full max-w-[1200px] space-y-6 max-md:space-y-4 max-md:!p-0 px-4 py-5 sm:px-8 sm:py-8',
  ink: 'text-[#0b1026] dark:text-slate-50',
  body: 'text-[#475569] dark:text-slate-300',
  muted: 'text-[#64748b] dark:text-slate-400',
  indigo: 'text-[#4338ca] dark:text-indigo-300',
  good: 'text-[#047857] dark:text-emerald-300',
  bad: 'text-[#be123c] dark:text-rose-300',
  warn: 'text-[#b45309] dark:text-amber-300',
  card: 'rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900',
  line: 'border-[#eef0f6] dark:border-slate-800',
  rows: 'divide-y divide-[#f0f2f8] dark:divide-slate-800',
  panel: 'rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60',
  h2: 'text-[22px] font-bold leading-7 text-[#0b1026] dark:text-slate-50',
  section: 'text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50',
  small: 'text-[13px] leading-[18px]',
  text: 'text-[15px] leading-[22px]',
  skeleton: 'animate-pulse rounded-xl bg-[#eef0f6] dark:bg-slate-800',
} as const;

/** Row-sized buttons: 52px on phones, 44px in desktop lists. */
export const rowBtn = {
  secondary: cn(btn.secondary, 'lg:!h-11 lg:!px-4 lg:!text-[14px]'),
  danger: cn(btn.danger, 'lg:!h-11 lg:!px-4 lg:!text-[14px]'),
  /** Soft indigo: the main action on a row when the screen already has its one gradient button. */
  soft: cn(
    'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] bg-[#eef2ff] px-5 text-[15px] font-semibold text-[#4338ca] transition hover:bg-[#e0e7ff] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 md:h-12 lg:!h-11 lg:!px-4 lg:!text-[14px] dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60',
  ),
};

/** Choice button (segmented / chip choices): picked = soft indigo with an indigo edge. */
export function choiceCls(on: boolean, className?: string) {
  return cn(
    'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] px-4 text-[15px] font-semibold transition active:scale-[0.98] md:min-h-12',
    on
      ? 'border-[#4f46e5] bg-[#eef2ff] text-[#4338ca] dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200'
      : 'border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
    className,
  );
}

/** Soft tinted note (indigo info, rose problem, emerald good, amber warning). */
export function InfoPanel({
  tone = 'indigo',
  icon,
  children,
  testId,
  className,
}: {
  tone?: 'indigo' | 'rose' | 'emerald' | 'amber';
  icon?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const tones = {
    indigo: 'bg-[#eef2ff] text-[#1e1b4b] dark:bg-indigo-950/50 dark:text-indigo-100',
    rose: 'bg-[#fff1f2] text-[#881337] dark:bg-rose-950/40 dark:text-rose-100',
    emerald: 'bg-[#ecfdf5] text-[#064e3b] dark:bg-emerald-950/40 dark:text-emerald-100',
    amber: 'bg-[#fef3c7] text-[#78350f] dark:bg-amber-950/40 dark:text-amber-100',
  } as const;
  const iconTone = {
    indigo: 'text-[#4f46e5] dark:text-indigo-300',
    rose: 'text-[#e11d48] dark:text-rose-300',
    emerald: 'text-[#059669] dark:text-emerald-300',
    amber: 'text-[#d97706] dark:text-amber-300',
  } as const;
  return (
    <div className={cn('flex items-start gap-3 rounded-2xl px-4 py-3.5 text-[15px] leading-[22px]', tones[tone], className)} data-testid={testId}>
      <span className={cn('mt-0.5 shrink-0', iconTone[tone])} aria-hidden>
        {icon ?? (tone === 'rose' ? <AlertCircle className="h-[18px] w-[18px]" /> : <Info className="h-[18px] w-[18px]" />)}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Native select in the kit's 52px input shape with a chevron. */
export function SelectBox({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...rest} className={cn(inputCls, 'appearance-none pr-11', className)}>
        {children}
      </select>
      <ChevronDown className={cn('pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2', bc.muted)} aria-hidden />
    </div>
  );
}

/** Grey placeholder rows while a list loads. */
export function SkeletonRows({ rows = 4, label = 'Loading…' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className="space-y-3 p-4 sm:p-6">
      <p className={cn(bc.small, bc.muted)}>{label}</p>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={cn(bc.skeleton, 'h-16 w-full')} />
      ))}
    </div>
  );
}

/** Couldn't load, inside a card or list, with Try again. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#ffe4e6] text-[#e11d48]">
        <AlertCircle className="h-6 w-6" />
      </span>
      <p className={cn(bc.text, bc.ink, 'max-w-md')}>{message}</p>
      <button type="button" className={btn.secondary} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/**
 * Small pop-up: a bottom sheet on a phone, a 480px dialog on desktop. While busy it can't be closed.
 */
export function BcSheet({
  open = true,
  onClose,
  title,
  description,
  busy = false,
  children,
  footer,
  testId,
}: {
  open?: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  busy?: boolean;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}) {
  return (
    <MoneyPopup
      open={open}
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={title}
      description={description}
      footer={footer}
    >
      <div data-testid={testId}>{children}</div>
    </MoneyPopup>
  );
}

/**
 * Long pop-up: a full-screen white step on a phone (Close at the top left, sticky bottom bar above the
 * safe area), a centred card on desktop. Put the bottom buttons in `footer`, or inside the body in a
 * <StepFooter> (sticks to the bottom while the body scrolls).
 */
export function BcStep({
  title,
  titleId,
  subtitle,
  onClose,
  locked = false,
  children,
  footer,
  size = 'md',
  testId,
  head,
}: {
  title: React.ReactNode;
  titleId?: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  locked?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  testId?: string;
  /** Extra header content under the title (amount, chips). */
  head?: React.ReactNode;
}) {
  const phone = useIsMobile();
  const close = () => {
    if (!locked) onClose();
  };
  const width =
    size === 'sm' ? 'sm:max-w-[480px]' : size === 'lg' ? 'sm:max-w-[720px]' : size === 'xl' ? 'sm:max-w-[1000px]' : 'sm:max-w-[560px]';
  return (
    <Dialog open onOpenChange={(o) => (!o ? close() : undefined)}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        {...(titleId ? { 'aria-labelledby': titleId } : {})}
        onEscapeKeyDown={(e) => locked && e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className={cn(
          'flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-[28px] border-0 bg-white p-0 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:bg-slate-900',
          width,
          phone && '!inset-0 !left-0 !top-0 !h-[100dvh] !max-h-[100dvh] !w-full !max-w-full !translate-x-0 !translate-y-0 !rounded-none',
        )}
      >
        <div className={cn('shrink-0 px-5 pt-4 md:px-7 md:pt-7', phone && 'pt-[max(16px,var(--safe-t))]')}>
          <div className="flex items-start gap-3">
            {phone ? (
              <button type="button" onClick={close} disabled={locked} className={cn(btn.secondary, '!h-11 shrink-0 !px-4')}>
                Close
              </button>
            ) : null}
            <div className="min-w-0 flex-1 pt-1">
              <DialogTitle {...(titleId ? { id: titleId } : {})} className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                {title}
              </DialogTitle>
              <DialogDescription className={cn('mt-0.5 text-[14px] text-[#64748b] dark:text-slate-400', !subtitle && 'sr-only')}>
                {subtitle || (typeof title === 'string' ? title : 'Details')}
              </DialogDescription>
            </div>
            {!phone ? (
              <button
                type="button"
                aria-label="Close"
                onClick={close}
                disabled={locked}
                className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            ) : null}
          </div>
          {head}
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-5 md:px-7">
          <div className={cn('flex-1', footer ? 'pb-5' : '')}>{children}</div>
        </div>
        {footer ? <StepFooter fixed>{footer}</StepFooter> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Bottom button bar of a step: sticky at the bottom of the body (or fixed below it with `fixed`). */
export function StepFooter({ children, fixed = false }: { children: React.ReactNode; fixed?: boolean }) {
  return (
    <div
      className={cn(
        'z-10 border-t border-[#eef0f6] bg-white py-4 pb-[max(16px,var(--safe-b))] dark:border-slate-800 dark:bg-slate-900',
        fixed ? 'shrink-0 px-5 md:px-7' : 'sticky bottom-0 -mx-5 mt-6 px-5 md:-mx-7 md:px-7',
      )}
    >
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">{children}</div>
    </div>
  );
}

/** Status chip with a dot (never wraps). */
export const chipTone = {
  rose: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/50 dark:text-rose-300',
  amber: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
  emerald: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300',
  indigo: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-300',
  violet: 'bg-[#ede9fe] text-[#6d28d9] dark:bg-violet-950/60 dark:text-violet-300',
  sky: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-950/60 dark:text-sky-300',
  neutral: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300',
} as const;

export function BcChip({
  tone,
  children,
  className,
  title,
  testId,
}: {
  tone: keyof typeof chipTone;
  children: React.ReactNode;
  className?: string;
  title?: string;
  testId?: string;
}) {
  return (
    <span
      title={title}
      data-testid={testId}
      className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5', chipTone[tone], className)}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** Phone number card: label + one line at the left, the number at the right. Desktop: big number card. */
export function NumberCard({
  label,
  value,
  hint,
  edge,
  icon,
  loading,
  error,
  onRetry,
  action,
  valueClass,
  className,
}: {
  label: string;
  value: string | null;
  hint?: React.ReactNode;
  edge: 'indigo' | 'rose' | 'amber' | 'emerald' | 'sky';
  icon?: React.ReactNode;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  action?: React.ReactNode;
  valueClass?: string;
  className?: string;
}) {
  const edges = {
    indigo: 'lg:border-t-4 lg:border-t-[#4f46e5]',
    rose: 'lg:border-t-4 lg:border-t-[#e11d48]',
    amber: 'lg:border-t-4 lg:border-t-[#d97706]',
    emerald: 'lg:border-t-4 lg:border-t-[#059669]',
    sky: 'lg:border-t-4 lg:border-t-[#0ea5e9]',
  } as const;
  const tiles = {
    indigo: 'bg-[#e0e7ff] text-[#4f46e5]',
    rose: 'bg-[#ffe4e6] text-[#e11d48]',
    amber: 'bg-[#fef3c7] text-[#d97706]',
    emerald: 'bg-[#d1fae5] text-[#059669]',
    sky: 'bg-[#e0f2fe] text-[#0284c7]',
  } as const;
  return (
    <article className={cn(bc.card, edges[edge], 'flex flex-col p-4 lg:p-6', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn('text-[15px] font-semibold lg:text-[14px]', bc.ink, 'lg:text-[#475569] lg:dark:text-slate-400')}>{label}</p>
          {!loading && !error && hint ? <p className={cn(bc.small, bc.muted, 'mt-1 lg:hidden')}>{hint}</p> : null}
          {value != null && !loading && !error ? (
            <p
              className={cn('mt-2 hidden text-[28px] font-extrabold leading-9 tracking-[-0.02em] tabular-nums lg:block', valueClass ?? bc.ink)}
              style={headingFont}
            >
              {value}
            </p>
          ) : null}
        </div>
        {value != null && !loading && !error ? (
          <p className={cn('shrink-0 pt-0.5 text-[18px] font-bold tabular-nums lg:hidden', valueClass ?? bc.ink)} style={headingFont}>
            {value}
          </p>
        ) : null}
        {icon ? (
          <span aria-hidden className={cn('hidden h-11 w-11 shrink-0 items-center justify-center rounded-full lg:inline-flex', tiles[edge])}>
            {icon}
          </span>
        ) : null}
      </div>
      {loading ? (
        <div className="mt-3 space-y-2" aria-hidden>
          <div className={cn(bc.skeleton, 'h-7 w-28')} />
          <div className={cn(bc.skeleton, 'h-3 w-36')} />
        </div>
      ) : error ? (
        <div className="mt-3">
          <p className={cn(bc.small, bc.bad)}>Couldn't load.</p>
          {onRetry ? (
            <button type="button" className={cn(rowBtn.secondary, 'mt-2')} onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {hint ? <p className={cn(bc.small, bc.muted, 'mt-3 hidden lg:block')}>{hint}</p> : null}
          {action}
        </>
      )}
    </article>
  );
}
