import React, { useEffect, useRef } from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { ArrowDownLeft, ArrowUpRight, Check, CheckCircle2, Info } from 'lucide-react';
import { cn } from '../../ui/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { ValueSkeleton } from '../../ui/LoadingSkeletons';
import { useFleetNavModel } from '../../layout/useFleetNavModel';
import { btn, headingFont, jd } from '../../money/moneyLook';

/**
 * Stitch Driver Settlements look (projects "Roam Fleet Driver Settlements" phone + web, 18 Dec).
 * Look only; no data here. Built on the Money kit so Business Finance matches Money.
 */
export {
  btn,
  headingFont,
  jd,
  jdOut,
  periodLabel,
  readParam,
  writeParams,
  PillTabs,
  FailStrip,
  BusyLabel,
  failReason,
  ConfirmPopup,
  MoneyDialog as SettleDialog,
  MoneyPopup as SettlePopup,
  MCard,
  MChip,
  Panel,
  StateEmpty,
  StateError,
  StateLoading,
  StateNoMatch,
  DriverAvatar,
  Grabber,
  inputCls,
  labelCls,
  helpCls,
} from '../../money/moneyLook';

/** Money colours used across the desk (Stitch). */
export const moneyTone = {
  /** Driver owes the fleet: rose. */
  owes: 'text-[#be123c] dark:text-rose-300',
  /** Passenger cash still with the driver: sky. */
  held: 'text-[#0369a1] dark:text-sky-300',
  /** Fleet owes the driver: primary blue. */
  fleet: 'text-[#4338ca] dark:text-indigo-300',
  /** Money in that cleared: emerald. */
  good: 'text-[#047857] dark:text-emerald-300',
  ink: 'text-[#0b1026] dark:text-slate-50',
  quiet: 'text-[#64748b] dark:text-slate-400',
} as const;

/** "J$x.00" with a tone, or a quiet J$0.00 when nothing is owed. */
export function Money({ n, tone, className }: { n: number | null | undefined; tone?: keyof typeof moneyTone; className?: string }) {
  const zero = n != null && Math.abs(Number(n)) < 0.005;
  return (
    <span className={cn('whitespace-nowrap tabular-nums', zero ? moneyTone.ink : tone ? moneyTone[tone] : moneyTone.ink, className)}>
      {jd(n)}
    </span>
  );
}

/** Pages in the phone Business Finance strip, in menu order. Courier Settlements is left out (delivery). */
export function BusinessFinanceStrip({ current, onNavigate }: { current: string; onNavigate?: (page: string) => void }) {
  const nav = useFleetNavModel();
  const rowRef = useRef<HTMLDivElement>(null);
  const pages = nav.businessFinance.items.filter((p) => p.id !== 'courier-settlements');

  useEffect(() => {
    const el = rowRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [current]);

  if (!onNavigate || pages.length < 2) return null;
  return (
    <nav aria-label="Business Finance pages" className="-mx-4 px-4 lg:hidden" data-testid="bf-page-strip">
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
  );
}

/** Small count pill used in tab labels. */
export function CountPill({ n, tone = 'indigo' }: { n: number; tone?: 'indigo' | 'rose' }) {
  if (!(n > 0)) return null;
  return (
    <span
      className={cn(
        'inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums leading-5',
        tone === 'rose' ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#e0e7ff] text-[#4338ca]',
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

export type HubTabItem<T extends string> = { id: T; label: string; count?: number; countTone?: 'indigo' | 'rose'; testId?: string };

/** Desktop hub tabs: separate pills, the open one is the gradient. */
export function HubTabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  items: HubTabItem<T>[];
  className?: string;
}) {
  return (
    <div role="tablist" aria-label="Driver Settlements" className={cn('inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border border-[#eef0f6] bg-white p-1.5 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900', className)}>
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={t.testId}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 text-[15px] font-semibold transition',
              on
                ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                : 'text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-100 dark:hover:bg-slate-800',
            )}
          >
            {t.label}
            {t.count ? (
              <span className={cn(on && 'rounded-full bg-white/90')}>
                <CountPill n={t.count} tone={t.countTone} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type DeskMode = 'collect' | 'pay' | 'reconciled';

/** Desktop: Collect / Pay / Reconciled in one rounded switch with icons. */
export function DeskModeSwitch({ value, onChange }: { value: DeskMode; onChange: (m: DeskMode) => void }) {
  const items: { id: DeskMode; label: string; icon: React.ReactNode }[] = [
    { id: 'collect', label: 'Collect', icon: <ArrowDownLeft className="h-4 w-4" aria-hidden /> },
    { id: 'pay', label: 'Pay', icon: <ArrowUpRight className="h-4 w-4" aria-hidden /> },
    { id: 'reconciled', label: 'Reconciled', icon: <CheckCircle2 className="h-4 w-4" aria-hidden /> },
  ];
  return (
    <div
      role="tablist"
      aria-label="Cash desk"
      className="inline-flex gap-1 rounded-full border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900"
    >
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={`desk-mode-${t.id}`}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[15px] font-semibold transition',
              on
                ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                : 'text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** Phone: the big Collect · Money in / Pay · Money out switch. Collect is soft rose, Pay soft indigo. */
export function DirectionSwitch({
  value,
  onChange,
  className,
}: {
  value: 'collect' | 'pay';
  onChange: (d: 'collect' | 'pay') => void;
  className?: string;
}) {
  const item = (id: 'collect' | 'pay') => {
    const on = value === id;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={on}
        data-testid={`direction-${id}`}
        onClick={() => onChange(id)}
        className={cn(
          'flex min-h-[48px] min-w-0 items-center justify-center gap-1.5 rounded-[14px] px-2 text-[15px] font-semibold tracking-[-0.01em] transition',
          on
            ? id === 'collect'
              ? 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/50 dark:text-rose-300'
              : 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/50 dark:text-indigo-300'
            : 'text-[#475569] dark:text-slate-300',
        )}
      >
        {id === 'collect' ? <ArrowDownLeft className="h-4 w-4 shrink-0" aria-hidden /> : <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />}
        <span className="truncate">
          {id === 'collect' ? 'Collect' : 'Pay'}
          {on ? <span className="font-medium max-[429px]:sr-only"> · {id === 'collect' ? 'Money in' : 'Money out'}</span> : null}
        </span>
      </button>
    );
  };
  return (
    <div
      role="tablist"
      aria-label="Collect or pay"
      className={cn(
        cn('grid gap-1 rounded-[18px] border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900', value === 'collect' ? 'grid-cols-[1.75fr_1fr]' : 'grid-cols-[1fr_1.75fr]'),
        className,
      )}
    >
      {item('collect')}
      {item('pay')}
    </div>
  );
}

export type StatusTab = 'outstanding' | 'awaiting' | 'done';

/** Outstanding / Awaiting clear / Cash logged (or Paid out): gradient pill for the open one. */
export function StatusPills({
  value,
  onChange,
  direction,
  className,
}: {
  value: StatusTab;
  onChange: (t: StatusTab) => void;
  direction: 'collect' | 'pay';
  className?: string;
}) {
  const items: { id: StatusTab; label: string }[] = [
    { id: 'outstanding', label: 'Outstanding' },
    { id: 'awaiting', label: 'Awaiting clear' },
    { id: 'done', label: direction === 'pay' ? 'Paid out' : 'Cash logged' },
  ];
  return (
    <div role="tablist" aria-label="Status" className={cn('flex gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}>
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={`status-${t.id}`}
            onClick={() => onChange(t.id)}
            className={cn(
              'min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-5 text-[15px] font-semibold transition',
              on
                ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** One money number card: label + info, big coloured number, quiet line. */
export function MoneyTile({
  label,
  help,
  onHelp,
  value,
  tone,
  sub,
  loading,
  failed,
  compact,
  testId,
}: {
  label: string;
  help: string;
  /** Phone: opens the help sheet instead of a hover tip. */
  onHelp?: () => void;
  value: number | null | undefined;
  tone: keyof typeof moneyTone;
  sub?: string;
  loading?: boolean;
  failed?: boolean;
  compact?: boolean;
  testId?: string;
}) {
  const infoBtn = (
    <button
      type="button"
      aria-label={`About ${label}`}
      onClick={onHelp}
      className="-m-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f5f6fe] dark:text-slate-400 dark:hover:bg-slate-800"
    >
      <Info className="h-4 w-4" aria-hidden />
    </button>
  );
  return (
    <div
      data-testid={testId}
      className={cn(
        'min-w-0 rounded-[20px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900 md:rounded-[24px]',
        compact ? 'p-4' : 'p-5 xl:p-6',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[14px] font-semibold leading-5 text-[#475569] dark:text-slate-300">{label}</p>
        {onHelp ? (
          infoBtn
        ) : (
          <Tooltip delayDuration={200}>
            <TooltipTrigger asChild>{infoBtn}</TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-xs text-left leading-relaxed">
              <p>{help}</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <div
        className={cn(
          'mt-2 font-extrabold leading-tight tabular-nums',
          compact ? 'text-[22px]' : 'text-[24px] xl:text-[28px]',
          failed ? moneyTone.quiet : value != null && Math.abs(Number(value)) < 0.005 ? moneyTone.ink : moneyTone[tone],
        )}
        style={headingFont}
      >
        {failed ? '—' : loading ? <ValueSkeleton className="h-7 w-32" /> : jd(value)}
      </div>
      {failed ? (
        <p className="mt-1 text-[13px] leading-[18px] text-[#be123c]">Couldn't load</p>
      ) : sub && !loading ? (
        <p className="mt-1 text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">{sub}</p>
      ) : null}
    </div>
  );
}

/** Phone sticky bar above the bottom bar for Select mode: Select all + the main action. */
export function SelectBar({
  label,
  onAction,
  onSelectAll,
  allSelected,
  disabled,
}: {
  label: string;
  onAction: () => void;
  onSelectAll?: () => void;
  allSelected?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className="fixed inset-x-3 z-40 flex items-center gap-2 rounded-[20px] border border-[#eef0f6] bg-white/95 p-2 shadow-[0_20px_40px_-12px_rgba(15,23,42,0.3)] backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-900/95"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)' }}
      data-testid="select-bar"
    >
      {onSelectAll ? (
        <button type="button" onClick={onSelectAll} className={cn(btn.secondary, '!h-12 shrink-0 !px-4 !text-[14px]')}>
          {allSelected ? 'Clear all' : 'Select all'}
        </button>
      ) : null}
      <button type="button" onClick={onAction} disabled={disabled} className={cn(btn.primary, '!h-12 min-w-0 flex-1 !px-3 !text-[14px]')}>
        <span className="truncate">{label}</span>
      </button>
    </div>
  );
}

/** Quiet hint line under a switch ("Collect = money drivers owe you."). */
export function Hint({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('text-[14px] leading-5 text-[#475569] dark:text-slate-400', className)}>{children}</p>;
}

/** Soft amber / rose / indigo notice strip. */
export function Notice({
  tone = 'amber',
  children,
  action,
  role = 'status',
}: {
  tone?: 'amber' | 'rose' | 'indigo';
  children: React.ReactNode;
  action?: React.ReactNode;
  role?: 'status' | 'alert';
}) {
  return (
    <div
      role={role}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-[14px] leading-5',
        tone === 'amber' && 'bg-[#fef3c7] text-[#78350f] dark:bg-amber-950/40 dark:text-amber-200',
        tone === 'rose' && 'bg-[#fff1f2] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300',
        tone === 'indigo' && 'bg-[#eef2ff] text-[#3730a3] dark:bg-indigo-950/40 dark:text-indigo-200',
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

/** Aging chip (0-30 / 31-60 / 61+ days) from the week's end date. */
export function AgingChip({ periodEnd, className }: { periodEnd?: string | null; className?: string }) {
  if (!periodEnd) return null;
  const [y, m, d] = String(periodEnd).slice(0, 10).split('-').map(Number);
  const end = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const days = Math.max(0, Math.floor((Date.now() - end.getTime()) / 86_400_000));
  const label = days <= 30 ? '0-30' : days <= 60 ? '31-60' : '61+';
  const tone = days <= 30 ? 'bg-[#d1fae5] text-[#047857]' : days <= 60 ? 'bg-[#fef3c7] text-[#b45309]' : 'bg-[#ffe4e6] text-[#be123c]';
  return (
    <span
      title={`${days} day${days === 1 ? '' : 's'} since the week ended`}
      className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5', tone, className)}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/** Table shell for desktop lists: white card, light head row. */
export const tableCls = {
  wrap: 'overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900',
  scroll: 'overflow-x-auto',
  table: 'w-full min-w-[880px] border-collapse text-[15px]',
  head: 'bg-[#f8f9fe] text-left text-[14px] font-semibold text-[#475569] dark:bg-slate-800/60 dark:text-slate-300',
  th: 'h-14 px-5 font-semibold whitespace-nowrap',
  row: 'border-t border-[#eef0f6] text-[#0b1026] dark:border-slate-800 dark:text-slate-100',
  td: 'px-5 py-4 align-middle',
  foot: 'border-t border-[#eef0f6] bg-[#f8f9fe] font-bold text-[#0b1026] dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-50',
};

/** Small 44px-tall row button (Collect, Pay, Write off, Undo, Approve…). */
export const rowBtn = {
  secondary: cn(btn.secondary, '!h-11 !px-4 !text-[14px]'),
  danger: cn(btn.danger, '!h-11 !px-4 !text-[14px]'),
  soft: cn(
    'inline-flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-[14px] bg-[#eef0fb] px-4 text-[14px] font-semibold text-[#0b1026] transition hover:bg-[#e0e7ff] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-800 dark:text-slate-100',
  ),
};

/** Tick box with a 44px tap area; the drawn box stays 20px. */
export function TapCheckbox({
  checked,
  disabled,
  onCheckedChange,
  className,
  ...aria
}: {
  checked: boolean | 'indeterminate';
  disabled?: boolean;
  onCheckedChange: () => void;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'group inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl outline-none hover:bg-[#f5f6fe] focus-visible:ring-2 focus-visible:ring-[#4f46e5]/40 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-800',
        className,
      )}
      {...aria}
    >
      <span className="flex h-5 w-5 items-center justify-center rounded-md border-[1.5px] border-[#c7cde0] bg-white text-white group-data-[state=checked]:border-[#4f46e5] group-data-[state=checked]:bg-[#4f46e5] group-data-[state=indeterminate]:border-[#4f46e5] group-data-[state=indeterminate]:bg-[#4f46e5] dark:border-slate-600 dark:bg-slate-900">
        <CheckboxPrimitive.Indicator>
          {checked === 'indeterminate' ? <span className="block h-0.5 w-2.5 rounded bg-white" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  );
}
