/**
 * InDrive Wallet — shared look (Stitch file 13 "Roam Fleet Business Finance", phone screens 64–71;
 * desktop keeps its layout with the same colours). Buttons, inputs and money come from the
 * Business Finance kit (bfLook); teal is for everything about the bonus balance.
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { format, parseISO } from 'date-fns';
import { Check, X } from 'lucide-react';
import { cx, r } from '../../reports/reportsUi';
import { btn, headingFont, helpCls, inputCls, jd, labelCls } from '../../business-finance/bfLook';

export { cx, r, headingFont };

/** Same base as the kit buttons: 52px on a phone, 48px from md up, 14px corners. */
const base =
  'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 md:h-12';

export const w = {
  teal: 'text-[#0f766e] dark:text-[#2dd4bf]',
  tealTile: 'bg-[#ccfbf1] text-[#0f766e] dark:bg-[#042f2e] dark:text-[#2dd4bf]',
  indigoTile: 'bg-[#e0e7ff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
  /** Main action (gradient). One per view. */
  btnPrimary: btn.primary,
  /** Repeated main action on cards (solid indigo, so a view never has more than one gradient). */
  btnSolid: cx(base, 'bg-[#4f46e5] text-[#ffffff] hover:bg-[#4338ca] dark:bg-[#818cf8] dark:text-[#0b0b14]'),
  btn: btn.secondary,
  btnDanger: btn.danger,
  /** Bonus button: white, teal border, teal text. */
  btnTeal: cx(
    base,
    'border-[1.5px] border-[#0f766e]/70 bg-[#ffffff] text-[#0f766e] hover:bg-[#f0fdfa] dark:bg-slate-900 dark:border-[#2dd4bf]/60 dark:text-[#2dd4bf]',
  ),
  /** Solid teal (Save bonus). */
  btnTealSolid: cx(base, 'bg-[#0f766e] text-[#ffffff] hover:bg-[#115e59] dark:bg-[#2dd4bf] dark:text-[#0b0b14]'),
  /** Solid rose (final confirm in a danger pop-up). */
  btnRedSolid: cx(base, 'bg-[#e11d48] text-[#ffffff] hover:bg-[#be123c]'),
  /** 44px round arrow button. */
  round:
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-[#ffffff] text-[#0b1026] transition hover:bg-[#f8f9fe] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  /** 52px square icon button (⋯, filter). */
  square:
    'inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#ffffff] text-[#0b1026] transition hover:bg-[#f8f9fe] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12 md:w-12',
  input: cx(inputCls, 'tabular-nums'),
  label: labelCls,
  help: helpCls,
  /** White card on the colour-washed page. */
  card: 'rounded-[24px] border border-[#eef0f6] bg-[#ffffff] shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900',
  /** Soft lavender panel inside a card or sheet. */
  panel: 'rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60',
  ink: 'text-[#0b1026] dark:text-slate-50',
  slate: 'text-[#475569] dark:text-slate-300',
  quiet: 'text-[#64748b] dark:text-slate-400',
  rose: 'text-[#e11d48] dark:text-rose-300',
  emerald: 'text-[#047857] dark:text-emerald-300',
  indigo: 'text-[#4f46e5] dark:text-indigo-300',
} as const;

/** Jamaican dollars, two decimals, real minus: "−J$1,567.46", "J$3,420.00". `cents` is kept for old callers. */
export function wj(n: number | null | undefined, _cents = true): string {
  return jd(n);
}

/** "Tue 8 Dec" (short) or "Tue 8 Dec 2026" (long). */
export function wDay(ymd: string | null | undefined, long = false): string {
  if (!ymd) return '';
  try {
    return format(parseISO(`${String(ymd).slice(0, 10)}T12:00:00`), long ? 'EEE d MMM yyyy' : 'EEE d MMM');
  } catch {
    return String(ymd);
  }
}

export function firstName(name: string): string {
  return String(name || '').trim().split(/\s+/)[0] || name;
}

export function initials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const s = (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
  return (s || '?').toUpperCase();
}

export const isShort = (total: number | null | undefined) => (Number(total) || 0) < -0.005;

type ChipTone = 'red' | 'green' | 'amber' | 'indigo' | 'teal' | 'grey' | 'sky';
const CHIP: Record<ChipTone, string> = {
  red: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/50 dark:text-rose-300',
  green: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300',
  amber: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
  indigo: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
  teal: 'bg-[#ccfbf1] text-[#0f766e] dark:bg-[#042f2e] dark:text-[#2dd4bf]',
  grey: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300',
  sky: 'bg-[#e0f2fe] text-[#075985] dark:bg-sky-950/50 dark:text-sky-300',
};

export function WChip({
  tone,
  tick,
  children,
  testId,
}: {
  tone: ChipTone;
  tick?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      className={cx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-[20px]', CHIP[tone])}
    >
      {tick ? <Check className="h-3 w-3" aria-hidden="true" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** "Checked Tue 8 Dec" (tick) or "Never checked" (amber). */
export function CheckChip({ day }: { day?: string | null }) {
  return day ? (
    <WChip tone="sky" tick testId="indrive-wallet-checked">{`Checked ${wDay(day)}`}</WChip>
  ) : (
    <WChip tone="amber" testId="indrive-wallet-checked">Never checked</WChip>
  );
}

export function StatusChip({ total }: { total: number }) {
  return isShort(total) ? <WChip tone="red">Short</WChip> : <WChip tone="green">In credit</WChip>;
}

export function Avatar({ name, short, size = 44 }: { name: string; short?: boolean; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold',
        short ? 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/50 dark:text-rose-300' : 'bg-[#e2dfff] text-[#3323cc] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
      )}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {initials(name)}
    </span>
  );
}

/** Two pot tiles: lavender "InDrive balance", teal "Bonus balance". Below zero shows rose. */
export function PotTiles({ balance, bonus, big }: { balance: number; bonus: number; big?: boolean }) {
  const val = cx('font-bold tabular-nums mt-0.5', big ? 'text-[20px] leading-[28px]' : 'text-[17px] leading-[24px]');
  return (
    <div className="fit-2 grid grid-cols-2 gap-2.5">
      <div className={cx('rounded-2xl bg-[#f3f2ff] p-3 dark:bg-[#1e1b4b]/60', big && 'p-4')}>
        <p className={cx('text-[13px] leading-[18px]', w.slate)}>InDrive balance</p>
        <p className={cx(val, isShort(balance) ? w.rose : 'text-[#3525cd] dark:text-[#a5b4fc]')}>{wj(balance)}</p>
      </div>
      <div className={cx('rounded-2xl bg-[#ccfbf1]/60 p-3 dark:bg-[#042f2e]', big && 'p-4')}>
        <p className="text-[13px] leading-[18px] text-[#115e59] dark:text-[#5eead4]">Bonus balance</p>
        <p className={cx(val, isShort(bonus) ? w.rose : w.teal)}>{wj(bonus)}</p>
      </div>
    </div>
  );
}

/** Thin bar: how much of the money sits in each pot. Empty track when both are zero. */
export function PotBar({ balance, bonus }: { balance: number; bonus: number }) {
  const a = Math.abs(balance);
  const b = Math.abs(bonus);
  if (a + b < 0.005) return <div className="h-2 rounded-full bg-[#ececff] dark:bg-slate-800" aria-hidden="true" />;
  const pa = (a / (a + b)) * 100;
  return (
    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[#ececff] dark:bg-slate-800" aria-hidden="true">
      <span className={cx('h-full rounded-full', isShort(balance) ? 'bg-[#e11d48]' : 'bg-[#4f46e5] dark:bg-[#818cf8]')} style={{ width: `${pa}%` }} />
      <span className={cx('h-full rounded-full', isShort(bonus) ? 'bg-[#e11d48]/60' : 'bg-[#0ea5e9] dark:bg-[#38bdf8]')} style={{ width: `${100 - pa}%` }} />
    </div>
  );
}

/** Two-part Top-up / Bonus switch. Indigo when Top-up is on, teal when Bonus is on. */
export function KindToggle({
  value,
  onChange,
  disabled,
  wide,
}: {
  value: 'load' | 'bonus';
  onChange: (v: 'load' | 'bonus') => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  const opts = [
    { v: 'load' as const, label: 'Top-up', on: 'bg-[#4f46e5] text-[#ffffff] shadow-sm dark:bg-[#818cf8] dark:text-[#0b0b14]' },
    { v: 'bonus' as const, label: 'Bonus', on: 'bg-[#0f766e] text-[#ffffff] shadow-sm dark:bg-[#2dd4bf] dark:text-[#0b0b14]' },
  ];
  return (
    <div
      role="group"
      aria-label="Top-up or bonus"
      className={cx('gap-1 rounded-2xl bg-[#f3f2ff] p-1 dark:bg-slate-800', wide ? 'grid grid-cols-2' : 'grid grid-cols-2 lg:inline-grid')}
    >
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          disabled={disabled}
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cx(
            'min-h-[44px] rounded-xl px-5 text-[15px] font-semibold transition-colors',
            value === o.v ? o.on : 'text-[#475569] hover:text-[#0b1026] dark:text-slate-300',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Money field with "J$" inside on the left. */
export function MoneyInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative">
      <span className={cx('pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px]', w.quiet)}>J$</span>
      <input {...props} className={cx(w.input, 'pl-11', props.className)} />
    </div>
  );
}

/** Soft round tinted icon for a pop-up title. */
export function SheetIcon({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span aria-hidden="true" className={cx('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full', className)}>
      {children}
    </span>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open boxes, newest last: only the top one answers the keyboard. */
const openModals: object[] = [];

/** Escape closes; Tab stays inside the box; the page behind can't scroll; focus goes back on close. */
function useModal(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const me = {};
    openModals.push(me);
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus();
    const h = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box || openModals[openModals.length - 1] !== me) return;
      if (e.key === 'Escape') {
        // A drop-down open inside the window (driver list) closes first, not the whole window.
        if (e.defaultPrevented || document.querySelector('[role="listbox"][data-state="open"]')) return;
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        box.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === box || !box.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !box.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', h);
    return () => {
      document.removeEventListener('keydown', h);
      openModals.splice(openModals.indexOf(me), 1);
      document.body.style.overflow = overflow;
      if (before && document.contains(before)) before.focus();
    };
  }, [ref]);
}

/** 44px round × close button. */
function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Close"
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f5f6fe] text-[#0b1026] transition hover:bg-[#ececff] dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
      onClick={onClick}
    >
      <X className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

function Grab() {
  return <span aria-hidden="true" className="mx-auto mb-1 mt-3 block h-1.5 w-10 shrink-0 rounded-full bg-[#d7dbe8] lg:hidden dark:bg-slate-700" />;
}

const SCRIM = 'absolute inset-0 bg-[#0b1026]/40 backdrop-blur-[2px]';

/**
 * In-app pop-up: a bottom sheet on a phone (full height with `full`), a centred card on desktop.
 * Sticky footer at the bottom. Never a browser pop-up.
 */
export function WalletDialog({
  title,
  subtitle,
  icon,
  iconClass,
  onClose,
  children,
  footer,
  width = 560,
  full,
  testId,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  iconClass?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  /** Phone: full-height sheet (long content). */
  full?: boolean;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center lg:items-center lg:p-6">
      <div className={SCRIM} onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className={cx(
          'relative flex w-full flex-col rounded-t-[28px] bg-[#ffffff] shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] outline-none lg:rounded-[28px] dark:bg-slate-900',
          full ? 'h-[94dvh] lg:h-auto lg:max-h-[90vh]' : 'max-h-[92dvh] lg:max-h-[90vh]',
          w.ink,
        )}
        style={{ maxWidth: width }}
      >
        <Grab />
        <div className="flex items-start gap-3 px-5 pb-4 pt-3 lg:px-7 lg:pt-7">
          {icon ? <SheetIcon className={iconClass ?? w.indigoTile}>{icon}</SheetIcon> : null}
          <div className="min-w-0 flex-1 pt-1">
            <h2 className="text-[20px] font-bold leading-7 tracking-[-0.01em]" style={headingFont}>
              {title}
            </h2>
            {subtitle ? <p className={cx('mt-1 text-[15px] leading-[22px]', w.slate)}>{subtitle}</p> : null}
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 lg:px-7">{children}</div>
        {footer ? (
          <div className="flex gap-3 border-t border-[#eef0f6] px-5 pb-[max(16px,var(--safe-b))] max-md:pb-[calc(12px+var(--phone-b))] pt-4 *:flex-1 lg:justify-end lg:px-7 lg:pb-5 lg:*:flex-none dark:border-slate-800">
            {footer}
          </div>
        ) : (
          <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Driver panel: full-height bottom sheet on a phone, a 520px side panel from the right on desktop. */
export function WalletPanel({
  onClose,
  children,
  footer,
  label,
  testId,
}: {
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  label: string;
  testId?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useModal(ref, onClose);
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center lg:items-stretch lg:justify-end">
      <div className={SCRIM} onClick={onClose} aria-hidden="true" />
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        className={cx(
          'relative flex h-[94dvh] w-full flex-col rounded-t-[28px] bg-[#ffffff] shadow-[0_-16px_48px_rgba(15,23,42,0.18)] outline-none lg:h-full lg:max-w-[520px] lg:rounded-none lg:rounded-l-[28px] dark:bg-slate-900',
          w.ink,
        )}
      >
        <Grab />
        <div className="flex items-center gap-3 px-5 pb-2 pt-3 lg:justify-end lg:px-6 lg:pt-5">
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-bold leading-7 lg:hidden" style={headingFont}>
            {label}
          </h2>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-5 lg:px-6">{children}</div>
        {footer ? (
          <div className="border-t border-[#eef0f6] px-5 pb-[max(16px,var(--safe-b))] max-md:pb-[calc(12px+var(--phone-b))] pt-4 lg:px-6 lg:pb-5 dark:border-slate-800">{footer}</div>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}

/** One row in a ⋯ actions sheet: 52px, icon + label. */
export function SheetAction({
  icon,
  label,
  hint,
  onClick,
  disabled,
  tone = 'ink',
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'ink' | 'teal' | 'indigo';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'flex min-h-[52px] w-full items-center gap-3 rounded-2xl border-[1.5px] border-[#eef0f6] bg-[#ffffff] px-4 py-2 text-left text-[15px] font-semibold transition hover:bg-[#f8f9fe] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900',
        tone === 'teal' ? w.teal : tone === 'indigo' ? w.indigo : w.ink,
      )}
    >
      <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f5f6fe] dark:bg-slate-800">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint ? <span className={cx('block text-[13px] font-normal', w.quiet)}>{hint}</span> : null}
      </span>
    </button>
  );
}
