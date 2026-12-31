import { forwardRef, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { accessIcon, accessName, initials } from '../lib/format';
import type { Access, BusinessStatus } from '../lib/types';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Icon({ name, className, fill, size = 20 }: { name: string; className?: string; fill?: boolean; size?: number }) {
  return <span aria-hidden="true" className={cx('icon', className)} style={{ fontSize: size, ...(fill ? { fontVariationSettings: "'FILL' 1" } : {}) }}>{name}</span>;
}
export const Spinner = () => <Icon name="progress_activity" className="[animation:spin_1s_linear_infinite]" />;

// ─── Colour pictures of things ───────────────────────────────────────────────
const PICTURES = import.meta.glob<string>('../pictures/*.svg', { eager: true, query: '?url', import: 'default' });
const BLUE = '#dbe6ff', TEAL = '#d6f5ee', CYAN = '#d8f3fa', ORANGE = '#ffe9d6', SLATE = '#e8ebf5', AMBER = '#fff0d6', RED = '#ffe3e9', VIOLET = '#ece6ff', GREEN = '#dcf6e6';
const THINGS = {
  people: ['identification-card', CYAN], business: ['convenience-store', ORANGE], part: ['nut-and-bolt', SLATE], link: ['link', BLUE], hold: ['hourglass-not-done', AMBER], wanted: ['bullseye', RED], message: ['megaphone', RED],
  health: ['stethoscope', TEAL], log: ['clipboard', AMBER], staff: ['shield', BLUE], settings: ['gear', SLATE], shop: ['round-pushpin', RED], photo: ['camera', VIOLET], stop: ['stop-sign', RED], oil: ['oil-drum', AMBER], pump: ['fuel-pump', RED],
  battery: ['battery', GREEN], wrench: ['wrench', ORANGE], building: ['office-building', BLUE], laptop: ['laptop', BLUE], car: ['automobile', RED], speech: ['speech-balloon', VIOLET], paper: ['page-facing-up', BLUE], taxi: ['taxi', AMBER], search: ['magnifying-glass-tilted-left', BLUE], cone: ['construction', AMBER], unplugged: ['electric-plug', SLATE], lock: ['locked', AMBER], good: ['check-mark-button', GREEN], order: ['receipt', BLUE], bill: ['receipt', BLUE], warning: ['warning', AMBER], wheel: ['wheel', SLATE], bulb: ['light-bulb', AMBER], drop: ['droplet', CYAN], cold: ['snowflake', CYAN], tools: ['toolbox', VIOLET],
} as const;
export type ThingName = keyof typeof THINGS;
export function Thing({ name, size = 44, className }: { name: ThingName; size?: number; className?: string }) {
  const [file, tint] = THINGS[name];
  return <span aria-hidden="true" className={cx('thing', className)} style={{ width: size, height: size, '--tint': tint } as React.CSSProperties}><img src={PICTURES[`../pictures/${file}.svg`]} alt="" width={size * 0.6} height={size * 0.6} draggable={false} /></span>;
}
/** The same picture for the same kind of part, everywhere. */
export const partThing = (name: string): ThingName => (/brake|pad set|disc|rotor|caliper/i.test(name) ? 'stop' : /fuel pump|petrol pump/i.test(name) ? 'pump' : /filter|\boil\b|fluid|coolant|grease/i.test(name) ? 'oil' : /battery/i.test(name) ? 'battery' : 'part');
export const PartThing = ({ name }: { name: string }) => <Thing name={partThing(name)} />;

// ─── Buttons ─────────────────────────────────────────────────────────────────
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { /** danger: opens the question. stop: the last yes. */ look?: 'primary' | 'secondary' | 'danger' | 'stop'; icon?: string; busy?: boolean };
export function Button({ look = 'secondary', icon, busy, children, className, disabled, type = 'button', ...rest }: BtnProps) {
  return <button type={type} className={cx('btn', `btn-${look}`, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>{busy ? <Spinner /> : icon ? <Icon name={icon} /> : null}<span>{children}</span></button>;
}
export const RoundButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }>(function RoundButton({ icon, label, className, ...rest }, ref) {
  return <button ref={ref} type="button" aria-label={label} title={label} className={cx('btn btn-round btn-secondary', className)} {...rest}><Icon name={icon} size={22} /></button>;
});
/** (i): the extra words live here, not on the screen. */
export function Tip({ children, label = 'More about this' }: { children: ReactNode; label?: string }) {
  return (
    <Popover.Root><Popover.Trigger asChild><button type="button" aria-label={label} className="relative inline-grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-3 after:content-[''] hover:text-primary"><Icon name="info" size={18} /></button></Popover.Trigger>
      <Popover.Portal><Popover.Content sideOffset={6} collisionPadding={16} className="fade-in z-[80] max-w-[280px] rounded-2xl border border-line bg-surface px-4 py-3 text-[14px] text-ink shadow-[var(--app-shadow-raised)]">{children}</Popover.Content></Popover.Portal></Popover.Root>
  );
}

// ─── Fields ──────────────────────────────────────────────────────────────────
type Bits = { label: string; error?: string | null; wrapClass?: string; /** Beside the label: "20 of 60". */ note?: string };
function Field({ label, note, error, className, children }: { label: string; note?: string; error?: string | null; className?: string; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  return <div className={cx('flex min-w-0 flex-col gap-1.5', className)}><span className="flex justify-between gap-3 text-[14px]"><label htmlFor={id} className="font-semibold">{label}</label>{note ? <span className="num text-muted">{note}</span> : null}</span>{children({ id, ...(error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-m` } : {}) })}
    {error ? <p id={`${id}-m`} role="alert" className="flex items-start gap-1.5 text-[14px] text-danger"><Icon name="error" size={18} className="mt-px" />{error}</p> : null}</div>;
}
export function AreaField({ label, note, error, wrapClass, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & Bits) { return <Field label={label} note={note} error={error} className={wrapClass}>{(p) => <textarea {...p} {...rest} className={cx('field !h-auto resize-y !py-3', className)} />}</Field>; }
export function TextField({ label, note, error, wrapClass, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & Bits) { return <Field label={label} note={note} error={error} className={wrapClass}>{(p) => <input {...p} {...rest} className={cx('field', className)} />}</Field>; }
export function PasswordField({ label, error, ...rest }: InputHTMLAttributes<HTMLInputElement> & Bits) {
  const [show, setShow] = useState(false);
  return <Field label={label} error={error}>{(p) => <div className="relative"><input {...p} {...rest} type={show ? 'text' : 'password'} className="field pr-12" /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-0 top-0 grid h-12 w-12 place-items-center rounded-xl text-muted hover:text-primary"><Icon name={show ? 'visibility_off' : 'visibility'} /></button></div>}</Field>;
}
export function SelectField({ label, error, wrapClass, children, className, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & Bits) {
  return <Field label={label} error={error} className={wrapClass}>{(p) => <div className="relative"><select {...p} {...rest} className={cx('field', className)}>{children}</select><Icon name="expand_more" className="pointer-events-none absolute right-3 top-3.5 text-muted" /></div>}</Field>;
}
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="grid h-12 w-14 shrink-0 place-items-center md:h-11"><span className={cx('relative h-7 w-12 rounded-full border-[1.5px] transition-colors', on ? 'border-primary bg-primary' : 'border-control bg-surface')}><span className={cx('absolute top-[3px] h-[19px] w-[19px] rounded-full transition-all', on ? 'left-[24px] bg-on-primary' : 'left-[3px] bg-muted')} /></span></button>;
}
/** Two or three joined pills. */
export function Segments<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return <div role="group" aria-label={label} className={cx('soft flex !rounded-full p-1', className)}>{options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cx('min-h-12 min-w-0 flex-1 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold md:min-h-11', value === o.value ? 'bg-primary text-on-primary' : 'text-ink hover:text-primary')}>{o.label}</button>)}</div>;
}
export function Pills<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-x-2 gap-y-3">{options.map((o) => <button key={o.value} type="button" className="pill" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
/** One of a few, as a card. */
export function Choice({ on, onPick, title, detail, icon, group }: { on: boolean; onPick: () => void; title: ReactNode; detail?: ReactNode; icon?: string; group: string }) {
  return (
    <label className={cx('flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary', on ? 'border-primary bg-[color-mix(in_srgb,var(--app-primary)_7%,var(--app-surface))]' : 'border-line bg-surface hover:border-control')}>
      <input type="radio" name={group} checked={on} onChange={onPick} className="sr-only" />
      {icon ? <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', on ? 'bg-primary text-on-primary' : 'bg-raised text-primary')}><Icon name={icon} size={22} /></span> : null}
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span>{detail ? <span className="block text-[14px] text-muted">{detail}</span> : null}</span>
      <span aria-hidden="true" className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', on ? 'border-primary' : 'border-control')}>{on ? <span className="h-3 w-3 rounded-full bg-primary" /> : null}</span>
    </label>
  );
}

// ─── Small parts ─────────────────────────────────────────────────────────────
export const Tag = ({ look = 'plain', icon, children }: { look?: 'ok' | 'low' | 'out' | 'plain' | 'signal'; icon?: string; children: ReactNode }) => <span className={`tag tag-${look}`}>{icon ? <Icon name={icon} size={16} /> : null}{children}</span>;
const STATUS: Record<BusinessStatus, ['ok' | 'low' | 'out' | 'plain', string, string]> = { waiting: ['low', 'schedule', 'Waiting'], approved: ['ok', 'check_circle', 'Approved'], suspended: ['out', 'block', 'Suspended'], closed: ['plain', 'lock', 'Closed'] };
export const StatusTag = ({ status }: { status: BusinessStatus }) => <Tag look={STATUS[status][0]} icon={STATUS[status][1]}>{STATUS[status][2]}</Tag>;
export const AccessTag = ({ access }: { access: Access }) => <Tag icon={accessIcon[access]}>{accessName[access]}</Tag>;
export const Avatar = ({ name, size = 44, look }: { name: string; size?: number; look?: 'signal' }) => <span aria-hidden="true" className={cx('num grid shrink-0 place-items-center rounded-full font-extrabold', look ? 'bg-signal text-deep' : 'bg-[#e0dcff] text-[#241f7a] dark:bg-[#35317a] dark:text-white')} style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;
/** A business's initials. */
export const BizAvatar = ({ name, size = 44 }: { name: string; size?: number }) => <span aria-hidden="true" className="num grid shrink-0 place-items-center rounded-full bg-[#ffe3a3] font-extrabold text-[#6b3a00]" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;
/** Something that needs saying where it happened. Never a banner over the page. */
export const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="flex items-start gap-2 rounded-2xl bg-[color-mix(in_srgb,var(--app-danger)_10%,var(--app-surface))] px-4 py-3 text-[14px] font-medium text-danger"><Icon name="error" className="mt-px" /><span className="min-w-0">{children}</span></p>;
export const Note = ({ children, icon = 'info' }: { children: ReactNode; icon?: string }) => <p role="status" className="soft flex items-start gap-2 px-4 py-3 text-[14px]"><Icon name={icon} className="mt-px text-primary" /><span className="min-w-0">{children}</span></p>;
