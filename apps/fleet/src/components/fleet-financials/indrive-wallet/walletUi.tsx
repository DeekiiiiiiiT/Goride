/**
 * InDrive Wallet — shared look (Stitch "Roam Fleet InDrive Wallet",
 * docs/stitch/indrive-wallet-fleet-prompt.txt). Same tokens as Reports / Statements (reportsUi),
 * plus teal for everything about the bonus balance.
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { format, parseISO } from 'date-fns';
import { Check, X } from 'lucide-react';
import { cx, r } from '../../reports/reportsUi';

export { cx, r };

export const w = {
  teal: 'text-[#0f766e] dark:text-[#2dd4bf]',
  tealTile: 'bg-[#ccfbf1]/70 text-[#0f766e] dark:bg-[#042f2e] dark:text-[#2dd4bf]',
  indigoTile: 'bg-[#eef2ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
  /** Bonus button: white, teal border, teal text. */
  btnTeal:
    'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#ffffff] border border-[#0f766e]/70 text-[#0f766e] text-[14px] font-medium hover:bg-[#f0fdfa] transition-colors disabled:opacity-50 disabled:cursor-not-allowed dark:bg-[#16161f] dark:border-[#2dd4bf]/60 dark:text-[#2dd4bf]',
  /** Solid teal (Save bonus). */
  btnTealSolid:
    'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0f766e] text-[#ffffff] text-[14px] font-semibold hover:bg-[#115e59] transition-colors disabled:bg-[#e2e8f0] disabled:text-[#94a3b8] disabled:cursor-not-allowed dark:bg-[#2dd4bf] dark:text-[#0b0b14]',
  /** Solid red (final confirm in a danger dialog). */
  btnRedSolid:
    'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#b91c1c] text-[#ffffff] text-[14px] font-semibold hover:bg-[#991b1b] transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
  input:
    'w-full min-h-[48px] px-3 rounded-xl bg-[#ffffff] border border-[#c7c4d8] text-[15px] text-[#131b2e] tabular-nums placeholder:text-[#94a3b8] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/40 dark:bg-[#0b0b14] dark:border-[#2a2a35] dark:text-[#f8fafc]',
  label: 'block text-[14px] leading-[20px] font-medium mb-1.5',
  /** Shared report buttons, but 44px tall at every screen size. */
  btn: r.btn.replace('sm:min-h-[40px]', 'sm:min-h-[44px]'),
  btnPrimary: r.btnPrimary.replace('sm:min-h-[40px]', 'sm:min-h-[44px]'),
  btnDanger: r.btnDanger.replace('sm:min-h-[40px]', 'sm:min-h-[44px]'),
} as const;

/** Whole Jamaican dollars with a real minus: "−J$1,567", "J$3,420". */
export function wj(n: number | null | undefined, cents = false): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  // Round half away from zero, so −1,250.50 and 1,250.50 both show 1,251.
  const sign = v < 0 ? -1 : 1;
  const rounded = sign * (cents ? Math.round(Math.abs(v) * 100) / 100 : Math.round(Math.abs(v)));
  const body = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  return `${rounded < 0 ? '−' : ''}J$${body}`;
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

type ChipTone = 'red' | 'green' | 'amber' | 'indigo' | 'teal' | 'grey';
const CHIP: Record<ChipTone, string> = {
  red: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-[#3b1414] dark:text-[#fca5a5]',
  green: 'bg-[#d1fae5] text-[#047857] dark:bg-[#003d29] dark:text-[#6ee7b7]',
  amber: 'bg-[#fef3c7] text-[#b45309] dark:bg-[#3a2a0a] dark:text-[#fcd34d]',
  indigo: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
  teal: 'bg-[#ccfbf1] text-[#0f766e] dark:bg-[#042f2e] dark:text-[#2dd4bf]',
  grey: 'bg-[#eaedff] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]',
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
      className={cx('inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full whitespace-nowrap text-[12px] leading-[18px] font-semibold', CHIP[tone])}
    >
      {tick ? <Check className="w-3 h-3" aria-hidden="true" /> : <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** "Checked Tue 8 Dec" (green, tick) or "Never checked" (amber). */
export function CheckChip({ day }: { day?: string | null }) {
  return day ? (
    <WChip tone="green" tick testId="indrive-wallet-checked">{`Checked ${wDay(day)}`}</WChip>
  ) : (
    <WChip tone="amber" testId="indrive-wallet-checked">Never checked</WChip>
  );
}

export function StatusChip({ total }: { total: number }) {
  return isShort(total) ? <WChip tone="red">Short</WChip> : <WChip tone="green">In credit</WChip>;
}

export function Avatar({ name, short, size = 40 }: { name: string; short?: boolean; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex items-center justify-center rounded-full shrink-0 font-semibold',
        short ? 'bg-[#fee2e2] text-[#b91c1c] dark:bg-[#3b1414] dark:text-[#fca5a5]' : 'bg-[#eef2ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
      )}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
}

/** Two pot tiles: indigo "InDrive balance", teal "Bonus balance". */
export function PotTiles({ balance, bonus, big }: { balance: number; bonus: number; big?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className={cx('rounded-xl px-3 py-2.5', w.indigoTile, big && 'px-4 py-3')}>
        <p className="text-[12px] leading-[16px] font-medium">InDrive balance</p>
        <p className={cx('font-semibold tabular-nums mt-0.5', big ? 'text-[22px] leading-[30px]' : 'text-[17px] leading-[24px]')}>{wj(balance)}</p>
      </div>
      <div className={cx('rounded-xl px-3 py-2.5', w.tealTile, big && 'px-4 py-3')}>
        <p className="text-[12px] leading-[16px] font-medium">Bonus balance</p>
        <p className={cx('font-semibold tabular-nums mt-0.5', big ? 'text-[22px] leading-[30px]' : 'text-[17px] leading-[24px]')}>{wj(bonus)}</p>
      </div>
    </div>
  );
}

/** Thin bar: how much of the money sits in each pot. Hidden when both are zero. */
export function PotBar({ balance, bonus }: { balance: number; bonus: number }) {
  const a = Math.abs(balance);
  const b = Math.abs(bonus);
  if (a + b < 0.5) return <div className="h-1.5" aria-hidden="true" />;
  const pa = (a / (a + b)) * 100;
  return (
    <div className="flex h-1.5 rounded-full overflow-hidden bg-[#eaedff] dark:bg-[#2a2a35]" aria-hidden="true">
      <span className="h-full bg-[#4f46e5] dark:bg-[#818cf8]" style={{ width: `${pa}%` }} />
      <span className="h-full bg-[#0f766e] dark:bg-[#2dd4bf]" style={{ width: `${100 - pa}%` }} />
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
    { v: 'load' as const, label: 'Top-up', on: 'bg-[#4f46e5] text-[#ffffff] dark:bg-[#818cf8] dark:text-[#0b0b14]' },
    { v: 'bonus' as const, label: 'Bonus', on: 'bg-[#0f766e] text-[#ffffff] dark:bg-[#2dd4bf] dark:text-[#0b0b14]' },
  ];
  return (
    <div
      role="group"
      aria-label="Top-up or bonus"
      className={cx('p-1 rounded-xl bg-[#eef2ff] border border-[#c7c4d8]/60 gap-1 dark:bg-[#1f1f2a] dark:border-[#2a2a35]', wide ? 'grid grid-cols-2' : 'inline-flex')}
    >
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          disabled={disabled}
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cx(
            'min-h-[44px] px-5 rounded-lg text-[14px] font-semibold transition-colors',
            value === o.v ? o.on : 'text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa]',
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
      <span className={cx('absolute left-3 top-1/2 -translate-y-1/2 text-[15px] pointer-events-none', r.muted)}>J$</span>
      <input {...props} className={cx(w.input, 'pl-10', props.className)} />
    </div>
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

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={cx(w.btn, 'shrink-0')} onClick={onClick}>
      Close <X className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}

/** Centred in-app dialog (bottom sheet on a phone). Never a browser pop-up. */
export function WalletDialog({
  title,
  subtitle,
  icon,
  iconClass,
  onClose,
  children,
  footer,
  width = 560,
  testId,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon: React.ReactNode;
  iconClass: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  return createPortal(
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
          'relative w-full max-h-[94vh] flex flex-col rounded-t-[20px] sm:rounded-[20px] bg-[#ffffff] shadow-[0_24px_64px_rgba(19,27,46,0.24)] outline-none dark:bg-[#16161f]',
          r.text,
        )}
        style={{ maxWidth: width }}
      >
        <div className="flex items-start gap-3 px-5 sm:px-7 pt-5 sm:pt-7 pb-4">
          <span className={cx('inline-flex items-center justify-center w-11 h-11 rounded-full shrink-0', iconClass)}>{icon}</span>
          <div className="min-w-0 flex-1 pt-1.5">
            <h2 className="text-[22px] leading-[28px] font-semibold tracking-[-0.01em]">{title}</h2>
            {subtitle ? <p className={cx(r.body, r.muted, 'mt-1')}>{subtitle}</p> : null}
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="px-5 sm:px-7 pb-5 overflow-y-auto overscroll-contain flex-1">{children}</div>
        {footer ? (
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 sm:px-7 py-4 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** Side panel 520px wide from the right. */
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
    <div className="fixed inset-0 z-[70] flex justify-end">
      <div className="absolute inset-0 bg-[#131b2e]/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        className={cx('relative w-full max-w-[520px] h-full flex flex-col outline-none bg-[#ffffff] sm:rounded-l-[20px] shadow-[-16px_0_48px_rgba(19,27,46,0.18)] dark:bg-[#16161f]', r.text)}
      >
        <div className="flex justify-end px-5 sm:px-6 pt-5">
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 pb-5">{children}</div>
        {footer ? <div className="px-5 sm:px-6 py-4 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">{footer}</div> : null}
      </aside>
    </div>,
    document.body,
  );
}
