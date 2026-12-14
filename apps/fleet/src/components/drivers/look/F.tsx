/**
 * Small shared pieces for the Financials, Cash Wallet and Profile tabs (Stitch, 13 Dec 2026).
 * Styles live in ./F.css.
 */
import * as React from 'react';
import { AlertCircle, Inbox, RotateCw } from 'lucide-react';
import './F.css';

export type Tone = 'good' | 'bad' | 'warn' | 'info' | 'neutral';

export function toneClass(tone: Tone | undefined): string {
  if (tone === 'good') return 'rff-good';
  if (tone === 'bad') return 'rff-bad';
  if (tone === 'warn') return 'rff-warn';
  if (tone === 'info') return 'rff-info';
  return '';
}

/** Stat tile: label on the left, the number on the right, a plain sentence under them. */
export function StatCard({
  label,
  value,
  tone,
  sentence,
  icon,
  loading = false,
  action,
  stacked = false,
}: {
  label: string;
  value: React.ReactNode;
  tone?: Tone;
  sentence?: React.ReactNode;
  icon?: React.ReactNode;
  loading?: boolean;
  action?: React.ReactNode;
  /** Number under the label (Cash Wallet tiles) instead of beside it. */
  stacked?: boolean;
}) {
  const number = loading ? (
    <span className="rfd-skel inline-block h-8 w-32" aria-label={`Loading ${label}`} />
  ) : (
    <span className={`rff-stat-value ${toneClass(tone)}`}>{value}</span>
  );
  return (
    <section className="rff-card flex flex-col gap-3" aria-label={label}>
      {stacked ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="rff-label">{label}</p>
            {icon}
          </div>
          {number}
        </>
      ) : (
        // Stitch: beside the label on phone and desktop, under it on tablet.
        <div className="flex flex-row flex-wrap items-baseline justify-between gap-x-4 gap-y-1 md:flex-col md:items-start md:justify-start xl:flex-row xl:items-start xl:justify-between">
          <p className="rff-label md:pt-0 xl:pt-1">{label}</p>
          {number}
        </div>
      )}
      {sentence ? <p className="rff-sub">{sentence}</p> : null}
      {action ? <div className="mt-auto pt-1">{action}</div> : null}
    </section>
  );
}

/** Segmented control. Buttons say whether they are on with aria-pressed. */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  wide = false,
  solid = false,
  className = '',
}: {
  options: Array<{ value: T; label: React.ReactNode; ariaLabel?: string }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  wide?: boolean;
  solid?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`rff-seg${wide ? ' rff-seg-wide' : ''}${solid ? ' rff-seg-solid' : ''} ${className}`}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-on={value === o.value ? 'true' : undefined}
          aria-pressed={value === o.value}
          aria-label={o.ariaLabel}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Loading rows, a failed message with Try again, or an empty message — one look for all three. */
export function StateBox({
  kind,
  text,
  sub,
  onRetry,
  rows = 5,
  testId,
}: {
  kind: 'loading' | 'failed' | 'empty';
  text?: string;
  sub?: string;
  onRetry?: () => void;
  rows?: number;
  testId?: string;
}) {
  if (kind === 'loading') {
    return (
      <div className="space-y-3 py-2" aria-busy="true" aria-label={text || 'Loading'} data-testid={testId}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="rfd-skel h-11 w-full" />
        ))}
      </div>
    );
  }
  if (kind === 'failed') {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-center" role="alert" data-testid={testId}>
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600" aria-hidden="true">
          <AlertCircle className="h-5 w-5" />
        </span>
        <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">{text || "Couldn't load this"}</p>
        {sub ? <p className="rff-sub max-w-md">{sub}</p> : null}
        {onRetry ? (
          <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={onRetry}>
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center" data-testid={testId}>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--rfd-panel)] text-[var(--rfd-muted)]" aria-hidden="true">
        <Inbox className="h-5 w-5" />
      </span>
      <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">{text || 'Nothing here yet'}</p>
      {sub ? <p className="rff-sub max-w-md">{sub}</p> : null}
    </div>
  );
}

/** One label / amount line inside a phone row card. */
export function KV({ label, children, strong = false }: { label: React.ReactNode; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="rff-kv" data-strong={strong ? 'true' : undefined}>
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

export function Dash() {
  return <span className="rff-dash">—</span>;
}
