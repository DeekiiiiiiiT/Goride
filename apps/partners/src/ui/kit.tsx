import { forwardRef, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { count, initials, sign } from '../lib/format';
import { partIcon } from '../lib/partIcon';
import { photoUrl } from '../lib/photoUrl';
import type { Picture } from '../lib/types';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Icon({ name, className, fill, size }: { name: string; className?: string; fill?: boolean; size?: number }) {
  return <span aria-hidden="true" className={cx('icon', className)} style={{ fontSize: size ?? 20, ...(fill ? { fontVariationSettings: "'FILL' 1" } : {}) }}>{name}</span>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'primary' | 'secondary' | 'danger'; icon?: string; busy?: boolean };
export function Button({ look = 'secondary', icon, busy, children, className, disabled, type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={cx('btn', `btn-${look}`, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Spinner /> : icon ? <Icon name={icon} /> : null}<span>{children}</span>
    </button>
  );
}
/** Passes its ref on: a menu hangs from this button and needs to know where it is. */
export const RoundButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; look?: 'primary' | 'secondary' }>(function RoundButton({ icon, label, look = 'secondary', className, ...rest }, ref) {
  return <button ref={ref} type="button" aria-label={label} title={label} className={cx('btn btn-round', `btn-${look}`, className)} {...rest}><Icon name={icon} size={22} /></button>;
});
export const Spinner = () => <Icon name="progress_activity" className="[animation:spin_1s_linear_infinite]" />;

/** (i): the extra words live here, not on the screen. */
export function Tip({ children, label = 'More about this' }: { children: ReactNode; label?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label={label} className="relative inline-grid h-6 w-6 place-items-center rounded-full text-muted after:absolute after:-inset-3 after:content-[''] hover:text-primary"><Icon name="info" size={16} /></button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} collisionPadding={16} className="fade-in z-[80] max-w-[280px] rounded-xl border border-control bg-raised px-4 py-3 text-[13px] text-ink shadow-[var(--app-shadow-raised)]">{children}</Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Field({ label, tip, error, hint, required, children, className }: { label: string; tip?: ReactNode; error?: string | null; hint?: ReactNode; required?: boolean; className?: string; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex min-h-6 items-center gap-1.5 text-[13px] font-medium text-muted"><label htmlFor={id}>{label}{required ? ' *' : ''}</label>{tip ? <Tip label={`About ${label}`}>{tip}</Tip> : null}</div>
      {children({ id, ...(error ? { 'aria-invalid': true as const } : {}), ...(error || hint ? { 'aria-describedby': `${id}-m` } : {}) })}
      {error ? <p id={`${id}-m`} role="alert" className="flex items-start gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} className="mt-0.5" />{error}</p> : hint ? <p id={`${id}-m`} className="text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}
type FieldBits = { label: string; tip?: ReactNode; error?: string | null; hint?: ReactNode; wrapClass?: string };
export function TextField({ label, tip, error, hint, wrapClass, required, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & FieldBits) {
  return <Field {...{ label, tip, error, hint, required }} className={wrapClass}>{(p) => <input {...p} {...rest} aria-required={required || undefined} className={cx('field', className)} />}</Field>;
}
export function PasswordField({ label, error, ...rest }: InputHTMLAttributes<HTMLInputElement> & FieldBits) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} error={error}>{(p) => (
      <div className="relative">
        <input {...p} {...rest} type={show ? 'text' : 'password'} className="field pr-12" />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-0 top-0 grid h-12 w-12 place-items-center text-muted hover:text-primary"><Icon name={show ? 'visibility_off' : 'visibility'} /></button>
      </div>
    )}</Field>
  );
}
export function SelectField({ label, tip, error, hint, wrapClass, required, children, className, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & FieldBits) {
  return (
    <Field {...{ label, tip, error, hint, required }} className={wrapClass}>{(p) => (
      <div className="relative"><select {...p} {...rest} className={cx('field', className)}>{children}</select><Icon name="expand_more" className="pointer-events-none absolute right-3 top-3.5 text-muted" /></div>
    )}</Field>
  );
}
/** Money box: digits with an optional cents part; the money sign sits in the box. */
export function MoneyField({ value, onValue, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & FieldBits & { value: string; onValue: (v: string) => void }) {
  const { label, tip, error, hint, wrapClass, required, className, ...input } = rest;
  return (
    <Field {...{ label, tip, error, hint, required }} className={wrapClass}>{(p) => (
      <div className="relative"><span className="num pointer-events-none absolute left-3.5 top-0 flex h-12 items-center text-muted">{sign()}</span>
        <input {...p} {...input} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onValue(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d\d).+/, '$1'))} className={cx('field num pl-11', className)} /></div>
    )}</Field>
  );
}
/** '' → null, anything else → number. */
export const toMoney = (v: string) => (v.trim() === '' || v === '.' ? null : Number(v));
export const fromMoney = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="grid h-12 w-14 shrink-0 place-items-center md:h-11">
      <span className={cx('relative h-7 w-12 rounded-full border transition-colors', on ? 'border-primary bg-primary' : 'border-control bg-raised')}><span className={cx('absolute top-[3px] h-5 w-5 rounded-full transition-all', on ? 'left-[23px] bg-on-primary' : 'left-[3px] bg-muted')} /></span>
    </button>
  );
}

/** One of two or three, in one box. */
export function Segments<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: { value: T; label: string; icon?: string }[]; onChange: (v: T) => void; className?: string }) {
  return <div role="group" aria-label={label} className={cx('flex gap-1 rounded-card border border-line p-1', className)}>{options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cx('flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-[15px] font-medium md:min-h-11', value === o.value ? 'border-primary bg-primary/15 text-ink' : 'border-transparent text-muted hover:text-ink')}>{o.icon ? <Icon name={o.icon} /> : null}{o.label}</button>)}</div>;
}
/** A tick box as drawn; the row or label around it is what's tapped. */
export const Tick = ({ on }: { on: boolean }) => <span aria-hidden="true" className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border', on ? 'border-primary bg-primary text-on-primary' : 'border-control bg-canvas')}>{on ? <Icon name="check" size={20} /> : null}</span>;

/** Pick one from a few. */
export function Chips<T extends string>({ label, value, options, onChange, clearable, disabled }: { label: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; clearable?: boolean; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-2 gap-y-3">
      {options.map((o) => <button key={o.value} type="button" className="chip" disabled={disabled} aria-pressed={value === o.value} onClick={() => onChange(value === o.value && clearable ? null : o.value)}>{o.label}</button>)}
    </div>
  );
}
export function OptionCard({ on, onPick, title, detail, icon, group }: { on: boolean; onPick: () => void; title: ReactNode; detail?: ReactNode; icon?: string; group: string }) {
  return (
    <label className={cx('flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-card border bg-surface px-4 py-3 text-left has-focus-visible:outline-2 has-focus-visible:outline-primary', on ? 'border-primary shadow-[0_0_14px_color-mix(in_srgb,var(--app-primary)_18%,transparent)]' : 'border-line hover:border-control')}>
      <input type="radio" name={group} checked={on} onChange={onPick} className="sr-only" />
      {icon ? <IconTile name={icon} /> : null}
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">{title}</span>{detail ? <span className="block text-[13px] text-muted">{detail}</span> : null}</span>
      <Icon name={on ? 'check_circle' : 'circle'} size={24} fill={on} className={on ? 'text-primary' : 'text-control'} />
    </label>
  );
}

export function Stepper({ value, onChange, min = 1, max = 100000, label = 'How many', big, tight }: { /** Half a phone wide. */ tight?: boolean; value: number; onChange: (n: number) => void; min?: number; max?: number; label?: string; big?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const put = (n: number) => { setText(null); onChange(Math.min(max, Math.max(min, n))); };
  return (
    <div role="group" aria-label={label} className={cx('flex items-center justify-center', big ? 'gap-6' : tight ? 'gap-0' : 'gap-2')}>
      <RoundButton icon="remove" label={`${label}: less`} disabled={value <= min} onClick={() => put(value - 1)} />
      <input aria-label={label} inputMode="numeric" value={text ?? String(value)} onFocus={(e) => e.target.select()}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setText(v); if (v !== '') onChange(Math.min(max, Math.max(min, Number(v)))); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && text !== null && text !== String(value)) { e.preventDefault(); put(text === '' ? value : Number(text)); } }} // show the number that counts before it can be saved
        onBlur={() => put(text === null || text === '' ? value : Number(text))}
        className={cx('num rounded-lg bg-transparent text-center font-bold text-ink focus:outline-none focus:ring-2 focus:ring-primary', big ? 'h-14 w-28 !text-[40px]' : tight ? 'h-12 w-10 !text-[18px]' : 'h-12 w-14 !text-[18px] md:h-11')} />
      <RoundButton icon="add" label={`${label}: more`} disabled={value >= max} onClick={() => put(value + 1)} />
    </div>
  );
}

export const Badge = ({ look = 'plain', children, icon }: { look?: 'ok' | 'low' | 'out' | 'link' | 'cyan' | 'plain'; children: ReactNode; icon?: string }) => <span className={`badge badge-${look}`}>{icon ? <Icon name={icon} size={14} /> : null}{children}</span>;
export const IconTile = ({ name, className, size = 22 }: { name: string; className?: string; size?: number }) => <span className={cx('tile grid h-11 w-11 shrink-0 place-items-center text-primary', className)}><Icon name={name} size={size} /></span>;
/** A part's picture, or its icon when there is none or it doesn't load. The same size either way, so lists never jump. */
export const PartTile = ({ name, photo, className, size }: { name: string; photo?: Picture | null; className?: string; size?: number }) => (photo ? <PartPicture key={photo.key} name={name} src={photoUrl(photo.key)} className={className} size={size} /> : <IconTile name={partIcon(name)} className={className} size={size} />);
function PartPicture({ name, src, className, size }: { name: string; src: string; className?: string; size?: number }) {
  const [bad, setBad] = useState(false);
  if (bad) return <IconTile name={partIcon(name)} className={className} size={size} />;
  return <span className={cx('tile block h-11 w-11 shrink-0 overflow-hidden', className)}><img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(true)} className="h-full w-full object-cover" /></span>;
}
export const Avatar = ({ name, size = 44 }: { name: string; size?: number }) => <span aria-hidden="true" className="accent-fill num grid shrink-0 place-items-center rounded-full font-bold" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;

const COLOURS = { ok: 'var(--app-success)', low: 'var(--app-warning)', out: 'var(--app-danger)', link: 'var(--app-accent)', cyan: 'var(--app-primary)' };
export type RingColour = keyof typeof COLOURS;
export function Ring({ value, share, colour, size = 72, under }: { value: number; share: number; colour: RingColour; size?: number; under?: string }) {
  const r = size / 2 - 5; const c = 2 * Math.PI * r; const s = Math.max(0, Math.min(1, share)); const digits = count(value);
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg aria-hidden="true" width={size} height={size} className="absolute inset-0 -rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--app-border)" strokeWidth="6" />{s > 0 ? <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={COLOURS[colour]} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * s} ${c}`} /> : null}</svg>
      <span className="relative text-center"><span className="num block font-bold leading-none" style={{ fontSize: Math.min(size * 0.28, (size * 0.95) / Math.max(digits.length, 2)) }}>{digits}</span>{under ? <span className={cx('block text-[11px] text-muted', size < 64 ? 'leading-none' : 'mt-1 leading-tight')}>{under}</span> : null}</span>
    </span>
  );
}

export function Notice({ look = 'low', icon, children, action }: { look?: 'low' | 'out' | 'link' | 'cyan' | 'ok'; icon?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={look === 'out' ? 'alert' : 'status'} className={cx('flex items-center gap-3 rounded-card border px-4 py-3 text-[14px]', `badge-${look}`)}>
      <Icon name={icon ?? (look === 'out' ? 'error' : look === 'low' ? 'warning' : 'info')} className="mt-px self-start" />
      <div className="min-w-0 flex-1 text-ink">{children}{action ? <div className="mt-3">{action}</div> : null}</div>
    </div>
  );
}
export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex min-h-11 items-center justify-between gap-4 border-b border-line py-2 last:border-0"><dt className="shrink-0 text-[14px] text-muted">{label}</dt><dd className="min-w-0 text-right text-[14px] font-medium">{children}</dd></div>;

/** One step bar per device (plan §15.1 X8). */
/** The steps as pills in a page's top row (Join, on a computer). */
export function StepPills({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol aria-label={`Step ${at} of ${steps.length}`} className="flex items-center gap-3">
      {steps.map((s, i) => { const n = i + 1; const done = n < at; const on = n === at; return (
        <li key={s} aria-current={on ? 'step' : undefined} className="flex items-center gap-3">
          <span className={cx('flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-full border py-2 pl-3 pr-4 text-[14px] font-medium', on ? 'border-primary bg-primary/15 text-primary shadow-[var(--app-shadow-glow)]' : done ? 'border-line bg-raised/60 text-ink' : 'border-line bg-raised/30 text-muted')}>
            <span className={cx('num grid h-6 w-6 place-items-center rounded-full border text-[12px] font-bold', on ? 'border-primary bg-primary text-on-primary' : done ? 'border-primary bg-primary/20 text-primary' : 'border-line bg-raised text-muted')}>{done ? <Icon name="check" size={16} /> : n}</span>{s}</span>
          {n < steps.length ? <span className={cx('h-0.5 w-12 rounded-full', done ? 'bg-primary shadow-[var(--app-shadow-glow)]' : 'bg-line')} /> : null}
        </li>); })}
    </ol>
  );
}
export function StepBar({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol aria-label={`Step ${at} of ${steps.length}`} className="grid gap-2 md:card md:gap-4 md:px-6 md:py-4" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => { const n = i + 1; const done = n < at; const on = n === at; return (
        <li key={s} aria-current={on ? 'step' : undefined} className="flex flex-col gap-1.5 md:flex-row md:items-center md:gap-3">
          <span className={cx('h-1.5 rounded-full md:hidden', n <= at ? 'bg-primary' : 'bg-line', on && 'shadow-[var(--app-shadow-glow)]')} />
          <span className={cx('num hidden h-8 w-8 shrink-0 place-items-center rounded-full border text-[14px] font-bold md:grid', on ? 'border-primary bg-primary text-on-primary' : done ? 'border-primary text-primary' : 'border-line text-muted')}>{done ? <Icon name="check" size={18} /> : n}</span>
          <span className={cx('flex items-center gap-1 text-[12px] md:text-[14px]', n <= at ? 'font-semibold text-primary' : 'text-muted')}>{done ? <Icon name="check_circle" size={14} className="md:!hidden" /> : null}<span className="md:hidden">{n} </span>{s}</span>
          {n < steps.length ? <span className={cx('hidden h-0.5 flex-1 rounded-full md:block', done ? 'bg-primary/50' : 'bg-line')} /> : null}
        </li>); })}
    </ol>
  );
}
