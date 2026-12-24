import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, Info, Lock } from 'lucide-react';
import { cn } from '../../ui/utils';
import { btn, headingFont, Panel } from '../settlements/settlementsLook';
import { Chip, SCard } from '../../settings/settingsLook';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';

/**
 * Week Reconciliation look (Stitch "Roam Fleet — Week Reconciliation" phone + web, 18 Dec).
 * Everything from the Settlements / Money kit, plus the pieces every week step shares:
 * step title, part pills, ready box, received list, continue bar and the side cards.
 */
export * from '../settlements/settlementsLook';
export { CardShimmer, Chip, IconCircle, SCard } from '../../settings/settingsLook';
export { PlateBox, CarLabel } from '../../toll-tags/tollLook';

/** Week step eyebrow + big title + the step's one question. */
export function StepTitle({
  eyebrow,
  title,
  question,
  right,
  className,
  hideTitleOnPhone,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  /** The phone already names the step in the fixed bar above. */
  hideTitleOnPhone?: boolean;
  question?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  const onPhone = usePhoneFrame() !== null;
  if (onPhone && hideTitleOnPhone) return question ? <PhoneHelp text={question} /> : null;
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="text-[13px] font-medium text-[#475569] dark:text-slate-400">{eyebrow}</p> : null}
        <h2 className={cn(hideTitleOnPhone && 'max-md:hidden', 'mt-1 text-[28px] font-extrabold leading-[34px] tracking-tight text-[#0b1026] md:text-[34px] md:leading-[40px] dark:text-slate-50')} style={headingFont}>
          {title}
        </h2>
        {question ? <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">{question}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

/** Card section title (22px) with an optional chip at the right. */
export function SectionTitle({ title, sub, right }: { title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className={cn('text-[20px] font-bold leading-7 text-[#0b1026] md:text-[22px] dark:text-slate-50')} style={headingFont}>{title}</h3>
        {sub ? <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-400">{sub}</p> : null}
      </div>
      {right}
    </div>
  );
}

export type PartState = 'done' | 'open' | 'missing' | 'locked';
export type PartItem<T extends string> = { id: T; label: string; state?: PartState; note?: string; testId?: string };

/**
 * The numbered parts inside a step (1 Uber · 2 InDrive · … · 5 Check): pills with a tick when done,
 * the picked one in the Roam dusk gradient, and a progress line under them. Slides sideways on phones.
 */
export function PartPills<T extends string>({
  items,
  value,
  onChange,
  label = 'Parts',
  className,
}: {
  items: PartItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
  className?: string;
}) {
  const idx = Math.max(0, items.findIndex((i) => i.id === value));
  const doneCount = items.filter((i) => i.state === 'done').length;
  const pct = items.length ? Math.round(((Math.max(doneCount, idx + 1)) / items.length) * 100) : 0;
  return (
    <div className={cn('space-y-2', className)}>
      <div role="tablist" aria-label={label} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {items.map((it, i) => {
          const on = it.id === value;
          const locked = it.state === 'locked';
          return (
            <button
              key={it.id}
              type="button"
              role="tab"
              aria-selected={on}
              disabled={locked}
              data-testid={it.testId}
              onClick={() => onChange(it.id)}
              className={cn(
                'inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold transition md:min-w-[110px] md:justify-center',
                on
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
                locked && 'cursor-not-allowed opacity-60',
              )}
            >
              {it.state === 'done' ? (
                <CheckCircle2 className={cn('h-4 w-4 shrink-0', on ? 'text-white' : 'text-[#059669]')} aria-hidden />
              ) : it.state === 'missing' ? (
                <CircleAlert className={cn('h-4 w-4 shrink-0', on ? 'text-white' : 'text-[#d97706]')} aria-hidden />
              ) : locked ? (
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              ) : null}
              <span className="whitespace-nowrap">
                {i + 1} {it.label}
                {it.note ? <span className="font-medium opacity-80"> · {it.note}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef0f6] dark:bg-slate-800" aria-hidden>
        <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const boxTones = {
  good: { wrap: 'border-[#a7f3d0] bg-[#ecfdf5] dark:border-emerald-900 dark:bg-emerald-950/30', icon: 'text-[#059669]', sub: 'text-[#047857] dark:text-emerald-300', Icon: CheckCircle2 },
  warn: { wrap: 'border-[#fde68a] bg-[#fffbeb] dark:border-amber-900 dark:bg-amber-950/30', icon: 'text-[#d97706]', sub: 'text-[#b45309] dark:text-amber-300', Icon: AlertTriangle },
  bad: { wrap: 'border-[#fecdd3] bg-[#fff1f2] dark:border-rose-900 dark:bg-rose-950/30', icon: 'text-[#e11d48]', sub: 'text-[#be123c] dark:text-rose-300', Icon: CircleAlert },
  info: { wrap: 'border-[#c7d2fe] bg-[#eef2ff] dark:border-indigo-900 dark:bg-indigo-950/30', icon: 'text-[#4f46e5]', sub: 'text-[#4338ca] dark:text-indigo-300', Icon: Info },
} as const;

/** Big soft status box ("Every required file … is in." / "2 things block closing"). */
export function StatusBox({
  tone,
  title,
  children,
  action,
  className,
  testId,
  role,
}: {
  tone: keyof typeof boxTones;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  testId?: string;
  /** "alert" when the box reports something that just went wrong. */
  role?: 'alert' | 'status';
}) {
  const t = boxTones[tone];
  return (
    <div data-testid={testId} role={role} className={cn('flex flex-wrap items-start gap-3 rounded-2xl border p-4 md:p-5', t.wrap, className)}>
      <t.Icon className={cn('mt-0.5 h-6 w-6 shrink-0', t.icon)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={cn('text-[16px] font-bold leading-6 text-[#0b1026] dark:text-slate-50')} style={headingFont}>{title}</p>
        {children ? <div className={cn('mt-1 text-[14px] leading-5', t.sub)}>{children}</div> : null}
      </div>
      {action ? <div className="w-full sm:w-auto">{action}</div> : null}
    </div>
  );
}

/** One row of a tick list (Received / blockers). */
export function TickRow({ tone = 'good', children, right }: { tone?: 'good' | 'warn' | 'bad' | 'quiet'; children: React.ReactNode; right?: React.ReactNode }) {
  const Icon = tone === 'good' ? CheckCircle2 : tone === 'quiet' ? Info : tone === 'warn' ? AlertTriangle : CircleAlert;
  const color = tone === 'good' ? 'text-[#059669]' : tone === 'warn' ? 'text-[#d97706]' : tone === 'bad' ? 'text-[#e11d48]' : 'text-[#64748b]';
  return (
    <li className="flex min-h-[48px] items-start gap-3 border-b border-[#e9ecf5] py-3 last:border-b-0 dark:border-slate-700">
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', color)} aria-hidden />
      <div className="min-w-0 flex-1 text-[15px] leading-[22px] text-[#0b1026] dark:text-slate-100">{children}</div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </li>
  );
}

/** Lavender panel holding a titled tick list. */
export function TickList({ title, children, className }: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Panel className={cn('px-4 py-3 md:px-5 md:py-4', className)}>
      {title ? <p className="pb-1 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{title}</p> : null}
      <ul>{children}</ul>
    </Panel>
  );
}

/** The bottom "Continue to Tolls · Ready" bar of a step. Primary button full width on phones. */
export function ContinueBar({
  title,
  status,
  statusTone = 'good',
  children,
  className,
}: {
  title: React.ReactNode;
  status?: React.ReactNode;
  statusTone?: 'good' | 'warn' | 'bad' | 'quiet';
  children: React.ReactNode;
  className?: string;
}) {
  const tone =
    statusTone === 'good' ? 'text-[#059669]' : statusTone === 'warn' ? 'text-[#b45309]' : statusTone === 'bad' ? 'text-[#be123c]' : 'text-[#64748b]';
  return (
    <Panel className={cn('flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5', className)}>
      <div className="min-w-0">
        <p className={cn('text-[16px] font-bold text-[#0b1026] dark:text-slate-50')} style={headingFont}>{title}</p>
        {status ? <p className={cn('text-[13px] font-semibold', tone)}>{status}</p> : null}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row [&>button]:w-full sm:[&>button]:w-auto">{children}</div>
    </Panel>
  );
}

/** Primary "Continue to …" button with the arrow. */
export function ContinueButton({
  children,
  onClick,
  disabled,
  testId,
  busy,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  testId?: string;
  busy?: boolean;
}) {
  return (
    <button type="button" className={btn.primary} onClick={onClick} disabled={disabled || busy} data-testid={testId}>
      {busy ? 'Working…' : children}
      {!busy ? <ArrowRight className="h-4 w-4" aria-hidden /> : null}
    </button>
  );
}

/** Small white card in the right column (Sources 5/5 · Service line split). */
export function SideCard({ title, children, className }: { title: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <SCard className={cn('!p-5 md:!p-6', className)}>
      <p className={cn('text-[17px] font-bold text-[#0b1026] dark:text-slate-50')} style={headingFont}>{title}</p>
      <div className="mt-3">{children}</div>
    </SCard>
  );
}

/** Label / value row for side cards and summaries. */
export function KeyRow({ label, value, tone }: { label: React.ReactNode; value: React.ReactNode; tone?: 'good' | 'bad' | 'warn' | 'fleet' }) {
  const c =
    tone === 'good' ? 'text-[#059669]' : tone === 'bad' ? 'text-[#be123c]' : tone === 'warn' ? 'text-[#b45309]' : tone === 'fleet' ? 'text-[#4338ca]' : 'text-[#0b1026] dark:text-slate-50';
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-[#e9ecf5] py-2 last:border-b-0 dark:border-slate-700">
      <span className="text-[14px] text-[#475569] dark:text-slate-400">{label}</span>
      <span className={cn('text-[15px] font-semibold tabular-nums', c)} style={headingFont}>{value}</span>
    </div>
  );
}

/** Progress bar with a label and a percentage (Sources 5 / 5 required received · 100%). */
export function ProgressLine({ label, pct, tone = 'good' }: { label: React.ReactNode; pct: number; tone?: 'good' | 'warn' }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-[14px]">
        <span className="text-[#475569] dark:text-slate-400">{label}</span>
        <span className={cn('font-semibold tabular-nums', tone === 'good' ? 'text-[#059669]' : 'text-[#b45309]')} style={headingFont}>{p}%</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#eef0f6] dark:bg-slate-800">
        <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

/** Source chip on the week list (Uber weekly reports · Received). */
export function SourceChip({ label, status }: { label: string; status: 'received' | 'needed' | 'partial' | 'blocks' | 'optional' | 'skipped' }) {
  const tone = status === 'received' ? 'emerald' : status === 'needed' || status === 'partial' ? 'amber' : status === 'blocks' ? 'rose' : 'neutral';
  const word =
    status === 'received' ? 'Received' : status === 'needed' ? 'Needed' : status === 'partial' ? 'Partial' : status === 'blocks' ? 'Blocks closing' : status === 'optional' ? 'Optional' : 'Skipped';
  return (
    <Chip tone={tone}>
      {label} · {word}
    </Chip>
  );
}

/** Seven day dots (M T W T F S S): filled when the day has data. */
export function DayDots({ days, className }: { days: boolean[]; className?: string }) {
  const L = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <div className={cn('inline-grid grid-cols-7 gap-x-2 gap-y-1', className)} aria-label={`${days.filter(Boolean).length} of 7 days have data`}>
      {L.map((l, i) => (
        <span key={`l${i}`} aria-hidden className="text-center text-[11px] font-semibold text-[#475569] dark:text-slate-400">
          {l}
        </span>
      ))}
      {L.map((_, i) => (
        <span
          key={`d${i}`}
          aria-hidden
          className={cn('mx-auto h-2.5 w-2.5 rounded-full', days[i] ? 'bg-[#059669]' : 'border-[1.5px] border-[#cbd5e1] bg-white dark:bg-slate-900')}
        />
      ))}
    </div>
  );
}
