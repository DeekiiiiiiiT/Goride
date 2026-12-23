/**
 * Statements look (Stitch "Roam Fleet Business Finance" phone file, screens 2–7, 20–30).
 * Same names as reports/reportsUi + reports/Overlay so the tab files only swap their import;
 * the pieces underneath are the Business Finance kit (bfLook): new colours, 52px phone buttons,
 * full-screen steps and bottom sheets on phones. Desktop keeps its layout.
 * Never import settlementsLook / reconLook here: unit tests import PeriodPicker, which imports this.
 */
import React, { useEffect } from 'react';
import { AlertCircle, ArrowLeft, RotateCw, X } from 'lucide-react';
import { btn, headingFont, jd, MoneyDialog, MoneyPopup, inputCls } from '../bfLook';
import { useIsMobile } from '../../ui/use-mobile';

export { headingFont };

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

const head = "[font-family:'Plus_Jakarta_Sans','Inter',system-ui,sans-serif]";

export const r = {
  page: 'min-h-full max-md:!bg-transparent bg-[#f7f8fc] text-[#0b1026] dark:bg-slate-950 dark:text-slate-50',
  main: 'max-w-[1240px] mx-auto max-md:!p-0 px-5 sm:px-8 py-4 sm:py-8 space-y-5 sm:space-y-8',
  card: 'rounded-[24px] bg-white border border-[#eef0f6] shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:bg-slate-900 dark:border-slate-800',
  muted: 'text-[#64748b] dark:text-slate-400',
  faint: 'text-[#94a3b8] dark:text-slate-500',
  text: 'text-[#0b1026] dark:text-slate-50',
  h1: cx('text-[28px] leading-9 font-extrabold tracking-[-0.02em] lg:text-[36px] lg:leading-[44px]', head),
  h2: cx('text-[22px] leading-7 font-bold tracking-[-0.01em]', head),
  h3: cx('text-[16px] leading-6 font-semibold', head),
  hero: 'text-[32px] leading-[40px] font-extrabold tracking-[-0.02em] tabular-nums',
  cardNumber: cx('text-[20px] leading-7 sm:text-[24px] sm:leading-8 font-extrabold tracking-[-0.01em] tabular-nums', head),
  label: 'text-[14px] leading-5 font-semibold',
  body: 'text-[14px] leading-5 sm:text-[15px] sm:leading-[22px]',
  small: 'text-[13px] leading-[18px]',
  xs: 'text-[12px] leading-4 font-semibold',
  th: 'text-left text-[12px] leading-4 font-semibold text-[#64748b] dark:text-slate-400 py-3 px-3 first:pl-0 last:pr-0 whitespace-nowrap',
  td: 'py-3 px-3 first:pl-0 last:pr-0 text-[14px] leading-5 tabular-nums align-middle',
  row: 'border-t border-[#f0f2f8] dark:border-slate-800',
  btn: btn.secondary,
  btnPrimary: btn.primary,
  btnDanger: btn.danger,
  /** Small secondary row button (44px), used for "Open …" actions inside statement cards. */
  btnSmall:
    'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-[#d7dbe8] bg-white px-3.5 text-[14px] font-semibold text-[#0b1026] transition hover:bg-[#f8f9fe] active:scale-[0.98] disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  round:
    'inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] transition hover:bg-[#f8f9fe] disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  skeleton: 'animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60',
  green: 'text-[#047857] dark:text-emerald-300',
  red: 'text-[#be123c] dark:text-rose-300',
  blue: 'text-[#0369a1] dark:text-sky-300',
  indigo: 'text-[#4338ca] dark:text-indigo-300',
  amber: 'text-[#b45309] dark:text-amber-300',
  tone: {
    green: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300',
    red: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/50 dark:text-rose-300',
    indigo: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-300',
    blue: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-950/50 dark:text-sky-300',
    amber: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/40 dark:text-amber-300',
    grey: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300',
  },
  /** Soft strips (amber warning / emerald done / lavender info). */
  warn: 'rounded-2xl bg-[#fffbeb] px-4 py-3 dark:bg-amber-950/30',
  ok: 'rounded-2xl bg-[#ecfdf5] px-4 py-3 dark:bg-emerald-950/30',
  info: 'rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60',
} as const;

export type Tone = keyof typeof r.tone;

/** The one money formatter: always J$ with two decimals (bfLook jd). `cents` is kept for old calls. */
export function jmd(n: number | null | undefined, _cents?: boolean): string {
  const v = Number(n);
  if (n == null || !Number.isFinite(v)) return '—';
  return jd(Math.abs(v) < 0.005 ? 0 : v);
}

/** Status chip: a word and a dot (never wraps). Children may start with "• ". */
export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5', r.tone[tone])}>
      {children}
    </span>
  );
}

/** Number card with a 4px coloured top edge and a 44px soft icon circle (Stitch stat tile). */
export function StatTile({
  label,
  value,
  sub,
  icon,
  tone,
  accent,
  valueClass,
  badge,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  icon: React.ReactNode;
  tone: Tone;
  accent: string;
  valueClass?: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className={cx(r.card, 'relative overflow-hidden p-4 sm:p-5 min-w-0')}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-2">
        <span className={cx('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full', r.tone[tone])}>{icon}</span>
        {badge}
      </div>
      <p className={cx(r.small, r.muted, 'mt-3')}>{label}</p>
      <p className={cx(r.cardNumber, 'mt-0.5 break-words', value.length > 13 ? 'max-md:!text-[15px]' : value.length > 10 ? 'max-md:!text-[17px]' : null, valueClass)}>{value}</p>
      {sub ? <p className={cx('text-[12px] leading-4 mt-1', r.muted)}>{sub}</p> : null}
    </div>
  );
}

/** Per-card loading shimmer. */
export function CardSkeleton({ lines = 3, tall = false }: { lines?: number; tall?: boolean }) {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading statements…">
      <div className={cx(r.skeleton, 'h-5 w-40 rounded-full')} />
      {tall ? <div className={cx(r.skeleton, 'h-48 w-full')} /> : null}
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className={cx(r.skeleton, 'h-12')} style={{ width: `${96 - i * 6}%` }} />
      ))}
      <span className="sr-only">Loading statements…</span>
    </div>
  );
}

/** A card that failed on its own, with Try again. Plain words, never a raw server message. */
export function CardError({ title, error, onRetry }: { title?: string; error?: unknown; onRetry: () => void }) {
  const raw = error instanceof Error ? error.message.trim() : '';
  const plain = raw && !/failed to fetch|network|load failed|timeout|^\d{3}\b|internal|exception|syntax|json/i.test(raw) && raw.length < 140;
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 gap-3" role="alert">
      <span aria-hidden className={cx('inline-flex h-12 w-12 items-center justify-center rounded-full', r.tone.red)}>
        <AlertCircle className="w-6 h-6" />
      </span>
      <div>
        <p className={r.h3}>{title ? `${title} could not load` : 'This part could not load'}</p>
        <p className={cx(r.small, r.muted, 'mt-1 max-w-sm')}>{plain ? raw : 'Check your connection and try again.'}</p>
      </div>
      <button type="button" className={r.btn} onClick={onRetry}>
        <RotateCw className="w-4 h-4" /> Try again
      </button>
    </div>
  );
}

function useEscape(onClose: () => void, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, on]);
}

/**
 * Long pop-up: centred card on desktop, full-screen white step on a phone
 * (Back/Cancel top-left, title, sticky bottom bar above the safe area).
 */
export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 600,
  testId,
  phoneBack = 'Cancel',
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  testId?: string;
  phoneBack?: 'Cancel' | 'Back';
}) {
  return (
    <MoneyDialog
      open
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title={title}
      description={subtitle}
      footer={footer}
      size={width <= 480 ? 'sm' : width <= 600 ? 'md' : 'lg'}
      phoneBack={phoneBack}
      testId={testId}
    >
      {children}
    </MoneyDialog>
  );
}

/** Short pop-up: bottom sheet on a phone, small dialog on desktop. */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  icon,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <MoneyPopup open onOpenChange={(o) => (!o ? onClose() : undefined)} title={title} description={subtitle} footer={footer} icon={icon}>
      {children}
    </MoneyPopup>
  );
}

/** Desktop: right-hand side panel. Phone: a full-screen step with Back and a sticky bottom bar. */
export function SidePanel({
  title,
  subtitle,
  onClose,
  children,
  footer,
  testId,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}) {
  const phone = useIsMobile();
  useEscape(onClose, !phone);
  if (phone) {
    return (
      <MoneyDialog open onOpenChange={(o) => (!o ? onClose() : undefined)} title={title} description={subtitle} footer={footer} phoneBack="Back" testId={testId}>
        {children}
      </MoneyDialog>
    );
  }
  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      <div className="absolute inset-0 bg-[#0b1026]/40 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className={cx('relative w-full max-w-[560px] h-full flex flex-col bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.18)] dark:bg-slate-900', r.text)}
      >
        <div className="flex items-start justify-between gap-4 px-7 pt-7 pb-4 border-b border-[#eef0f6] dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-[20px] font-bold leading-7" style={headingFont}>{title}</h2>
            {subtitle ? <p className={cx(r.small, r.muted, 'mt-1')}>{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-7 py-5">{children}</div>
        {footer ? <div className="flex justify-end gap-3 px-7 py-4 border-t border-[#eef0f6] dark:border-slate-800">{footer}</div> : null}
      </aside>
    </div>
  );
}

/** Segmented choice (Week / Month, Months / Years …): soft track, white selected pill, 44px+. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  full = false,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  full?: boolean;
}) {
  return (
    <div className={cx('flex-wrap p-1 rounded-[14px] bg-[#f5f6fe] border border-[#eef0f6] gap-1 dark:bg-slate-800 dark:border-slate-700', full ? 'flex w-full' : 'inline-flex')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cx(
            'min-h-[44px] px-4 rounded-[12px] text-[14px] font-semibold transition-colors',
            full && 'flex-1',
            value === o.value
              ? 'bg-white text-[#4338ca] shadow-[0_4px_12px_-6px_rgba(79,70,229,0.45)] dark:bg-slate-900 dark:text-indigo-300'
              : 'text-[#475569] hover:text-[#0b1026] dark:text-slate-300',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A tick row/chip used for "Which statements". */
export function TickChip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        'inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-full border-[1.5px] text-[14px] font-semibold transition-colors',
        on
          ? 'bg-[#e0e7ff] border-[#c7d2fe] text-[#4338ca] dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-300'
          : 'bg-white border-[#d7dbe8] text-[#475569] hover:bg-[#f8f9fe] dark:bg-slate-900 dark:border-slate-600 dark:text-slate-300',
      )}
    >
      {on ? '✓ ' : ''}
      {label}
    </button>
  );
}

/** Text inputs: 52px on phones, 48px on desktop, 14px rounded, soft indigo focus ring. */
export const fieldClass = inputCls;

/** Phone back row: "← Business Finance" and "› Statements". */
export function BackRow({ onBack, here }: { onBack: () => void; here: string }) {
  return (
    <nav className="flex items-center gap-2">
      <button type="button" className={cx(r.btnSmall, 'px-4')} onClick={onBack}>
        <ArrowLeft className="w-4 h-4" aria-hidden /> Business Finance
      </button>
      <span className={cx(r.small, r.muted)}>› {here}</span>
    </nav>
  );
}
