import React from 'react';
import { cn } from '../ui/utils';

/** Stitch Settings look (project "Roam Fleet Settings", 16 Dec). Look only; no data here. */

export const headingFont: React.CSSProperties = {
  fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
};

const btnBase =
  'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 md:h-12';

export const btn = {
  primary: cn(
    btnBase,
    'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110',
  ),
  secondary: cn(
    btnBase,
    'border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  ),
  danger: cn(
    btnBase,
    'border-[1.5px] border-[#f43f5e] bg-white text-[#e11d48] hover:bg-[#fff1f2] dark:bg-slate-900 dark:text-rose-300',
  ),
};

export function SCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <section
      className={cn(
        'rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-7',
        'dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CardHead({ title, children, icon }: { title: string; children?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className={cn('mb-4 flex gap-4', !icon && 'block')}>
      {icon}
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {title}
        </h2>
        {children ? <p className="mt-1 text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">{children}</p> : null}
      </div>
    </div>
  );
}

const tones = {
  indigo: 'bg-[#e0e7ff] text-[#4f46e5]',
  sky: 'bg-[#e0f2fe] text-[#0284c7]',
  violet: 'bg-[#ede9fe] text-[#7c3aed]',
  amber: 'bg-[#fef3c7] text-[#d97706]',
  emerald: 'bg-[#d1fae5] text-[#059669]',
  rose: 'bg-[#ffe4e6] text-[#e11d48]',
} as const;

export type Tone = keyof typeof tones;

export function IconCircle({ tone = 'indigo', size = 44, children }: { tone?: Tone; size?: 40 | 44 | 48; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full', tones[tone])}
      style={{ width: size, height: size }}
    >
      {children}
    </span>
  );
}

const chipTones = {
  emerald: 'bg-[#d1fae5] text-[#047857]',
  amber: 'bg-[#fef3c7] text-[#b45309]',
  rose: 'bg-[#ffe4e6] text-[#be123c]',
  neutral: 'bg-[#f1f5f9] text-[#334155]',
  indigo: 'bg-[#e0e7ff] text-[#4338ca]',
  sky: 'bg-[#e0f2fe] text-[#0369a1]',
  violet: 'bg-[#ede9fe] text-[#6d28d9]',
} as const;

export function Chip({ tone, children, icon }: { tone: keyof typeof chipTones; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold', chipTones[tone])}>
      {icon ?? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Soft lavender inner panel inside a card. */
export function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60', className)}>{children}</div>;
}

/** Loading shimmer for a card. */
export function CardShimmer({ lines = 3 }: { lines?: number }) {
  return (
    <SCard>
      <div role="status" aria-label="Loading" className="space-y-3">
        <div className="h-5 w-48 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className="h-14 animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
        ))}
      </div>
    </SCard>
  );
}
