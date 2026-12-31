/** The shared look of Rentals: every rental is a boarding pass. Look only, no data here. */
import React, { useEffect, useId, useRef, useState } from 'react';
import { AlarmClock, Ban, CalendarCheck, CalendarX, CarFront, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleX, ClipboardCheck, ImageOff, Loader2, Minus, Phone, Plus, ShieldCheck, TriangleAlert, Wrench, X, type LucideIcon } from 'lucide-react';
import { vehiclePictureSrc } from '@roam/roam-shared';
import type { RentalCar, RentalCheck, RentalFail, RentalRow } from '../../services/rentalsService';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { btn, headingFont } from '../settings/settingsLook';
import { FailStrip, inputCls, labelCls } from '../money/moneyLook';
import { addDays, atTime, clockText, dayOf, dayText, minorOf, monthText, plural, shownStatus, STATUS_NAME, timeText, today, typedOf, type ShownStatus } from './rentalTime';

export { btn, headingFont, inputCls, labelCls };
export const cardCls = 'rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6';
export const titleCls = 'text-[18px] font-bold leading-6 text-[#0b1026] md:text-[20px] md:leading-7';
export const roundBtn = 'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#e2e6f0] bg-white text-[#0b1026] hover:bg-[#f5f6fe] focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-40 md:h-11 md:w-11';
export const smallBtn = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[14px] font-semibold text-[#0b1026] hover:bg-[#f8f9fe] disabled:opacity-50 md:min-h-11';

/** A saved photo. On a weak signal a picture can drop: it is asked for again until it comes, and says so meanwhile. */
export function SavedPhoto({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  const [tries, setTries] = useState(0);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!bad) return;
    const t = window.setTimeout(() => { setBad(false); setTries((n) => n + 1); }, Math.min(15_000, 1000 * 2 ** tries));
    return () => window.clearTimeout(t);
  }, [bad, tries]);
  if (bad || !src) return <span role="img" aria-label={`${alt || 'Photo'} is loading`} className={cn('flex flex-col items-center justify-center gap-1 bg-[#eef0fb] text-[13px] font-semibold text-[#475569]', className)}><ImageOff className="h-5 w-5" aria-hidden />{tries > 1 ? 'Weak signal' : null}</span>;
  return <img key={tries} src={src} alt={alt} loading="lazy" onError={() => setBad(true)} className={className} />;
}

export function Card({ className, title, right, children, ...rest }: Omit<React.HTMLAttributes<HTMLElement>, 'title'> & { title?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section {...rest} className={cn(cardCls, className)}>
      {title ? (
        <div className="mb-4 flex min-h-7 items-center justify-between gap-3">
          <h2 className={titleCls} style={headingFont}>{title}</h2>
          {right}
        </div>
      ) : null}
      {children}
    </section>
  );
}

// ── Chips ────────────────────────────────────────────────────────────────────────────────────────
const TONES = {
  indigo: 'bg-[#e0e7ff] text-[#3730a3]', emerald: 'bg-[#d1fae5] text-[#065f46]', rose: 'bg-[#ffe4e6] text-[#9f1239]', sky: 'bg-[#e0f2fe] text-[#075985]',
  slate: 'bg-[#eef1f6] text-[#334155]', amber: 'bg-[#fef3c7] text-[#92400e]', violet: 'bg-[#ede9fe] text-[#5b21b6]',
} as const;
export type RTone = keyof typeof TONES;
export function Tag({ tone, icon: Icon, children, className }: { tone: RTone; icon?: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold leading-[18px]', TONES[tone], className)}>
      {Icon ? <Icon className="h-[15px] w-[15px] shrink-0" aria-hidden /> : null}
      {children}
    </span>
  );
}
export type Shown = ShownStatus | 'shop' | 'off_road' | 'free';
export const LOOK: Record<Shown, { tone: RTone; icon: LucideIcon; name: string }> = {
  booked: { tone: 'indigo', icon: CalendarCheck, name: STATUS_NAME.booked },
  out: { tone: 'emerald', icon: CarFront, name: STATUS_NAME.out },
  overdue: { tone: 'rose', icon: AlarmClock, name: STATUS_NAME.overdue },
  returned: { tone: 'sky', icon: ClipboardCheck, name: STATUS_NAME.returned },
  closed: { tone: 'slate', icon: CheckCircle2, name: STATUS_NAME.closed },
  cancelled: { tone: 'slate', icon: CircleX, name: STATUS_NAME.cancelled },
  no_show: { tone: 'slate', icon: CalendarX, name: STATUS_NAME.no_show },
  shop: { tone: 'amber', icon: Wrench, name: 'In the shop' },
  off_road: { tone: 'violet', icon: Ban, name: 'Off the road' },
  free: { tone: 'emerald', icon: Check, name: 'Free' },
};
export function StatusChip({ status, className }: { status: Shown; className?: string }) {
  const l = LOOK[status];
  return <Tag tone={l.tone} icon={l.icon} className={cn('shrink-0 whitespace-nowrap', className)}>{l.name}</Tag>;
}
export const rowStatus = (r: Pick<RentalRow, 'status' | 'overdue'>) => shownStatus(r);

export function Plate({ children, className }: { children: React.ReactNode; className?: string }) {
  return children ? <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#cfd5e6] bg-white px-2 py-0.5 text-[13px] font-bold leading-5 tracking-wide text-[#0b1026]', className)}>{children}</span> : null;
}

export function CarPicture({ car, className, big }: { car: Pick<RentalCar, 'image' | 'name'>; className?: string; big?: boolean }) {
  const [bad, setBad] = useState(false);
  const src = !bad && car.image ? (/^https?:/.test(car.image) && !car.image.includes('/vehicle') ? { src: car.image, srcSet: '' } : vehiclePictureSrc(car.image, big ? 'detail' : 'card')) : null;
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#f1f3fb] text-[#475569]', className ?? 'h-12 w-12')}>
      {src ? <img src={src.src} srcSet={src.srcSet || undefined} alt="" loading="lazy" onError={() => setBad(true)} className="h-full w-full object-contain" /> : <CarFront className={big ? 'h-9 w-9' : 'h-6 w-6'} aria-hidden />}
    </span>
  );
}

export function Initials({ children, className }: { children: string; className?: string }) {
  return <span aria-hidden className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[15px] font-bold text-[#3730a3]', className)}>{children}</span>;
}

// ── The boarding pass ────────────────────────────────────────────────────────────────────────────
export function OutAndBack({ startAt, dueAt, days, className }: { startAt: string; dueAt: string; days?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-[1fr_auto_1fr] items-center gap-2', className)}>
      <div className="min-w-0">
        <div className="text-[13px] text-[#64748b]">Out</div>
        <div className="text-[16px] font-bold leading-6 text-[#0b1026]">{dayText(startAt)}</div>
        <div className="text-[13px] text-[#475569]">{timeText(startAt)}</div>
      </div>
      <div className="flex min-w-[64px] flex-col items-center text-[13px] font-semibold text-[#4338ca]">
        {days ? plural(days, 'day') : ' '}
        <span aria-hidden className="mt-0.5 flex w-full items-center gap-1 text-[#4f46e5]">
          <i className="h-0 flex-1 border-t-2 border-dotted border-[#c7cdf0]" />
          <CarFront className="h-4 w-4" />
          <i className="h-0 flex-1 border-t-2 border-dotted border-[#c7cdf0]" />
        </span>
      </div>
      <div className="min-w-0 text-right">
        <div className="text-[13px] text-[#64748b]">Back</div>
        <div className="text-[16px] font-bold leading-6 text-[#0b1026]">{dayText(dueAt)}</div>
        <div className="text-[13px] text-[#475569]">{timeText(dueAt)}</div>
      </div>
    </div>
  );
}
/** The torn line of a ticket. */
export const Tear = () => (
  <div aria-hidden className="relative my-1 h-5">
    <i className="absolute -left-[34px] top-0 h-5 w-5 rounded-full border border-[#e6e9f5] bg-[#f3f4fc]" />
    <i className="absolute -right-[34px] top-0 h-5 w-5 rounded-full border border-[#e6e9f5] bg-[#f3f4fc]" />
    <i className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-[#d9deef]" />
  </div>
);

export function Pass({ car, chip, startAt, dueAt, days, children, className, slim }: { car: Pick<RentalCar, 'plate' | 'name' | 'year' | 'image'> | null; chip?: React.ReactNode; startAt?: string | null; dueAt?: string | null; days?: number; children?: React.ReactNode; className?: string; /** One wide strip, for the top of the rental page on a big screen. */ slim?: boolean }) {
  const top = (
    <div className={cn('bg-gradient-to-br from-[#4f46e5] to-[#0284c7] px-6 py-4 text-white', slim && 'flex min-w-[280px] items-center gap-4')}>
      {slim && car ? <CarPicture car={car} className="h-16 w-20 bg-white/90" /> : null}
      <div className="min-w-0 flex-1">
        <div className="flex min-h-8 items-center justify-between gap-2">
          {car ? <Plate className="border-transparent">{car.plate}</Plate> : <span className="text-[14px] font-semibold text-white/90">Your booking</span>}
          {chip}
        </div>
        <div className="mt-1.5 text-[19px] font-bold leading-6" style={headingFont}>{car ? `${car.name} ${car.year ?? ''}`.trim() : 'Pick the dates'}</div>
      </div>
    </div>
  );
  if (slim) {
    return (
      <section className={cn('flex overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.3)]', className)}>
        {top}
        {startAt && dueAt ? <OutAndBack startAt={startAt} dueAt={dueAt} days={days} className="min-w-[330px] flex-[1.3] border-r-2 border-dashed border-[#d9deef] px-6 py-4" /> : null}
        <div className="flex min-w-0 flex-1 items-center gap-4 px-6 py-4">{children}</div>
      </section>
    );
  }
  return (
    <section className={cn('overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.3)]', className)}>
      {top}
      <div className="px-6 pb-5 pt-4">
        {startAt && dueAt ? <OutAndBack startAt={startAt} dueAt={dueAt} days={days} /> : <p className="py-2 text-[14px] text-[#64748b]">Out and back show here.</p>}
        {children ? <><Tear />{children}</> : null}
      </div>
    </section>
  );
}

// ── Forms ────────────────────────────────────────────────────────────────────────────────────────
type FieldProps = { label: string; hint?: React.ReactNode; error?: string | null; className?: string };
/** One field with its label. `children` gets the id and the parts a screen reader needs. */
export function Field({ label, hint, error, className, children }: FieldProps & { children: (a: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className={cn(labelCls, 'mb-1.5')}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-h` : undefined })}
      {error ? <p id={`${id}-h`} role="alert" className="mt-1.5 text-[13px] font-semibold text-[#be123c]">{error}</p> : hint ? <p id={`${id}-h`} className="mt-1.5 text-[13px] text-[#64748b]">{hint}</p> : null}
    </div>
  );
}
const bad = 'border-[#e11d48] focus:border-[#e11d48]';
export function TextField({ label, hint, error, className, value, onChange, rows, ...rest }: FieldProps & { value: string; onChange: (v: string) => void; rows?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'className'>) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(a) => rows
        ? <textarea {...a} rows={rows} value={value} maxLength={rest.maxLength} placeholder={rest.placeholder} disabled={rest.disabled} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, '!h-auto min-h-[96px] py-3 !text-[16px] leading-6', error && bad)} />
        : <input {...a} type="text" {...rest} value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, '!text-[16px] disabled:bg-[#f5f6fa] disabled:text-[#64748b]', error && bad)} />}
    </Field>
  );
}
/** An amount in J$. Holds what was typed; read it with `minorOf`. */
export function MoneyField({ label, hint, error, className, value, onChange, disabled, unit, autoFocus }: FieldProps & { value: string; onChange: (v: string) => void; disabled?: boolean; unit?: string; autoFocus?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error ?? (value.trim() && minorOf(value) === null ? 'Type an amount, like 5,000' : null)} className={className}>
      {(a) => (
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[16px] font-semibold text-[#475569]">J$</span>
          <input {...a} autoFocus={autoFocus} inputMode="decimal" autoComplete="off" disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => { const m = minorOf(value); if (m !== null) onChange(typedOf(m)); }}
            className={cn(inputCls, 'pl-11 !text-[16px] font-semibold tabular-nums disabled:bg-[#f5f6fa]', unit && 'pr-20', (error || (value.trim() && minorOf(value) === null)) && bad)} />
          {unit ? <span aria-hidden className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[14px] text-[#64748b]">{unit}</span> : null}
        </div>
      )}
    </Field>
  );
}
/** Big choice cards. One picked. */
export function Choices<T extends string>({ label, value, onChange, items, columns = 2, disabled, hideLabel, big }: { label: string; value: T | null; onChange: (v: T) => void; items: Array<{ id: T; name: string; icon?: LucideIcon; help?: string; /** The circle's colours on a big row. */ look?: string }>; columns?: 1 | 2 | 3; disabled?: boolean; hideLabel?: boolean; /** Tall rows with the picture in a coloured circle. */ big?: boolean }) {
  const id = useId();
  // Three across a phone is narrow: the picture goes above the word and the tick in the corner.
  const tight = columns === 3;
  return (
    <div role="radiogroup" aria-labelledby={id}>
      <div id={id} className={hideLabel ? 'sr-only' : cn(labelCls, 'mb-1.5')}>{label}</div>
      <div className={cn('grid gap-2.5', columns === 3 ? 'grid-cols-3' : columns === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
        {items.map(({ id: k, name, icon: Icon, help, look }) => {
          const on = k === value;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(k)}
              className={cn('relative flex min-h-[52px] items-center gap-2.5 rounded-[14px] border-[1.5px] px-3.5 py-2 text-left text-[15px] font-semibold transition focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50',
                on ? 'border-[#4f46e5] bg-[#eef0ff] text-[#3730a3]' : 'border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe]', tight && 'max-md:min-h-[68px] max-md:flex-col max-md:justify-center max-md:gap-1 max-md:px-1.5 max-md:text-center max-md:text-[13px] max-md:leading-4', big && 'min-h-[76px] gap-4 rounded-[20px] px-4 text-[17px]')}>
              {Icon ? big ? <span aria-hidden className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-full', look)}><Icon className="h-6 w-6" /></span> : <Icon className="h-5 w-5 shrink-0" aria-hidden /> : null}
              <span className={cn('min-w-0 flex-1', tight && 'max-md:flex-none')}>{name}{help ? <span className="block text-[13px] font-normal text-[#475569]">{help}</span> : null}</span>
              {on ? <CheckCircle2 className={cn('h-5 w-5 shrink-0 text-[#4f46e5]', tight && 'max-md:absolute max-md:right-1.5 max-md:top-1.5 max-md:h-4 max-md:w-4')} aria-hidden /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
/** Small answers to "Why", which fill the box below them. */
export function ReasonField({ label = 'Why', value, onChange, picks, error, needed = true }: { label?: string; value: string; onChange: (v: string) => void; picks: string[]; error?: string | null; needed?: boolean }) {
  return (
    <div>
      <TextField label={needed ? label : `${label} (optional)`} value={value} onChange={onChange} maxLength={300} error={error} />
      <div className="mt-2.5 flex flex-wrap gap-2">
        {picks.map((p) => (
          <button key={p} type="button" aria-pressed={value === p} onClick={() => onChange(value === p ? '' : p)}
            className={cn('min-h-12 rounded-full border px-4 text-[14px] font-semibold md:min-h-11', value === p ? 'border-[#4f46e5] bg-[#e0e7ff] text-[#3730a3]' : 'border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f8f9fe]')}>
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Stepper({ label, value, onChange, min, max, step = 1, show, hideLabel, className }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; show: (n: number) => string; hideLabel?: boolean; className?: string }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <div role="group" aria-label={label} className={cn('flex items-center justify-between gap-3', className)}>
      {hideLabel ? null : <span className="min-w-0 text-[15px] font-semibold text-[#0b1026]">{label}</span>}
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label={`Less: ${label}`} className={roundBtn} disabled={value <= min} onClick={() => set(value - step)}><Minus className="h-5 w-5" aria-hidden /></button>
        <output aria-live="polite" className="min-w-[88px] text-center text-[15px] font-bold tabular-nums text-[#0b1026]">{show(value)}</output>
        <button type="button" aria-label={`More: ${label}`} className={roundBtn} disabled={value >= max} onClick={() => set(value + step)}><Plus className="h-5 w-5" aria-hidden /></button>
      </div>
    </div>
  );
}

/** A month, Monday first. Shades from `from` to `to`; days before `min` can't be picked. */
export function Month({ from, to, min, max, onPick, dot }: { from?: string | null; to?: string | null; min?: string; max?: string; onPick: (day: string) => void; /** Ringed: the day it was before. */ dot?: string }) {
  const [shown, setShown] = useState(() => (to ?? from ?? today()).slice(0, 7));
  const box = useRef<HTMLDivElement>(null);
  const first = `${shown}-01`;
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(+shown.slice(0, 4), +shown.slice(5), 0)).getUTCDate();
  const move = (n: number) => setShown(new Date(Date.UTC(+shown.slice(0, 4), +shown.slice(5) - 1 + n, 1)).toISOString().slice(0, 7));
  const tabDay = [to, from, today()].find((d) => d?.startsWith(shown)) ?? first;
  const keys = (e: React.KeyboardEvent, day: string) => {
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!n) return;
    e.preventDefault();
    const next = addDays(day, n);
    setShown(next.slice(0, 7));
    requestAnimationFrame(() => box.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
  };
  return (
    <div ref={box}>
      <div className="mb-2 flex items-center justify-between">
        <span aria-live="polite" className="text-[16px] font-bold text-[#0b1026]" style={headingFont}>{monthText(first)}</span>
        <span className="flex gap-1">
          <button type="button" aria-label="Month before" className={roundBtn} onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
          <button type="button" aria-label="Next month" className={roundBtn} onClick={() => move(1)}><ChevronRight className="h-5 w-5" aria-hidden /></button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="pb-1 text-[12px] font-semibold text-[#64748b]">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${shown}-${String(i + 1).padStart(2, '0')}`;
          const off = Boolean((min && day < min) || (max && day > max));
          const end = day === from || day === to;
          const inside = Boolean(from && to && day > from && day < to);
          return (
            <span key={day} className={cn('py-0.5', (inside || (end && from && to && from !== to)) && 'bg-[#e8eaff]', day === from && 'rounded-l-full', day === to && 'rounded-r-full', inside && lead + i && (lead + i) % 7 === 0 && 'rounded-l-full', inside && (lead + i) % 7 === 6 && 'rounded-r-full')}>
              <button type="button" data-day={day} disabled={off} aria-label={dayText(day)} aria-pressed={end} aria-current={day === today() ? 'date' : undefined} tabIndex={day === tabDay ? 0 : -1} onKeyDown={(e) => keys(e, day)} onClick={() => onPick(day)}
                className={cn('mx-auto flex h-11 w-11 items-center justify-center rounded-full text-[15px] font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-indigo-600 max-[380px]:h-10 max-[380px]:w-10',
                  end ? 'bg-gradient-to-br from-[#4f46e5] to-[#0284c7] text-white' : off ? 'text-[#a3adbd]' : 'text-[#0b1026] hover:bg-[#dfe3ff]', !end && day === dot && 'ring-2 ring-[#4f46e5]', !end && day === today() && day !== dot && 'ring-1 ring-[#94a3b8]')}>
                {i + 1}
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}
/** A time in half hours. */
export function TimeStep({ label, at, onChange }: { label: string; at: string; onChange: (at: string) => void }) {
  const day = dayOf(at), m = Math.round((Date.parse(at) - Date.parse(atTime(day, 0))) / 60_000);
  return (
    <Stepper label={label} value={m} min={0} max={1439} step={30} show={clockText}
      onChange={(n) => onChange(atTime(day, n === 1439 ? 1410 : n - (n % 30 && n > m ? n % 30 : 0) + (n % 30 && n < m ? 30 - (n % 30) : 0)))} />
  );
}
/** A date and a time in one small form: used in pop-ups. */
export function WhenField({ label, value, onChange, error, min }: { label: string; value: string; onChange: (at: string) => void; error?: string | null; min?: string }) {
  const m = Math.round((Date.parse(value) - Date.parse(atTime(dayOf(value), 0))) / 60_000);
  const clock = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return (
    <Field label={label} error={error}>
      {(a) => (
        <div className="grid grid-cols-[1.35fr_1fr] gap-2">
          <input {...a} type="date" min={min} value={dayOf(value)} onChange={(e) => e.target.value && onChange(atTime(e.target.value, m))} className={cn(inputCls, '!px-3 !text-[16px]', error && bad)} />
          <input type="time" aria-label={`${label}, time`} value={clock} onChange={(e) => { const [h, n] = e.target.value.split(':').map(Number); if (Number.isFinite(h) && Number.isFinite(n)) onChange(atTime(dayOf(value), h! * 60 + n!)); }} className={cn(inputCls, '!px-3 !text-[16px]')} />
        </div>
      )}
    </Field>
  );
}

// ── Notices ──────────────────────────────────────────────────────────────────────────────────────
export function Note({ tone, icon: Icon, children, role }: { tone: RTone; icon?: LucideIcon; children: React.ReactNode; role?: 'status' | 'alert' }) {
  return <div role={role} className={cn('flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[14px] font-medium leading-5', TONES[tone])}>{Icon ? <Icon className="mt-px h-[18px] w-[18px] shrink-0" aria-hidden /> : null}<div className="min-w-0 flex-1">{children}</div></div>;
}
export function Checks({ list, className }: { list: RentalCheck[]; className?: string }) {
  if (!list.length) return null;
  return (
    <ul className={cn('space-y-2', className)}>
      {list.map((c, i) => (
        <li key={`${c.code}${i}`}>
          <Note tone={c.level === 'stop' ? 'rose' : 'amber'} icon={c.level === 'stop' ? CircleX : TriangleAlert}>
            <strong className="font-bold">{c.title}</strong>{c.who ? ` · ${c.who}` : ''}<span className="block font-normal">{c.say}</span>
          </Note>
        </li>
      ))}
    </ul>
  );
}
export const DepositLine = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 text-[14px] font-semibold text-[#5b21b6]"><span className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />{children}</span>{right ? <span className="tabular-nums">{right}</span> : null}</div>
);
export function Row({ label, children, big, tone }: { label: React.ReactNode; children: React.ReactNode; big?: boolean; tone?: 'bad' | 'good' }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 text-[15px]', big && 'font-bold text-[#0b1026]')}>
      <span className={cn('min-w-0', !big && 'text-[#475569]')}>{label}</span>
      <span className={cn('shrink-0 text-right font-semibold tabular-nums', big && 'text-[22px] leading-8', tone === 'bad' ? 'text-[#be123c]' : tone === 'good' ? 'text-[#047857]' : 'text-[#0b1026]')}>{children}</span>
    </div>
  );
}
export function Problem({ fail, onRetry }: { fail: RentalFail | null; onRetry?: () => void }) {
  return fail ? <FailStrip onRetry={fail.code === 'net' || fail.code === 'fault' ? onRetry : undefined}>{fail.message}</FailStrip> : null;
}
export const Busy = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Saving…</> : <>{children}</>);
export const CallButton = ({ phone, name }: { phone: string | null; name: string }) =>
  phone ? <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${name}`} className={cn(roundBtn, 'border-transparent bg-[#e0e7ff] text-[#3730a3] hover:bg-[#d3dafc]')}><Phone className="h-5 w-5" aria-hidden /></a> : null;

/** A pop-up: a sheet from the bottom on a phone, a centred card elsewhere. Its buttons stay in view while the middle scrolls. */
export function RSheet({ open = true, onClose, title, icon: Icon, tone = 'indigo', about, children, footer, busy, wide, side, full, testId }: {
  open?: boolean; onClose: () => void; title: string; icon?: LucideIcon; tone?: RTone; about?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; busy?: boolean; wide?: boolean; /** A full-height panel at the right on big screens. */ side?: boolean; /** The whole screen on a phone: a long form. */ full?: boolean; testId?: string;
}) {
  const phone = useIsMobile();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent hideCloseButton data-testid={testId} onOpenAutoFocus={(e) => { if (phone) { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); } }} tabIndex={-1}
        className={cn('!flex flex-col gap-0 overflow-hidden border-0 bg-white p-0 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] outline-none',
          phone ? '!bottom-0 !left-0 !top-auto !max-h-[92dvh] !w-full !max-w-full !translate-x-0 !translate-y-0 !rounded-b-none !rounded-t-[28px]' + (full ? ' !h-dvh !max-h-dvh !rounded-t-none pt-[var(--safe-t)]' : '')
            : side ? '!left-auto !right-0 !top-0 !h-dvh !max-h-dvh !w-[460px] !max-w-[460px] !translate-x-0 !translate-y-0 !rounded-l-[28px] !rounded-r-none'
              : cn('!max-h-[90dvh] rounded-[28px]', wide ? 'sm:!max-w-[880px]' : 'sm:!max-w-[500px]'))}>
        {phone && !full ? <span aria-hidden className="mx-auto mt-3 block h-1.5 w-10 shrink-0 rounded-full bg-[#d7dbe8]" /> : null}
        <div className="flex shrink-0 items-start gap-3 px-5 pb-3 pt-4 md:px-7 md:pt-6">
          {Icon ? <span aria-hidden className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full', TONES[tone])}><Icon className="h-5 w-5" /></span> : null}
          <div className="min-w-0 flex-1 self-center">
            <DialogTitle className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont}>{title}</DialogTitle>
            <DialogDescription className={cn('text-[14px] leading-5 text-[#475569]', !about && 'sr-only')}>{about ?? title}</DialogDescription>
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className={cn(roundBtn, 'border-transparent')}><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5 pt-1 md:px-7">{children}</div>
        {footer ? <div className={cn('flex shrink-0 gap-3 border-t border-[#eef0f6] bg-white px-5 py-4 md:px-7', phone ? 'pb-[max(16px,var(--safe-b))] [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-3' : 'justify-end')}>{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}
export const dangerBtn = cn(btn.danger, '!border-transparent !bg-[#be123c] !text-white hover:!bg-[#9f1239]');
