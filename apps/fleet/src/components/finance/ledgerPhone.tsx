/**
 * Ledgers phone parts (Stitch file 13, Business Finance phone, screens 72–91).
 * Phone = below lg (1024px): bottom sheets, full-screen steps, cards, search + filter sheet, ⋯ sheet.
 * Desktop (lg and up) keeps the side panel / centred dialog it had.
 * Light on purpose: no permissions, no map library (unit tests import the ledger files).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { Check, ChevronLeft, Search, SlidersHorizontal, X } from 'lucide-react';
import { cx } from '../reports/reportsUi';
import { btn, headingFont } from '../settings/settingsLook';
import { BarIcon, PhoneActions, PhoneSearch, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats as SlimStats } from '../phone/PhoneStats';
import { PhoneRow } from '../business-finance/PhoneRow';

export { btn, headingFont };

/* ───────────────────────── look tokens ───────────────────────── */

/** The desktop card frame, only from lg up (phones show cards straight on the page). */
export const deskCard =
  'lg:rounded-[20px] lg:bg-[#ffffff] lg:border lg:border-[#c7c4d8] lg:shadow-[0_1px_2px_rgba(19,27,46,0.04),0_8px_24px_rgba(19,27,46,0.05)] dark:lg:bg-[#16161f] dark:lg:border-[#2a2a35]';

/** Phone card (Stitch: white, 24px corners, soft indigo shadow). */
export const phoneCard =
  'rounded-[24px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900';

/** Soft lavender inner panel. */
export const softPanel = 'rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60';

const ink = 'text-[#0b1026] dark:text-slate-50';
const slate = 'text-[#64748b] dark:text-slate-400';

/** 52px phone buttons, full width. */
export const phoneBtn = {
  primary: cx(btn.primary, 'w-full'),
  secondary: cx(btn.secondary, 'w-full'),
  danger: cx(btn.danger, 'w-full'),
};

/** Round 44px button (period arrows, close). */
export const roundBtn =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] transition hover:bg-[#f8f9fe] disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

/* ───────────────────────── dates ───────────────────────── */

function utcDate(ymd: string): Date {
  return new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`);
}

export function shiftYmd(ymd: string, days: number): string {
  const d = utcDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(d);

/** "Mon 2 – Sun 8 Nov 2026" or "Mon 26 Oct – Sun 1 Nov 2026" (pay weeks run Monday to Sunday). */
export function weekRangeLabel(start?: string | null, end?: string | null): string {
  if (!start || !end) return 'Pick a week';
  const a = utcDate(start);
  const b = utcDate(end);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const left = sameMonth
    ? `${fmt(a, { weekday: 'short' })} ${a.getUTCDate()}`
    : `${fmt(a, { weekday: 'short' })} ${a.getUTCDate()} ${fmt(a, { month: 'short' })}${a.getUTCFullYear() !== b.getUTCFullYear() ? ` ${a.getUTCFullYear()}` : ''}`;
  return `${left} – ${fmt(b, { weekday: 'short' })} ${b.getUTCDate()} ${fmt(b, { month: 'short' })} ${b.getUTCFullYear()}`;
}

/** This Monday–Sunday week and the 11 before it. */
export function recentPayWeeks(count = 12, now = new Date()): Array<{ start: string; end: string }> {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const d = utcDate(today);
  const monday = shiftYmd(today, -((d.getUTCDay() + 6) % 7));
  return Array.from({ length: count }, (_, i) => {
    const start = shiftYmd(monday, -7 * i);
    return { start, end: shiftYmd(start, 6) };
  });
}

/* ───────────────────────── overlays ───────────────────────── */

/** Open overlays, newest last: Escape closes only the top one (a photo sheet over a detail panel). */
const escapeStack: Array<{ current: () => void }> = [];
function useEscape(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const me = ref;
    escapeStack.push(me);
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escapeStack[escapeStack.length - 1] === me) me.current();
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
      const i = escapeStack.lastIndexOf(me);
      if (i >= 0) escapeStack.splice(i, 1);
    };
  }, []);
}

/** Return focus to whatever opened the overlay. */
function useReturnFocus(boxRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    boxRef.current?.focus();
    return () => {
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, [boxRef]);
}

function Grabber({ className }: { className?: string }) {
  return <span aria-hidden className={cx('mx-auto mt-3 mb-1 block h-1.5 w-10 shrink-0 rounded-full bg-[#d7dbe8] dark:bg-slate-700', className)} />;
}

function CloseX({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label="Close"
      onClick={onClick}
      disabled={disabled}
      className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      <X className="h-5 w-5" aria-hidden />
    </button>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return (
    <h2 className={cx('text-[20px] font-bold leading-7', ink)} style={headingFont}>
      {children}
    </h2>
  );
}

/** Footer buttons: full width 52px on phones, a row on desktop. */
const footerCls =
  'shrink-0 border-t border-[#eef0f6] bg-white px-5 pt-4 pb-[max(16px,var(--safe-b))] dark:border-slate-800 dark:bg-slate-900 lg:pb-4 max-lg:[&_button]:min-h-[52px]';

/**
 * Phone-only bottom sheet (week picker, ⋯ actions, filters, columns). Drag handle, 44px close,
 * scroll inside, sticky footer above the safe area. Tapping outside closes unless `keepOpen`.
 */
export function LedgerSheet({
  title,
  titleExtra,
  subtitle,
  onClose,
  children,
  footer,
  full = false,
  keepOpen = false,
  testId,
}: {
  title: React.ReactNode;
  titleExtra?: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  full?: boolean;
  keepOpen?: boolean;
  testId?: string;
}) {
  useEscape(onClose);
  const boxRef = useRef<HTMLDivElement>(null);
  useReturnFocus(boxRef);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center lg:items-center lg:p-6">
      <div className="absolute inset-0 bg-[#0b1026]/40 backdrop-blur-[2px]" onClick={keepOpen ? undefined : onClose} aria-hidden="true" />
      <div
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        data-testid={testId}
        className={cx(
          'relative flex w-full max-w-[640px] flex-col rounded-t-[28px] bg-white shadow-[0_-20px_48px_-20px_rgba(15,23,42,0.35)] outline-none dark:bg-slate-900 lg:max-w-[760px] lg:rounded-[28px]',
          full ? 'h-[94dvh] lg:h-auto lg:max-h-[90vh]' : 'max-h-[90dvh]',
        )}
      >
        <Grabber className="lg:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-2 pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Title>{title}</Title>
              {titleExtra}
            </div>
            {subtitle ? <p className={cx('mt-1 text-[14px] leading-5', slate)}>{subtitle}</p> : null}
          </div>
          <CloseX onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        {footer ? <div className={footerCls}>{footer}</div> : <div aria-hidden className="h-[var(--phone-b)] shrink-0" />}
      </div>
    </div>
  );
}

/**
 * Detail panel: a full-height bottom sheet on phones, the right-hand side panel on desktop.
 * Same content both ways; only the frame changes.
 */
export function LedgerPanel({
  title,
  subtitle,
  onClose,
  children,
  footer,
  testId,
  short = false,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
  /** Phone: a normal-height sheet instead of a full-height one (columns pickers). */
  short?: boolean;
}) {
  useEscape(onClose);
  const boxRef = useRef<HTMLElement>(null);
  useReturnFocus(boxRef);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center lg:items-stretch lg:justify-end">
      <div className="absolute inset-0 bg-[#0b1026]/40 backdrop-blur-[2px] lg:bg-[#131b2e]/40 lg:backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <aside
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        data-testid={testId}
        className={cx(
          'relative flex w-full flex-col bg-white text-[#131b2e] outline-none dark:bg-slate-900 dark:text-[#f8fafc]',
          'rounded-t-[28px] shadow-[0_-20px_48px_-20px_rgba(15,23,42,0.35)]',
          short ? 'max-h-[90dvh]' : 'h-[94dvh]',
          'lg:h-full lg:max-h-none lg:max-w-[560px] lg:rounded-none lg:bg-[#faf8ff] lg:shadow-[-16px_0_48px_rgba(19,27,46,0.18)] dark:lg:bg-[#0b0b14]',
        )}
      >
        <Grabber className="lg:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#eef0f6] px-5 pt-2 pb-4 dark:border-slate-800 lg:border-[#c7c4d8]/60 lg:px-6 lg:pt-6 dark:lg:border-[#2a2a35]">
          <div className="min-w-0">
            <Title>{title}</Title>
            {subtitle ? <p className={cx('mt-1 text-[14px] leading-5', slate)}>{subtitle}</p> : null}
          </div>
          <CloseX onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 lg:px-6">{children}</div>
        {footer ? <div className={cx(footerCls, 'lg:bg-transparent lg:border-[#c7c4d8]/60 lg:px-6 dark:lg:border-[#2a2a35]')}>{footer}</div> : null}
      </aside>
    </div>
  );
}

/**
 * Long form: a full-screen white step on phones ("‹ Back" at the top left, sticky bottom bar),
 * a centred dialog on desktop. While `locked` (saving) it can't be closed.
 */
export function LedgerStep({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 640,
  locked = false,
  testId,
  headerRight,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  locked?: boolean;
  testId?: string;
  headerRight?: React.ReactNode;
}) {
  const close = useCallback(() => {
    if (!locked) onClose();
  }, [locked, onClose]);
  useEscape(close);
  const boxRef = useRef<HTMLDivElement>(null);
  useReturnFocus(boxRef);
  return (
    <div className="fixed inset-0 z-[80] flex items-stretch justify-center lg:items-center lg:p-6">
      <div className="absolute inset-0 hidden bg-[#131b2e]/40 backdrop-blur-[1px] lg:block" onClick={close} aria-hidden="true" />
      <div
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        data-testid={testId}
        className={cx(
          'relative flex h-[100dvh] w-full flex-col bg-white text-[#131b2e] outline-none dark:bg-slate-900 dark:text-[#f8fafc]',
          'lg:h-auto lg:max-h-[92vh] lg:rounded-[24px] lg:shadow-[0_24px_64px_rgba(19,27,46,0.24)]',
        )}
        style={{ maxWidth: `min(100%, ${width}px)` }}
      >
        <div className="flex shrink-0 items-start gap-3 px-5 pt-[max(16px,var(--safe-t))] pb-4 lg:px-7 lg:pt-7">
          <button type="button" onClick={close} disabled={locked} className={cx(btn.secondary, '!h-11 !px-3 shrink-0 lg:hidden')}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Back
          </button>
          <div className="min-w-0 flex-1 pt-1">
            <Title>{title}</Title>
            {subtitle ? <p className={cx('mt-1 text-[14px] leading-5', slate)}>{subtitle}</p> : null}
          </div>
          {headerRight}
          <span className="hidden lg:inline-flex">
            <CloseX onClick={close} disabled={locked} />
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 lg:px-7">{children}</div>
        {footer ? <div className={cx(footerCls, 'lg:px-7 lg:rounded-b-[24px]')}>{footer}</div> : null}
      </div>
    </div>
  );
}

/* ───────────────────────── ⋯ More actions registry ───────────────────────── */

export interface MoreAction {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  hint?: string;
  testId?: string;
}
export interface MoreContent {
  actions: MoreAction[];
  /** "All numbers": the totals that don't fit in the three phone number cards. */
  numbers?: Array<{ label: string; value: React.ReactNode; sub?: React.ReactNode }>;
}

type Registry = { current: Record<string, MoreContent | undefined> };
const MoreContext = createContext<Registry | null>(null);

export function LedgerMoreProvider({ registry, children }: { registry: Registry; children: React.ReactNode }) {
  return <MoreContext.Provider value={registry}>{children}</MoreContext.Provider>;
}

/** A tab puts its Refresh / Columns / Export (and extra numbers) in the page's ⋯ sheet. */
export function useLedgerMore(key: string, content: MoreContent) {
  const reg = useContext(MoreContext);
  if (reg) reg.current[key] = content;
  useEffect(
    () => () => {
      if (reg) reg.current[key] = undefined;
    },
    [reg, key],
  );
}

export function useMoreRegistry(): Registry {
  return useMemo(() => ({ current: {} as Record<string, MoreContent | undefined> }), []);
}

export function MoreSheet({ content, onClose, extra }: { content?: MoreContent; onClose: () => void; extra?: React.ReactNode }) {
  const actions = content?.actions ?? [];
  return (
    <LedgerSheet title="More actions" onClose={onClose} testId="ledger-more-sheet">
      <div className="space-y-2">
        {actions.map((a) => (
          <button
            key={a.id}
            type="button"
            disabled={a.disabled}
            data-testid={a.testId}
            onClick={() => {
              onClose();
              a.onClick();
            }}
            className={cx(
              'flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-[#eef0f6] bg-white px-4 text-left text-[15px] font-semibold transition hover:bg-[#f8f9fe] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900',
              ink,
            )}
          >
            {a.icon ? <span className="text-[#4f46e5] dark:text-indigo-300 [&_svg]:h-5 [&_svg]:w-5">{a.icon}</span> : null}
            <span className="min-w-0 flex-1">
              {a.label}
              {a.hint ? <span className={cx('block text-[13px] font-normal', slate)}>{a.hint}</span> : null}
            </span>
          </button>
        ))}
        {actions.length === 0 && !extra ? <p className={cx('text-[15px]', slate)}>Nothing else to do here.</p> : null}
        {extra}
      </div>
      {content?.numbers?.length ? (
        <div className="mt-5">
          <h3 className={cx('mb-2 text-[13px] font-semibold', slate)}>All numbers</h3>
          <dl className={cx(softPanel, 'divide-y divide-[#e5e7f2] px-4 dark:divide-slate-700')}>
            {content.numbers.map((n) => (
              <div key={n.label} className="flex items-start justify-between gap-3 py-3">
                <dt className={cx('text-[14px]', slate)}>{n.label}</dt>
                <dd className={cx('text-right text-[15px] font-semibold tabular-nums', ink)}>
                  {n.value}
                  {n.sub ? <span className={cx('block text-[12px] font-normal', slate)}>{n.sub}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </LedgerSheet>
  );
}

/* ───────────────────────── week picker ───────────────────────── */

export function WeekPickerSheet({
  start,
  end,
  onPick,
  onClose,
}: {
  start?: string;
  end?: string;
  onPick: (week: { start: string; end: string }) => void;
  onClose: () => void;
}) {
  const weeks = useMemo(() => {
    const list = recentPayWeeks(12);
    if (start && end && !list.some((w) => w.start === start)) list.push({ start, end });
    return list;
  }, [start, end]);
  return (
    <LedgerSheet title="Settlement week" onClose={onClose} testId="ledger-week-sheet">
      <ul className="space-y-1" role="listbox" aria-label="Settlement week">
        {weeks.map((w, i) => {
          const on = w.start === start && w.end === end;
          return (
            <li key={w.start}>
              <button
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => {
                  onPick(w);
                  onClose();
                }}
                className={cx(
                  'flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-4 text-left text-[15px] transition',
                  on ? 'bg-[#eef0ff] font-semibold text-[#3525cd] dark:bg-indigo-950/50 dark:text-indigo-200' : cx('hover:bg-[#f5f6fe] dark:hover:bg-slate-800', ink),
                )}
              >
                <span className="min-w-0 flex-1">{weekRangeLabel(w.start, w.end)}</span>
                {i === 0 ? (
                  <span className="rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">This week</span>
                ) : null}
                {on ? <Check className="h-5 w-5 shrink-0" aria-hidden /> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </LedgerSheet>
  );
}

/* ───────────────────────── list pieces ───────────────────────── */

/** 52px search box + 52px filter button (shows how many filters are on). */
export function PhoneSearchRow({
  value,
  onChange,
  placeholder,
  filterCount = 0,
  onFilter,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  filterCount?: number;
  onFilter?: () => void;
}) {
  // Phone: two icons in the top bar. Tablet: the box and the button, as before.
  if (usePhoneFrame()) {
    return (
      <>
        <PhoneSearch value={value} onChange={onChange} label={placeholder} />
        {onFilter ? (
          <PhoneActions>
            <BarIcon
              label={filterCount ? `Filters (${filterCount} on)` : 'Filters'}
              icon={SlidersHorizontal}
              dot={filterCount > 0}
              aria-haspopup="dialog"
              onClick={onFilter}
            />
          </PhoneActions>
        ) : null}
      </>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">{placeholder}</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" aria-hidden />
        <input
          type="search"
          className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-4 text-[16px] text-[#0b1026] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {onFilter ? (
        <button
          type="button"
          onClick={onFilter}
          aria-label={filterCount ? `Filters (${filterCount} on)` : 'Filters'}
          className="relative inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          <SlidersHorizontal className="h-5 w-5" aria-hidden />
          {filterCount ? (
            <span className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#4f46e5] px-1 text-[12px] font-bold text-white">
              {filterCount}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}

/** The numbers above a ledger list: one slim card on a phone, three cards on a tablet (the rest live in the ⋯ sheet). */
export function PhoneStats({
  items,
}: {
  items: Array<{
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
    valueClass?: string;
    testId?: string;
    /** The slim card's name for it, when shorter. */
    short?: string;
    tone?: 'good' | 'bad' | 'warn' | 'brand';
    /** In the slim card only. */
    slimOnly?: boolean;
  }>;
}) {
  return (
    <SlimStats items={items.map((s) => ({ label: s.short ?? s.label, value: s.value, tone: s.tone, testId: s.testId }))}>
    <div className="fit-3 grid grid-cols-3 gap-2">
      {items.filter((s) => !s.slimOnly).map((s) => (
        <div key={s.label} className="min-w-0 rounded-[18px] border border-[#eef0f6] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.35)] dark:border-slate-800 dark:bg-slate-900" data-testid={s.testId}>
          <p className={cx('text-[13px] font-medium leading-4', slate)}>{s.label}</p>
          <p className={cx('mt-2 break-words text-[17px] font-bold leading-6 tabular-nums', s.valueClass || ink)}>{s.value}</p>
          {s.sub ? <p className={cx('mt-1 text-[12px] leading-4', slate)}>{s.sub}</p> : null}
        </div>
      ))}
    </div>
    </SlimStats>
  );
}

/** On a phone the pager under the list already says this. */
export function QuietLine({ children }: { children: React.ReactNode }) {
  if (usePhoneFrame()) return null;
  return <p className={cx('text-[13px] leading-5', slate)}>{children}</p>;
}

/** "Showing 1–6 of 6 trips" with First / Previous / Next. */
export function PhonePager({
  page,
  pageSize,
  total,
  noun,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  noun: string;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const pagerBtn = cx(btn.secondary, '!h-11 flex-1 !px-3 text-[14px]');
  return (
    <div className="space-y-3 pt-2">
      <p className={cx('text-center text-[13px]', slate)}>
        Showing {from.toLocaleString('en-US')}–{to.toLocaleString('en-US')} of {total.toLocaleString('en-US')} {noun} · Page {page + 1} of {pages}
      </p>
      {pages > 1 ? (
        <div className="flex gap-2">
          <button type="button" className={pagerBtn} disabled={page === 0} onClick={() => onPage(0)}>
            First
          </button>
          <button type="button" className={pagerBtn} disabled={page === 0} onClick={() => onPage(page - 1)}>
            Previous
          </button>
          <button type="button" className={pagerBtn} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Small round initials avatar (soft lavender). */
export function Initials({ name, size = 36 }: { name: string; size?: number }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const text = parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() : '?';
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[13px] font-semibold text-[#4338ca] dark:bg-indigo-950 dark:text-indigo-200"
      style={{ width: size, height: size }}
    >
      {text}
    </span>
  );
}

/** Turns a list of cards into one white card with thin lines between compact rows on a phone. */
export const phoneListCls =
  'max-md:space-y-0 max-md:divide-y max-md:divide-[#f0f2f8] max-md:overflow-hidden max-md:rounded-[20px] max-md:border max-md:border-[#e9ecf5] max-md:bg-white max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

/** One row in a phone list. Phone: compact, tap to open. Tablet: when + money, who + car, lines, chips, one secondary button. */
export function PhoneRowCard({
  when,
  amount,
  name,
  plate,
  right,
  chips,
  lines,
  action,
  onOpen,
  highlight,
  testId,
  slimLine,
  slimChips,
}: {
  /** Phone: the second line under the name, and the chips under the money. */
  slimLine?: React.ReactNode;
  slimChips?: React.ReactNode;
  when: React.ReactNode;
  amount: React.ReactNode;
  name?: string;
  plate?: string | null;
  right?: React.ReactNode;
  chips?: React.ReactNode;
  lines?: React.ReactNode;
  action: string;
  onOpen: () => void;
  highlight?: boolean;
  testId?: string;
}) {
  if (usePhoneFrame()) {
    return (
      <li className={highlight ? 'bg-[#eef2ff]' : undefined} data-testid={testId}>
        <PhoneRow
          title={name || plate || when}
          sub={
            <>
              {name || plate ? when : null}
              {name && plate ? ` · ${plate}` : null}
              {slimLine ? <span className="block">{slimLine}</span> : null}
            </>
          }
          value={amount}
          under={slimChips ? <span className="flex flex-wrap justify-end gap-1">{slimChips}</span> : null}
          openLabel={action}
          onOpen={onOpen}
        />
      </li>
    );
  }
  return (
    <li className={cx(phoneCard, 'space-y-3', highlight && 'ring-2 ring-[#c3c0ff]')} data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <span className={cx('text-[13px] leading-5', slate)}>{when}</span>
        <span className={cx('whitespace-nowrap text-[17px] font-bold tabular-nums', ink)}>{amount}</span>
      </div>
      {name || plate || right ? (
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-3">
            {name ? <Initials name={name} /> : null}
            <span className="min-w-0">
              {name ? <span className={cx('block truncate text-[15px] font-semibold', ink)}>{name}</span> : null}
              {plate && right ? <span className={cx('block text-[13px]', slate)}>{plate}</span> : null}
            </span>
          </span>
          {right ? (
            <span className="flex shrink-0 flex-wrap justify-end gap-1.5">{right}</span>
          ) : plate ? (
            <span className="shrink-0 rounded-lg bg-[#f1f5f9] px-2.5 py-1 text-[13px] font-semibold tracking-wide text-[#0b1026] dark:bg-slate-800 dark:text-slate-100">
              {plate}
            </span>
          ) : null}
        </div>
      ) : null}
      {lines}
      {chips ? <div className="flex flex-wrap gap-1.5">{chips}</div> : null}
      <button type="button" className={phoneBtn.secondary} onClick={onOpen}>
        {action}
      </button>
    </li>
  );
}

/** A soft chip used on phone cards. */
export function SoftChip({ tone = 'grey', children }: { tone?: 'grey' | 'green' | 'amber' | 'red' | 'indigo' | 'teal' | 'ink' | 'sky'; children: React.ReactNode }) {
  const tones: Record<string, string> = {
    grey: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-200',
    green: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950 dark:text-emerald-300',
    amber: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950 dark:text-amber-300',
    red: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950 dark:text-rose-300',
    indigo: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950 dark:text-indigo-300',
    teal: 'bg-[#ccfbf1] text-[#0f766e] dark:bg-teal-950 dark:text-teal-300',
    ink: 'bg-[#1e293b] text-white dark:bg-slate-200 dark:text-slate-900',
    sky: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-950 dark:text-sky-300',
  };
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5', tones[tone])}>
      {children}
    </span>
  );
}

/** Filter sheet: the desktop filters, stacked, with Reset and Done. */
export function FilterSheet({
  title = 'Filters',
  onClose,
  onReset,
  children,
}: {
  title?: string;
  onClose: () => void;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <LedgerSheet
      title={title}
      onClose={onClose}
      testId="ledger-filter-sheet"
      footer={
        <div className="flex gap-3">
          <button type="button" className={cx(btn.secondary, 'flex-1')} onClick={onReset}>
            Reset
          </button>
          <button type="button" className={cx(btn.primary, 'flex-1')} onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-4">{children}</div>
    </LedgerSheet>
  );
}

export const phoneField =
  'h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[16px] text-[#0b1026] focus:border-[#4f46e5] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

export function PhoneSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className={cx('mb-2 block text-[14px] font-semibold', ink)}>{label}</span>
      <select className={phoneField} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  );
}

/** 48px switch row (columns pickers). */
export function SwitchRow({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={onChange}
      className={cx('flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-1 text-left text-[15px] disabled:opacity-50', ink)}
    >
      <span>{label}</span>
      <span
        aria-hidden
        className={cx(
          'relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors',
          on ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]' : 'bg-[#d7dbe8] dark:bg-slate-700',
        )}
      >
        <span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  );
}

/** Desktop chip tone → the phone's soft chip tone. */
export function softTone(t?: string): 'grey' | 'green' | 'amber' | 'red' | 'indigo' | 'teal' | 'ink' | 'sky' {
  switch (t) {
    case 'green':
    case 'amber':
    case 'red':
    case 'indigo':
      return t;
    case 'blue':
      return 'sky';
    default:
      return 'grey';
  }
}
