/**
 * Reports — shared look (Stitch "Roam Fleet Reports", docs/stitch/reports-dashboard/roam_fleet_reports/DESIGN.md).
 * Uses the design's own hex values, like Business Finance does (bfUi.ts).
 */
import React from 'react';
import { AlertCircle, RotateCw } from 'lucide-react';
import { changeIsGood, changePct } from '@roam/finance-core';
import { usePhoneFrame } from '../phone/PhoneFrame';

export const r = {
  page: 'min-h-full bg-[#faf8ff] text-[#131b2e] dark:bg-[#0b0b14] dark:text-[#f8fafc]',
  main: 'max-w-[1240px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8',
  card: 'rounded-[20px] bg-[#ffffff] border border-[#c7c4d8] shadow-[0_1px_2px_rgba(19,27,46,0.04),0_8px_24px_rgba(19,27,46,0.05)] dark:bg-[#16161f] dark:border-[#2a2a35] max-md:rounded-[24px] max-md:border-[#e9ecf5] max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.35)]',
  muted: 'text-[#464555] dark:text-[#a1a1aa]',
  faint: 'text-[#777587] dark:text-[#8b8b97]',
  text: 'text-[#131b2e] dark:text-[#f8fafc]',
  h1: 'text-[28px] leading-[36px] font-semibold tracking-[-0.02em]',
  h2: 'text-[20px] leading-[28px] font-semibold tracking-[-0.01em]',
  h3: 'text-[16px] leading-[24px] font-semibold',
  hero: 'text-[32px] leading-[40px] sm:text-[40px] sm:leading-[48px] font-semibold tracking-[-0.02em] tabular-nums',
  cardNumber: 'text-[24px] leading-[32px] font-semibold tracking-[-0.01em] tabular-nums',
  label: 'text-[14px] leading-[20px] font-medium',
  body: 'text-[14px] leading-[20px]',
  small: 'text-[13px] leading-[18px]',
  xs: 'text-[12px] leading-[16px] font-medium',
  th: 'text-left text-[13px] leading-[18px] font-medium text-[#464555] dark:text-[#a1a1aa] py-3 px-3 first:pl-0 last:pr-0 whitespace-nowrap',
  td: 'py-3 px-3 first:pl-0 last:pr-0 text-[14px] leading-[20px] tabular-nums align-middle',
  row: 'border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]',
  /** Secondary button: white, outlined, never a link. */
  btn: 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#ffffff] border border-[#c7c4d8] text-[#131b2e] text-[14px] font-medium hover:bg-[#f2f3ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] dark:hover:bg-[#1f1f2a] max-md:min-h-[48px] max-md:rounded-[14px] max-md:text-[15px]',
  btnPrimary: 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#4f46e5] text-[#ffffff] text-[14px] font-semibold hover:bg-[#3525cd] transition-colors disabled:bg-[#e2e8f0] disabled:text-[#94a3b8] disabled:cursor-not-allowed dark:bg-[#818cf8] dark:text-[#0b0b14] max-md:min-h-[48px] max-md:rounded-[14px] max-md:text-[15px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:disabled:bg-none',
  btnDanger: 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#ffffff] border border-[#ffdad6] text-[#ba1a1a] text-[14px] font-medium hover:bg-[#fff5f4] transition-colors dark:bg-[#16161f] dark:border-[#3b1414] dark:text-[#ffb4ab] max-md:min-h-[48px] max-md:rounded-[14px]',
  round: 'inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#ffffff] border border-[#c7c4d8] text-[#131b2e] hover:bg-[#f2f3ff] transition-colors disabled:opacity-40 disabled:cursor-not-allowed dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] max-md:h-12 max-md:w-12',
  skeleton: 'animate-pulse rounded-lg bg-[#eaedff] dark:bg-[#2a2a35]',
  green: 'text-[#005338] dark:text-[#68dba9]',
  red: 'text-[#ba1a1a] dark:text-[#ffb4ab]',
  blue: 'text-[#2563eb] dark:text-[#93c5fd]',
  indigo: 'text-[#3525cd] dark:text-[#a5b4fc]',
  amber: 'text-[#92400e] dark:text-[#fcd34d]',
  tone: {
    green: 'bg-[#85f8c4]/40 text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]',
    red: 'bg-[#ffdad6]/70 text-[#ba1a1a] dark:bg-[#3b1414] dark:text-[#ffb4ab]',
    indigo: 'bg-[#e2dfff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
    blue: 'bg-[#dbeafe] text-[#2563eb] dark:bg-[#172554] dark:text-[#93c5fd]',
    amber: 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]',
    grey: 'bg-[#eaedff] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]',
  },
} as const;

export type Tone = keyof typeof r.tone;

/** Chart colours (Stitch palette). */
export const CHART = ['#4f46e5', '#006e4c', '#006a61', '#c3c0ff', '#777587', '#c7c4d8', '#d2d9f4'];
export const COST_COLOURS: Record<string, string> = {
  driverPay: '#2563eb',
  fuel: '#ba1a1a',
  maintenance: '#4f46e5',
  fixed: '#006a61',
  tolls: '#777587',
  other: '#c7c4d8',
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** J$96,400 (cards) or J$95,900.00 (statement). */
export function jmd(n: number | null | undefined, cents = false): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  const body = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  return `${v < 0 ? '-' : ''}J$${body}`;
}

export function num(n: number | null | undefined, digits = 0): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${num(n)} ${n === 1 ? one : many}`;
}

// ── Small pieces ────────────────────────────────────────────────────────

export function Plate({ plate }: { plate: string }) {
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#ffffff] border border-[#c7c4d8] text-[13px] font-semibold tabular-nums tracking-wide text-[#131b2e] whitespace-nowrap dark:bg-[#0b0b14] dark:border-[#2a2a35] dark:text-[#f8fafc]">
      {plate}
    </span>
  );
}

export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full whitespace-nowrap', r.xs, r.tone[tone])}>
      {children}
    </span>
  );
}

/** ▲ 8% — green when better, red when worse (costs going up are worse). */
export function ChangeChip({
  current,
  previous,
  higherIsBetter,
  change,
}: {
  current?: number;
  previous?: number;
  higherIsBetter: boolean;
  change?: number | null;
}) {
  const c = change !== undefined ? change : changePct(current ?? 0, previous ?? 0);
  if (c === null) return null;
  const good = changeIsGood(c, higherIsBetter);
  const tone: Tone = c === 0 ? 'grey' : good ? 'green' : 'red';
  return (
    <Chip tone={tone}>
      {c > 0 ? '▲' : c < 0 ? '▼' : ''} {Math.abs(c)}%
    </Chip>
  );
}

export function IconCircle({ tone, children, size = 40 }: { tone: Tone; children: React.ReactNode; size?: number }) {
  return (
    <span
      className={cx('inline-flex items-center justify-center rounded-full shrink-0', r.tone[tone])}
      style={{ width: size, height: size }}
    >
      {children}
    </span>
  );
}

export function Card({
  title,
  right,
  children,
  className,
  testId,
}: {
  title?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section className={cx(r.card, 'p-5 sm:p-6', className)} data-testid={testId}>
      {(title || right) && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          {title ? <h2 className={r.h2}>{title}</h2> : <span />}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Per-card loading shimmer (Screen 13). */
export function CardSkeleton({ lines = 3, tall = false }: { lines?: number; tall?: boolean }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      <div className={cx(r.skeleton, 'h-5 w-40')} />
      {tall ? <div className={cx(r.skeleton, 'h-48 w-full')} /> : null}
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className={cx(r.skeleton, 'h-4')} style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** A card that failed on its own, with Try again (Screen 13). */
export function CardError({ title, error, onRetry }: { title?: string; error?: unknown; onRetry: () => void }) {
  const msg = error instanceof Error ? error.message : '';
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 gap-3" role="alert">
      <IconCircle tone="red" size={44}>
        <AlertCircle className="w-5 h-5" />
      </IconCircle>
      <div>
        <p className={r.h3}>{title ? `${title} could not load` : 'This part could not load'}</p>
        <p className={cx(r.small, r.muted, 'mt-1 max-w-sm')}>{msg || 'Check your connection and try again.'}</p>
      </div>
      <button type="button" className={r.btn} onClick={onRetry}>
        <RotateCw className="w-4 h-4" /> Try again
      </button>
    </div>
  );
}

/** Wrap one card's body: shimmer while loading, its own error with Try again. */
export function QueryBody<T>({
  q,
  title,
  lines,
  tall,
  children,
}: {
  q: { data: T | undefined; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  title?: string;
  lines?: number;
  tall?: boolean;
  children: (data: T) => React.ReactNode;
}) {
  if (q.isLoading) return <CardSkeleton lines={lines} tall={tall} />;
  if (q.isError || q.data === undefined) return <CardError title={title} error={q.error} onRetry={() => void q.refetch()} />;
  return <>{children(q.data)}</>;
}

// ── Charts (plain SVG, so the look matches Stitch exactly) ──────────────

export function Sparkline({ values, colour = '#4f46e5' }: { values: number[]; colour?: string }) {
  const id = React.useId();
  if (values.length < 2) return <div className="h-10" />;
  const w = 240;
  const h = 40;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - ((v - min) / span) * (h - 8)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-10" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colour} stopOpacity="0.18" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={colour} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function HeroCard({
  label,
  icon,
  tone,
  value,
  valueClass,
  current,
  previous,
  higherIsBetter = true,
  vsText,
  note,
  spark,
  sparkColour,
  showCompare = true,
}: {
  label: string;
  icon: React.ReactNode;
  tone: Tone;
  value: string;
  valueClass?: string;
  current?: number;
  previous?: number;
  higherIsBetter?: boolean;
  vsText?: string;
  note?: string;
  spark?: number[];
  sparkColour?: string;
  showCompare?: boolean;
}) {
  return (
    <div className={cx(r.card, 'p-5 sm:p-6 flex flex-col justify-between min-w-0')}>
      <div>
        <div className="flex items-center justify-between gap-3 mb-3">
          <span className={cx(r.label, r.muted)}>{label}</span>
          <IconCircle tone={tone}>{icon}</IconCircle>
        </div>
        <div className={cx(r.hero, 'mb-2 truncate', valueClass || r.text)}>{value}</div>
        <div className="flex flex-wrap items-center gap-2 mb-4 min-h-[20px]">
          {showCompare && current !== undefined && previous !== undefined ? (
            <ChangeChip current={current} previous={previous} higherIsBetter={higherIsBetter} />
          ) : null}
          {note || (showCompare && vsText) ? (
            <span className={cx(r.small, r.muted, 'tabular-nums')}>
              {[note, showCompare ? vsText : null].filter(Boolean).join(' · ')}
            </span>
          ) : null}
        </div>
      </div>
      {spark && spark.length > 1 ? <Sparkline values={spark} colour={sparkColour} /> : <div className="h-10" />}
    </div>
  );
}

export function HeroSkeleton({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={cx(r.card, 'p-6')}>
          <CardSkeleton lines={2} />
        </div>
      ))}
    </>
  );
}

export function Donut({
  parts,
  centreLabel,
  centreValue,
  size = 176,
}: {
  parts: Array<{ name: string; amount: number; colour: string }>;
  centreLabel: string;
  centreValue: string;
  size?: number;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.amount), 0);
  const rad = 70;
  const circ = 2 * Math.PI * rad;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 176 176" className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="88" cy="88" r={rad} fill="none" stroke="#eaedff" strokeWidth="22" />
        {total > 0 &&
          parts.map((p) => {
            const len = (Math.max(0, p.amount) / total) * circ;
            const el = (
              <circle
                key={p.name}
                cx="88"
                cy="88"
                r={rad}
                fill="none"
                stroke={p.colour}
                strokeWidth="22"
                strokeDasharray={`${Math.max(0, len - 2)} ${circ}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
        <span className={cx(r.xs, r.muted)}>{centreLabel}</span>
        <span className={cx('text-[18px] leading-[24px] font-semibold tabular-nums')}>{centreValue}</span>
      </div>
    </div>
  );
}

export function Legend({ parts, total }: { parts: Array<{ name: string; amount: number; colour: string }>; total: number }) {
  return (
    <div className="w-full space-y-3">
      {parts.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.colour }} />
            <span className={cx(r.body, 'truncate')}>{p.name}</span>
          </div>
          <span className={cx(r.label, 'tabular-nums whitespace-nowrap')}>
            {jmd(p.amount)}{' '}
            <span className={cx(r.small, r.muted)}>({pctLabel(p.amount, total)})</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function pctLabel(part: number, whole: number): string {
  if (!whole) return '0%';
  const v = (part / whole) * 100;
  return `${v > 0 && v < 1 ? v.toFixed(1) : Math.round(v)}%`;
}

/** Simple vertical bars with the value written on top. */
export function Bars({
  points,
  format = jmd,
  height = 220,
  highlight,
}: {
  points: Array<{ label: string; value: number; colour?: string; striped?: boolean; sub?: string }>;
  format?: (v: number) => string;
  height?: number;
  highlight?: number;
}) {
  const max = Math.max(...points.map((p) => Math.abs(p.value)), 1);
  return (
    <div className="w-full overflow-x-auto">
      <div className="flex items-end gap-3 min-w-[320px]" style={{ height }}>
        {points.map((p, i) => {
          const h = Math.max(2, (Math.max(0, p.value) / max) * (height - 56));
          const colour = p.colour || (highlight === i ? '#4f46e5' : '#c3c0ff');
          return (
            <div key={`${p.label}-${i}`} className="flex-1 min-w-[28px] flex flex-col items-center justify-end h-full">
              <span className={cx(r.xs, 'tabular-nums mb-1 whitespace-nowrap')}>{format(p.value)}</span>
              <div
                className="w-full max-w-[56px] rounded-t-lg"
                style={{
                  height: h,
                  background: p.striped
                    ? `repeating-linear-gradient(135deg, ${colour}, ${colour} 6px, ${colour}99 6px, ${colour}99 12px)`
                    : colour,
                }}
                title={`${p.label}: ${format(p.value)}`}
              />
              <span className={cx(r.xs, r.muted, 'mt-2 whitespace-nowrap')}>{p.label}</span>
              {p.sub ? <span className={cx('text-[11px]', r.amber)}>{p.sub}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Line chart with dots and the value of each point. */
export function LineChart({
  series,
  labels,
  format = jmd,
  height = 240,
}: {
  series: Array<{ name: string; colour: string; values: Array<number | null> }>;
  labels: string[];
  format?: (v: number) => string;
  height?: number;
}) {
  const w = usePhoneFrame() ? 340 : 720;
  const side = w === 720 ? 40 : 30;
  const top = 28;
  const bottom = height - 30;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const max = Math.max(...all, 1);
  const min = Math.min(...all, 0);
  const span = max - min || 1;
  const x = (i: number) => (labels.length > 1 ? side + (i / (labels.length - 1)) * (w - 2 * side) : w / 2);
  const y = (v: number) => bottom - ((v - min) / span) * (bottom - top);
  const one = series.length === 1;
  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full" style={{ height }} role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <line key={t} x1="0" x2={w} y1={top + t * (bottom - top)} y2={top + t * (bottom - top)} stroke="#c7c4d8" strokeOpacity="0.45" strokeDasharray="4 6" />
        ))}
        {series.map((s) => {
          const pts = s.values.map((v, i) => (v === null ? null : ([x(i), y(v)] as const)));
          const d = pts
            .map((p, i) => (p ? `${i === 0 || !pts[i - 1] ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}` : ''))
            .join(' ');
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={s.colour} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {pts.map((p, i) =>
                p ? (
                  <g key={i}>
                    <circle cx={p[0]} cy={p[1]} r={i === pts.length - 1 ? 5 : 3.5} fill="#ffffff" stroke={s.colour} strokeWidth="2.5" />
                    {one ? (
                      <text x={p[0]} y={p[1] - 12} textAnchor="middle" fontSize="12" fontWeight={i === pts.length - 1 ? 600 : 500} fill="#131b2e">
                        {format(s.values[i] as number)}
                      </text>
                    ) : null}
                  </g>
                ) : null,
              )}
            </g>
          );
        })}
        {labels.map((l, i) => (
          <text key={`${l}-${i}`} x={x(i)} y={height - 8} textAnchor="middle" fontSize="12" fill="#464555">
            {l}
          </text>
        ))}
      </svg>
      {!one ? (
        <div className="flex flex-wrap gap-4 mt-2">
          {series.map((s) => (
            <span key={s.name} className={cx(r.small, r.muted, 'inline-flex items-center gap-2')}>
              <span className="w-3 h-3 rounded-full" style={{ background: s.colour }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Horizontal bars, one row per car. */
export function HBars({
  rows,
  format = jmd,
}: {
  rows: Array<{ key: string; label: React.ReactNode; value: number; colour?: string; note?: React.ReactNode }>;
  format?: (v: number) => string;
}) {
  const max = Math.max(...rows.map((x) => Math.abs(x.value)), 1);
  return (
    <div className="space-y-4">
      {rows.map((x) => (
        <div key={x.key} className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-3">
          <div className="min-w-0">{x.label}</div>
          <div className="h-8 rounded-lg bg-[#f2f3ff] dark:bg-[#1f1f2a] overflow-hidden">
            <div
              className="h-full rounded-lg"
              style={{ width: `${Math.max(1, (Math.abs(x.value) / max) * 100)}%`, background: x.colour || (x.value < 0 ? '#ba1a1a' : '#4f46e5') }}
            />
          </div>
          <div className="text-right">
            <div className={cx(r.label, 'tabular-nums whitespace-nowrap', x.value < 0 && r.red)}>{format(x.value)}</div>
            {x.note ? <div className={cx(r.xs, r.muted)}>{x.note}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className={cx(r.body, r.muted, 'py-6 text-center')}>{children}</p>;
}
