import React from 'react';
import { ArrowLeft, Loader2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { usePermissions } from '../../hooks/usePermissions';
import { btn, headingFont } from '../settings/settingsLook';
import { NotOnPhone, PhoneFixed, PhonePages } from '../phone/PhoneFrame';
import { useCurrentInView } from '../phone/useCurrentInView';

/**
 * Stitch Money look (projects "Roam Fleet Money" phone + web, 18 Dec). Look only; no data here.
 * Cards, chips, states and buttons are shared with Maintenance / Tolls so the sections match.
 */
export { btn, headingFont, Chip, Panel, IconCircle, SCard } from '../settings/settingsLook';
export {
  MCard,
  MChip,
  StatCard,
  StateEmpty,
  StateError,
  StateLoading,
  StateNoMatch,
  sheetOnPhone,
  fullOnPhone,
} from '../vehicles/maintenance-logging/maintLook';
export { TollPopup as MoneyPopup, Grabber, inputCls, labelCls, helpCls, PlateBox, CarLabel } from '../toll-tags/tollLook';
export { DriverAvatar } from '../drivers/look/lookPieces';

const MINUS = '−';

/**
 * The one Money formatter: J$ with two decimals, a real minus sign, never "JMD" or a bare "$".
 * `sign: 'always'` adds "+" to money in (used for adjustments).
 */
export function jd(n: number | null | undefined, opts: { sign?: 'auto' | 'always' } = {}): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Math.round(Number(n) * 100) / 100;
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (v < 0) return `${MINUS}J$${abs}`;
  if (opts.sign === 'always' && v > 0) return `+J$${abs}`;
  return `J$${abs}`;
}

/** Money out: always shown with a minus (zero stays J$0.00). */
export function jdOut(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return jd(-Math.abs(Number(n)));
}

/** "Nov 2 – Nov 8, 2026" from two yyyy-MM-dd dates. */
export function periodLabel(startDate: string, endDate: string): string {
  if (!startDate || !endDate) return '';
  const p = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y!, (m ?? 1) - 1, d ?? 1);
  };
  const a = p(startDate);
  const b = p(endDate);
  const md = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (a.getFullYear() !== b.getFullYear()) {
    return `${md(a)}, ${a.getFullYear()} – ${md(b)}, ${b.getFullYear()}`;
  }
  return `${md(a)} – ${md(b)}, ${b.getFullYear()}`;
}

/** Read / write one value in the web address without a reload (reload and Back keep the view). */
export function readParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(key);
}

export function writeParams(next: Record<string, string | null | undefined>) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(next)) {
    if (v == null || v === '') url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  const s = url.searchParams.toString();
  window.history.replaceState(window.history.state, '', `${url.pathname}${s ? `?${s}` : ''}`);
}

/** The 4 Money pages, in the Stitch pill order. */
const MONEY_PAGES: { id: string; label: string }[] = [
  { id: 'earnings', label: 'Earnings' },
  { id: 'earnings-policy', label: 'Earnings Policy' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'owed-to-drivers', label: 'Owed to drivers' },
];

/** Phone + tablet: one sliding row of the Money pages. Desktop uses the top menu. */
export function MoneyPageStrip({ current, onNavigate }: { current: string; onNavigate?: (page: string) => void }) {
  const { canView } = usePermissions();
  const pages = MONEY_PAGES.filter((p) => canView(p.id === 'owed-to-drivers' ? 'earnings-policy' : p.id));
  const rowRef = useCurrentInView(current, pages.length);

  if (!onNavigate || pages.length < 2) return null;
  return (
    <PhonePages items={pages} current={current} onPick={onNavigate}>
    <nav aria-label="Money pages" className="-mx-4 px-4 lg:hidden" data-testid="money-page-strip">
      <div ref={rowRef} className="flex items-center gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pages.map((p) => {
          const on = p.id === current;
          return (
            <button
              key={p.id}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => (on ? undefined : onNavigate(p.id))}
              className={cn(
                'min-h-[44px] shrink-0 rounded-full px-4 text-[13px] font-semibold transition-all active:scale-95',
                on
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : 'border border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </nav>
    </PhonePages>
  );
}

/** Desktop: 36px title + quiet line, actions at the right. Phone: the top bar has the title; the words stay off the page. */
export function MoneyHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 max-md:empty:hidden md:flex-row md:items-start md:justify-between md:gap-4">
      <NotOnPhone><div className="min-w-0">
        <h1
          className="hidden text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] md:block dark:text-slate-50"
          style={headingFont}
        >
          {title}
        </h1>
        {subtitle ? <p className="text-[13px] leading-5 text-[#64748b] md:mt-1 md:text-[15px] md:leading-[22px] dark:text-slate-400">{subtitle}</p> : null}
      </div></NotOnPhone>
      {actions ? <div className="flex flex-wrap gap-3 md:shrink-0">{actions}</div> : null}
    </div>
  );
}

/** Pill tabs (Earnings platforms, Wallet tabs, Policy tabs). Real tab roles. */
export function PillTabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  items: { id: T; label: string; /** Before the word: a logo. */ lead?: React.ReactNode }[];
  label: string;
  className?: string;
}) {
  const rowRef = useCurrentInView(String(value), items.length);
  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label={label}
      className={cn(
        'inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] [scrollbar-width:none] dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold transition md:min-w-[80px]',
              on
                ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                : 'text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            {t.lead}
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Words for a failed save: the real reason when the server or a rule gave one,
 * else the plain "check your connection" line. Null when it was a network failure.
 */
export function failReason(e: unknown): string | null {
  const msg = e instanceof Error ? e.message.trim() : '';
  if (!msg || /failed to fetch|network|load failed|server error|^failed to |didn't save|timeout/i.test(msg)) return null;
  return msg;
}

/** Soft rose strip for a failed save / remove. Announced. */
export function FailStrip({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300">
      <span className="min-w-0 flex-1">{children}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="min-h-[44px] rounded-xl px-3 font-semibold underline-offset-2 hover:underline">
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** Button label that turns into "Saving…" with a spinner. */
export function BusyLabel({ busy, children, busyText = 'Saving…' }: { busy: boolean; children: React.ReactNode; busyText?: string }) {
  return busy ? (
    <>
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {busyText}
    </>
  ) : (
    <>{children}</>
  );
}

/**
 * Confirm pop-up (desktop 480px card, phone bottom sheet). Specific title and verb, never "Are you sure?" / "Yes".
 * While busy it can't be closed; a failure shows a rose strip and keeps it open.
 */
export function ConfirmPopup({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  onConfirm,
  busy = false,
  danger = false,
  error,
  cancelLabel = 'Cancel',
  confirmDisabled = false,
  testId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children?: React.ReactNode;
  /** Leave out for an information-only pop-up (just a Close button). */
  confirmLabel?: string;
  onConfirm?: () => void;
  busy?: boolean;
  danger?: boolean;
  error?: string | null;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  testId?: string;
}) {
  const phone = useIsMobile();
  const close = () => {
    if (!busy) onOpenChange(false);
  };
  const footer = (
    <>
      <button type="button" onClick={close} disabled={busy} className={cn(btn.secondary, phone && 'w-full')}>
        {confirmLabel ? cancelLabel : 'Close'}
      </button>
      {confirmLabel && onConfirm ? (
        <button
          type="button"
          onClick={() => !busy && onConfirm()}
          disabled={busy || confirmDisabled}
          className={cn(danger ? btn.danger : btn.primary, phone && 'w-full', danger && '!border-transparent !bg-[#e11d48] !text-white hover:!bg-[#be123c]')}
          data-testid={testId ? `${testId}-confirm` : undefined}
        >
          <BusyLabel busy={busy}>{confirmLabel}</BusyLabel>
        </button>
      ) : null}
    </>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onInteractOutside={(e) => busy && e.preventDefault()}
        className={cn(
          'gap-0 rounded-[28px] border-0 bg-white p-6 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:max-w-[480px] md:p-7 dark:bg-slate-900',
          phone &&
            '!bottom-0 !left-0 !top-auto !max-h-[92dvh] !w-full !max-w-full !translate-x-0 !translate-y-0 overflow-y-auto !rounded-b-none !rounded-t-[28px] !pb-[max(24px,var(--safe-b))] !pt-3',
        )}
      >
        {phone ? <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" /> : null}
        <DialogTitle className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {title}
        </DialogTitle>
        <DialogDescription asChild>
          <div className="mt-2 space-y-3 text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">{children}</div>
        </DialogDescription>
        {error ? (
          <div className="mt-4">
            <FailStrip onRetry={onConfirm}>{error}</FailStrip>
          </div>
        ) : null}
        <div className={cn('mt-6 flex gap-3', phone ? 'flex-col-reverse' : 'justify-end')}>{footer}</div>
      </DialogContent>
    </Dialog>
  );
}

/** "Discard changes?" asked when closing an editor with edits. */
export function DiscardChangesPopup({ open, onKeep, onDiscard }: { open: boolean; onKeep: () => void; onDiscard: () => void }) {
  return (
    <ConfirmPopup
      open={open}
      onOpenChange={(o) => (!o ? onKeep() : undefined)}
      title="Discard changes?"
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      onConfirm={onDiscard}
      danger
      testId="discard-changes"
    >
      <p>What you typed here will be lost.</p>
    </ConfirmPopup>
  );
}

/**
 * Long form pop-up: a centred desktop card (width by `size`), and on a phone a full-screen white step
 * with a Back/Cancel button, title, and a sticky bottom bar above the safe area.
 */
export function MoneyDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  phoneBack = 'Cancel',
  locked = false,
  testId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Phone top-left button label ("Cancel" or "Back"). */
  phoneBack?: 'Cancel' | 'Back';
  /** While saving: Escape, outside click and × do nothing. */
  locked?: boolean;
  testId?: string;
}) {
  const phone = useIsMobile();
  const close = () => {
    if (!locked) onOpenChange(false);
  };
  const width = size === 'sm' ? 'sm:max-w-[480px]' : size === 'lg' ? 'sm:max-w-[720px]' : 'sm:max-w-[560px]';
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        onEscapeKeyDown={(e) => locked && e.preventDefault()}
        onInteractOutside={(e) => locked && e.preventDefault()}
        className={cn(
          'flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-[28px] border-0 bg-white p-0 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:bg-slate-900',
          width,
          phone &&
            '!inset-0 !left-0 !top-0 !h-[100dvh] !max-h-[100dvh] !w-full !max-w-full !translate-x-0 !translate-y-0 !rounded-none',
        )}
      >
        <div className={cn('flex shrink-0 items-start gap-3 px-5 pt-4 md:px-7 md:pt-7', phone && 'pt-[max(16px,var(--safe-t))]')}>
          {phone ? (
            <button type="button" onClick={close} disabled={locked} className={cn(btn.secondary, '!h-11 !px-3 shrink-0')}>
              {phoneBack === 'Back' ? <ArrowLeft className="h-4 w-4" aria-hidden /> : null}
              {phoneBack}
            </button>
          ) : null}
          <div className="min-w-0 flex-1 pt-1">
            <DialogTitle className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
              {title}
            </DialogTitle>
            <DialogDescription className={cn('mt-1 text-[14px] text-[#64748b] dark:text-slate-400', !description && 'sr-only')}>
              {description || title}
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
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-5 md:px-7">{children}</div>
        {footer ? (
          <div
            className={cn(
              'shrink-0 border-t border-[#eef0f6] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 md:px-7',
              phone && 'pb-[max(16px,var(--safe-b))]',
            )}
          >
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">{footer}</div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
