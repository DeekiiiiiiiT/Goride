/**
 * Log-expense step screens, Cockpit look (Stitch P2: log_expense_quick_refuel_selector,
 * toll_scan_receipt, toll_review_details, receipt_details_maintenance_or_other, fuel steps).
 * Display only: every value and handler comes from the screen that uses them.
 */
import React from 'react';
import { ArrowLeft, CalendarDays, Car, ChevronDown, Clock } from 'lucide-react';
import { format, isValid } from 'date-fns';

/** Back (48px) on the left, "Step n of m" on the right, big title under them. */
export function StepHeader({
  title,
  step,
  onBack,
  children,
}: {
  title: string;
  step?: string;
  onBack?: () => void;
  /** Chips under the title (category, car). */
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-5">
      <div className="flex min-h-12 items-center justify-between gap-3">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        ) : (
          <span />
        )}
        {step ? (
          <span className="inline-flex min-h-9 items-center rounded-full border border-[var(--ck-raised-border)] px-4 text-[14px] ck-accent">
            {step}
          </span>
        ) : null}
      </div>
      <h1 className="ck-head mt-4 text-[30px] font-bold leading-tight ck-text">{title}</h1>
      {children ? <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}

/** "Toyota Roomy 2019 · 5179KZ" (only what we know; nothing when neither is known). */
export function VehicleChip({ name, plate }: { name?: string; plate?: string }) {
  const text = [name, plate].filter(Boolean).join(' · ');
  if (!text) return null;
  return (
    <span className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-3.5 text-[14px] ck-text">
      <Car className="h-4 w-4 shrink-0 ck-accent" aria-hidden />
      <span className="truncate">{text}</span>
    </span>
  );
}

export const CK_INPUT =
  'h-14 w-full rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 text-[16px] ck-text placeholder:text-[var(--ck-helper)] focus:border-[var(--ck-mint)] focus:outline-none';

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="block text-[14px] font-medium ck-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function openPicker(e: React.MouseEvent<HTMLInputElement>) {
  try {
    (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
  } catch {
    /* some browsers refuse outside a user gesture; the native control still works */
  }
}

/** Date row: "Friday 18 December 2026" with the phone's own date picker under it. */
export function DateField({ id, label = 'Date', value, onChange }: { id: string; label?: string; value: Date; onChange: (d: Date) => void }) {
  const ok = isValid(value);
  return (
    <Field label={label} htmlFor={id}>
      <div className="relative">
        <div className={`${CK_INPUT} pointer-events-none flex items-center gap-3`} aria-hidden>
          <CalendarDays className="h-5 w-5 shrink-0 ck-accent" />
          <span className="min-w-0 flex-1 truncate">{ok ? format(value, 'EEEE d MMMM yyyy') : 'Pick a date'}</span>
          <ChevronDown className="h-5 w-5 shrink-0 ck-muted" />
        </div>
        <input
          id={id}
          type="date"
          value={ok ? format(value, 'yyyy-MM-dd') : ''}
          onClick={openPicker}
          onChange={(e) => {
            const [y, m, d] = e.target.value.split('-').map(Number);
            if (y && m && d) onChange(new Date(y, m - 1, d));
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </Field>
  );
}

/** Time row: "10:24 AM" with the phone's own time picker under it. `value` is "HH:mm". */
export function TimeField({ id, label = 'Time', value, onChange }: { id: string; label?: string; value: string; onChange: (v: string) => void }) {
  const [h, m] = String(value || '').split(':').map(Number);
  const shown =
    Number.isFinite(h) && Number.isFinite(m)
      ? new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      : 'Pick a time';
  return (
    <Field label={label} htmlFor={id}>
      <div className="relative">
        <div className={`${CK_INPUT} pointer-events-none flex items-center gap-3`} aria-hidden>
          <Clock className="h-5 w-5 shrink-0 ck-accent" />
          <span className="min-w-0 flex-1 truncate">{shown}</span>
          <ChevronDown className="h-5 w-5 shrink-0 ck-muted" />
        </div>
        <input
          id={id}
          type="time"
          value={value}
          onClick={openPicker}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </Field>
  );
}

/** "Amount (J$)" card: the big read-out on the left, a small source chip on the right. */
export function AmountCard({
  value,
  source,
  testId,
  children,
}: {
  /** Formatted amount, or null when there is none yet. */
  value: string | null;
  /** e.g. "From receipt"; shown as a chip. */
  source?: string;
  testId?: string;
  /** Replaces the read-out (e.g. a typed box for independent drivers, or a waiting line). */
  children?: React.ReactNode;
}) {
  return (
    <div className="ck-glass p-5" data-testid={testId}>
      <p className="text-[14px] ck-muted">Amount (J$)</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {children ?? (
            <p className={`ck-num ${value ? 'text-[32px] font-extrabold leading-10 ck-text' : 'text-[18px] ck-muted'}`}>
              {value ?? 'From the receipt'}
            </p>
          )}
        </div>
        {source ? (
          <span className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-[color-mix(in_srgb,var(--ck-mint)_45%,transparent)] bg-[var(--ck-chip-active-bg)] px-3.5 text-[14px] ck-accent">
            {source}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Red-text bordered button: leaves the log without saving (never looks like a link). */
export function CancelButton({ label = 'Cancel', onClick, disabled }: { label?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="ck-btn ck-btn-secondary w-full !text-[var(--ck-danger)]">
      {label}
    </button>
  );
}
