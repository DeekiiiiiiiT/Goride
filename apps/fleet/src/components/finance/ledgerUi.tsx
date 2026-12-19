/**
 * Ledgers — pieces shared by the Fuel and Statement summary tabs (same look as the Trips tab).
 */
import React from 'react';
import { AlertCircle, RotateCw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { cx, r } from '../reports/reportsUi';
import { fieldClass } from '../reports/Overlay';

/** Ledgers money: J$ with two decimals (lives in ledgerMoney.ts so plain unit tests can use it). */
export { jmd } from './ledgerMoney';

export function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
  valueClass,
}: {
  icon: React.ReactNode;
  tone: string;
  label: string;
  value: React.ReactNode;
  sub: React.ReactNode;
  valueClass?: string;
}) {
  return (
    <div className={cx(r.card, 'p-4 sm:p-5 min-w-0')}>
      <div className="flex items-center gap-3">
        <span className={cx('inline-flex items-center justify-center w-10 h-10 rounded-full shrink-0', tone)}>{icon}</span>
        <span className={cx(r.label, r.muted)}>{label}</span>
      </div>
      <p className={cx(r.cardNumber, 'mt-4 truncate', valueClass || r.text)}>{value}</p>
      <p className={cx(r.small, r.muted, 'mt-1')}>{sub}</p>
    </div>
  );
}

export function SelectBox({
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
    <select
      aria-label={label}
      className={cx(fieldClass.replace('w-full ', ''), 'w-auto min-w-[150px] pr-8')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
}

/** Pill switch inside a soft track (Fill-ups / Fuel expenses, Whole fleet / One driver, platforms). */
export function PillSwitch<T extends string>({
  label,
  value,
  options,
  onChange,
  fullOnPhone,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  /** Phones: stretch across the screen with equal parts. */
  fullOnPhone?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx(
        'inline-flex flex-wrap gap-1 rounded-full p-1 max-lg:border max-lg:border-[#eef0f6] max-lg:bg-white lg:bg-[#eaedff] dark:bg-[#1f1f2a] dark:max-lg:border-slate-800',
        fullOnPhone && 'max-lg:flex max-lg:w-full max-lg:flex-nowrap max-lg:[&>button]:flex-1',
      )}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const i = options.findIndex((x) => x.value === value);
              const next = options[(i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length];
              onChange(next.value);
              const list = e.currentTarget.parentElement;
              window.requestAnimationFrame(() => (list?.querySelector('[aria-selected="true"]') as HTMLElement | null)?.focus());
            }}
            className={cx(
              'min-h-[44px] lg:min-h-[40px] px-4 rounded-full text-[14px] transition-colors',
              on
                ? 'font-semibold max-lg:bg-gradient-to-r max-lg:from-[#4f46e5] max-lg:to-[#0ea5e9] max-lg:text-white max-lg:shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] lg:bg-[#ffffff] lg:text-[#131b2e] lg:shadow-[0_1px_2px_rgba(19,27,46,0.08),0_4px_12px_rgba(19,27,46,0.06)] dark:lg:bg-[#16161f] dark:lg:text-[#f8fafc]'
                : 'text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa] dark:hover:text-[#f8fafc]',
            )}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className={r.h3}>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Lines({
  rows,
}: {
  rows: Array<{ label: string; value: React.ReactNode; strong?: boolean; className?: string; sub?: React.ReactNode } | null | false>;
}) {
  return (
    <dl className="divide-y divide-[#c7c4d8]/60 dark:divide-[#2a2a35] border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
      {rows.filter(Boolean).map((row) => {
        const x = row as { label: string; value: React.ReactNode; strong?: boolean; className?: string; sub?: React.ReactNode };
        return (
          <div key={x.label} className="flex items-start justify-between gap-4 py-3">
            <dt className={cx(r.body, x.strong ? 'font-semibold' : r.muted)}>{x.label}</dt>
            <dd className={cx(r.body, 'text-right tabular-nums', x.strong && 'font-semibold', x.className)}>
              {x.value}
              {x.sub ? <span className={cx('block', r.small, r.muted, 'font-normal')}>{x.sub}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function ErrorBox({ title, error, onRetry }: { title: string; error?: unknown; onRetry: () => void }) {
  return (
    <div
      className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] p-5 flex flex-wrap items-center gap-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]"
      role="alert"
    >
      <AlertCircle className="w-5 h-5 text-[#ba1a1a] dark:text-[#ffb4ab]" aria-hidden="true" />
      <div className="flex-1 min-w-[200px]">
        <p className={cx(r.label, r.red)}>{title}</p>
        <p className={cx(r.small, r.muted, 'mt-1')}>
          {error instanceof Error && error.message ? `${error.message}. ` : ''}Nothing was changed.
        </p>
      </div>
      <button type="button" className={r.btn} onClick={onRetry}>
        <RotateCw className="w-4 h-4" /> Try again
      </button>
    </div>
  );
}

export function Shimmer({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={cx(r.skeleton, 'h-12 w-full')} />
      ))}
    </div>
  );
}

export function Paging({
  page,
  pageSize,
  total,
  noun,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  noun: string;
  onPage: (p: number) => void;
  onPageSize?: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-4 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
      <p className={cx(r.small, r.muted)}>
        Showing {from.toLocaleString('en-US')}–{Math.min(total, (page + 1) * pageSize).toLocaleString('en-US')} of{' '}
        {total.toLocaleString('en-US')} {noun}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSize ? (
          <>
            <span className={cx(r.small, r.muted)}>Rows</span>
            <select aria-label="Rows per page" className={cx(fieldClass.replace('w-full ', ''), 'w-auto')} value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <button type="button" className={r.btn} disabled={page === 0} onClick={() => onPage(page - 1)}>
          ‹ Previous
        </button>
        <span className={cx(r.small, 'px-1')}>
          Page {page + 1} of {pages}
        </span>
        <button type="button" className={r.btn} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
          Next ›
        </button>
      </div>
    </div>
  );
}

/** "AC" for "Andre Clarke". */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Title-case names typed in capitals ("KENNY GREGORY RATTRAY" → "Kenny Gregory Rattray"). */
export function niceName(name: string | undefined | null): string {
  const n = String(name || '').trim();
  if (!n) return '';
  if (n !== n.toUpperCase()) return n;
  return n.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

export function Person({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#e2dfff] text-[#4f46e5] text-[12px] font-semibold shrink-0 dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
        {initialsOf(name)}
      </span>
      <span className="font-medium truncate">{name}</span>
    </span>
  );
}

export interface DriverOption {
  id: string;
  name: string;
}
export interface VehicleOption {
  id: string;
  plate: string;
  label?: string;
  currentDriverId?: string;
}

/** Drivers and cars for every Ledgers tab. Own cache keys: other screens store other shapes under ['drivers','options']. */
export function useLedgerPeople(): { drivers: DriverOption[]; vehicles: VehicleOption[] } {
  const { data: drivers = [] } = useQuery({
    queryKey: ['drivers', 'ledger-people'],
    queryFn: async () => {
      const rows = await api.getDrivers();
      return rows
        .map((d: { id: string; name?: string; driverName?: string }) => ({
          id: d.id,
          name: niceName(d.name || d.driverName) || 'Unknown',
        }))
        .sort((a: DriverOption, b: DriverOption) => a.name.localeCompare(b.name));
    },
    staleTime: 60_000,
  });
  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles', 'ledger-people'],
    queryFn: async () => {
      const rows = await api.getVehicles();
      return rows.map(
        (v: { id: string; plateNumber?: string; licensePlate?: string; make?: string; model?: string; year?: string | number; currentDriverId?: string }) => ({
          id: v.id,
          plate: v.plateNumber || v.licensePlate || v.id,
          label: [v.make, v.model, v.year].filter(Boolean).join(' ') || undefined,
          currentDriverId: v.currentDriverId || undefined,
        }),
      );
    },
    staleTime: 60_000,
  });
  return { drivers: drivers as DriverOption[], vehicles: vehicles as VehicleOption[] };
}

/** "Mon 30 Nov" from 2026-11-30. */
export function dayLabel(ymd: string): string {
  const d = new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(ymd);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

/** Radio card (Export dialogs). */
export function Choice({
  on,
  title,
  sub,
  onClick,
}: {
  on: boolean;
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cx(
        'w-full flex items-start gap-3 text-left rounded-2xl border p-4 transition-colors',
        on
          ? 'border-[#4f46e5] bg-[#f2f3ff] dark:border-[#818cf8] dark:bg-[#1e1b4b]/50'
          : 'border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f2f3ff] dark:border-[#2a2a35] dark:bg-[#16161f]',
      )}
    >
      <span
        className={cx(
          'mt-0.5 w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center',
          on ? 'border-[#4f46e5] dark:border-[#818cf8]' : 'border-[#c7c4d8] dark:border-[#2a2a35]',
        )}
      >
        {on ? <span className="w-2.5 h-2.5 rounded-full bg-[#4f46e5] dark:bg-[#818cf8]" /> : null}
      </span>
      <span>
        <span className={cx(r.label, 'block')}>{title}</span>
        <span className={cx(r.small, r.muted, 'block mt-0.5')}>{sub}</span>
      </span>
    </button>
  );
}
