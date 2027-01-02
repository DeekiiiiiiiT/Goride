/**
 * Packages: the shared pieces. A package is a toolbox with a coloured lid; a feature is a tool tile in its tray.
 * Drawn in docs/stitch/fleet-packages-admin-web and -phone.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { Button, Chip, cx, Icon, inputCls, type Tone } from '../revamp/ui';
import { useIsPhone } from '../revamp/phoneBar';
import { jmd, lidCss, lookOf, many, NO_PRICE, dayWords, SERVICE_NAME, shortName } from '../../plan/planLook';
import type { Named, PlanTotal } from './packagesApi';
import './packages.css';

/* ── Tiles and lids ─────────────────────────────────────────────────────────── */

export function FeatureIcon({ feature, size = 40, className }: { feature: string; size?: number; className?: string }) {
  const l = lookOf(feature);
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-[12px]', className)} style={{ width: size, height: size, background: l.tint, color: l.ink }}>
      <Icon name={l.icon} className={size >= 48 ? 'text-[26px]' : size >= 36 ? 'text-[22px]' : 'text-[18px]'} />
    </span>
  );
}

/** A feature with its name, as a small quiet tile. */
export function FeaturePill({ feature, name, right }: { feature: string; name: string; right?: React.ReactNode }) {
  return (
    <span className="pk-in inline-flex min-h-[48px] items-center gap-2.5 rounded-[14px] border border-[#e2e8f0] bg-white py-1.5 pl-1.5 pr-3.5 text-[14px] font-semibold text-[#0f172a]">
      <FeatureIcon feature={feature} size={36} />
      {shortName(feature, name)}
      {right}
    </span>
  );
}
export const FeaturePills = ({ list }: { list: Named[] }) => (
  <div className="flex flex-wrap gap-2">
    {list.map((f) => (
      <FeaturePill key={f.key} feature={f.key} name={f.name} />
    ))}
  </div>
);

/** A package made for one company is navy, whatever it is called. */
const lidOf = (name: string, staffOnly?: boolean, custom?: boolean) => (custom ? 'linear-gradient(135deg, #0f172a, #1d4ed8)' : lidCss(name, staffOnly));
export function MiniLid({ name, staffOnly, custom, wide, className, big }: { name: string; staffOnly?: boolean; custom?: boolean; wide?: boolean; className?: string; big?: boolean }) {
  return (
    <span className={cx('relative inline-flex max-w-full items-center gap-1.5 rounded-[10px] font-semibold text-white', wide ? 'min-h-[44px] w-full px-4 pt-1 text-[16px] !rounded-[14px]' : big ? 'min-h-[52px] px-4 text-[17px]' : 'min-h-[28px] px-2.5 text-[13px]', className)} style={{ background: lidOf(name, staffOnly, custom) }}>
      <span aria-hidden className={cx('absolute left-1/2 -translate-x-1/2 rounded-full bg-white/80', big || wide ? 'top-1.5 h-1 w-7' : 'top-[3px] h-[2px] w-3.5')} />
      <span className="truncate">{name}</span>
      {staffOnly ? <Icon name="lock" className={big ? 'text-[18px]' : 'text-[14px]'} /> : null}
    </span>
  );
}

/** `words`: a shorter name for the lid where the heading above already says the service. */
export function Toolbox({ name, words = name, staffOnly, custom, chip, beside, children, chosen, className }: { name: string; words?: string; staffOnly?: boolean; custom?: boolean; chip?: React.ReactNode; beside?: React.ReactNode; children: React.ReactNode; chosen?: boolean; className?: string }) {
  return (
    <div className={cx('fa-card overflow-hidden !rounded-[24px]', chosen && '!border-[#0d9488] ring-[3px] ring-[#0d9488]', className)}>
      <div className="relative flex min-h-[72px] items-center justify-between gap-3 px-5 pt-1.5" style={{ background: lidOf(name, staffOnly, custom) }}>
        <span aria-hidden className="absolute left-1/2 top-2.5 h-[5px] w-12 -translate-x-1/2 rounded-full bg-white/80" />
        <span className="fa-head flex min-w-0 items-center gap-2 text-[22px] font-bold text-white">
          <span className="truncate">{words}</span>
          {staffOnly ? <Icon name="lock" className="text-[20px]" /> : null}
          {beside}
        </span>
        {chip}
      </div>
      {children}
    </div>
  );
}

export const STATE_CHIP: Record<string, { tone: Tone; icon: string; word: string }> = {
  live: { tone: 'emerald', icon: 'check_circle', word: 'Live' },
  draft: { tone: 'neutral', icon: 'edit', word: 'Draft' },
  retired: { tone: 'neutral', icon: 'inventory', word: 'Retired' },
  staff: { tone: 'neutral', icon: 'lock', word: 'Staff only' },
  on: { tone: 'emerald', icon: 'check_circle', word: 'On' },
  off: { tone: 'rose', icon: 'cancel', word: 'Off' },
  view: { tone: 'sky', icon: 'visibility', word: 'View only' },
  paused: { tone: 'amber', icon: 'pause_circle', word: 'Paused' },
  taken: { tone: 'rose', icon: 'remove_circle', word: 'Taken away' },
  turned_off: { tone: 'rose', icon: 'block', word: 'Turned off by Roam' },
  extra: { tone: 'indigo', icon: 'add_circle', word: 'Extra' },
  free: { tone: 'indigo', icon: 'redeem', word: 'Given free' },
  package: { tone: 'neutral', icon: 'home_repair_service', word: 'In package' },
  waiting: { tone: 'amber', icon: 'schedule', word: 'Change waiting' },
  noPrice: { tone: 'neutral', icon: 'sell', word: NO_PRICE },
  added: { tone: 'emerald', icon: 'check_circle', word: 'Added' },
  declined: { tone: 'neutral', icon: 'do_not_disturb_on', word: 'Not this time' },
  now: { tone: 'emerald', icon: 'bolt', word: 'Starts now' },
  best: { tone: 'amber', icon: 'workspace_premium', word: 'Best value' },
  bill_waiting: { tone: 'amber', icon: 'schedule', word: 'Waiting' },
  bill_late: { tone: 'rose', icon: 'error', word: 'Late' },
  bill_paid: { tone: 'emerald', icon: 'check_circle', word: 'Paid' },
  bill_gone: { tone: 'neutral', icon: 'domain_disabled', word: 'Never paid' },
  bill_cancelled: { tone: 'neutral', icon: 'block', word: 'Cancelled' },
};
export function StateChip({ is, word, className }: { is: keyof typeof STATE_CHIP; word?: string; className?: string }) {
  const c = STATE_CHIP[is];
  return (
    <Chip tone={c.tone} dot={false} className={className}>
      <Icon name={c.icon} className="text-[16px]" />
      {word ?? c.word}
    </Chip>
  );
}

/** Made for one company. */
export const CustomChip = ({ className }: { className?: string }) => <span className={cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#dbeafe] px-3.5 text-[14px] font-semibold text-[#1d4ed8]', className)}><Icon name="star" fill className="text-[18px]" />Custom</span>;

/* ── Controls ───────────────────────────────────────────────────────────────── */

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="inline-flex min-h-[48px] items-center gap-2.5 rounded-[12px] px-1 text-[14px] font-semibold text-[#334155] disabled:opacity-50">
      <span className={cx('relative h-7 w-[52px] rounded-full transition-colors duration-200', on ? 'fa-harbour' : 'bg-[#94a3b8]')}>
        <span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all duration-200', on ? 'left-7' : 'left-1')} />
      </span>
      <span className="w-6 text-left">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

export function Labelled({ label, error, note, children }: { label: string; error?: string | null; note?: React.ReactNode; children: (p: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => React.ReactNode }) {
  const id = useId();
  const about = error || note ? `${id}-about` : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[14px] font-semibold text-[#0f172a]">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': about })}
      {error ? (
        <p id={about} role="alert" className="mt-1.5 flex items-center gap-1.5 text-[14px] font-semibold text-[#be123c]">
          <Icon name="error" className="text-[18px]" />
          {error}
        </p>
      ) : note ? (
        <p id={about} className="mt-1.5 text-[13px] text-[#64748b]">
          {note}
        </p>
      ) : null}
    </div>
  );
}
const field = (bad?: boolean) => cx(inputCls, 'h-[52px] md:h-12 !py-0', bad && '!border-[#e11d48]');

export function TextField({ label, value, onChange, error, max = 200, placeholder, note }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; max?: number; placeholder?: string; note?: React.ReactNode }) {
  return (
    <Labelled label={label} error={error} note={note}>
      {(p) => <input {...p} type="text" autoComplete="off" maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={field(!!error)} />}
    </Labelled>
  );
}
/** J$ typed as people write it. Empty means "No price yet". */
export function MoneyField({ label, value, onChange, error, note, placeholder = NO_PRICE }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; placeholder?: string; note?: React.ReactNode }) {
  return (
    <Labelled label={label} error={error} note={note}>
      {(p) => (
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[#64748b]">J$</span>
          <input {...p} type="text" inputMode="decimal" autoComplete="off" maxLength={14} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={() => { const m = toMinor(value); if (typeof m === 'number') onChange(fromMinor(m)); }} className={cx(field(!!error), 'fa-nums !pl-11')} />
        </div>
      )}
    </Labelled>
  );
}
export function NumberField({ label, value, onChange, error, placeholder, note }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; placeholder?: string; note?: React.ReactNode }) {
  return (
    <Labelled label={label} error={error} note={note}>
      {(p) => <input {...p} type="text" inputMode="numeric" autoComplete="off" maxLength={8} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.replace(/[^\d,]/g, ''))} className={cx(field(!!error), 'fa-nums')} />}
    </Labelled>
  );
}
export function DateField({ label, value, onChange, error, note, min }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; note?: React.ReactNode; min?: string }) {
  return (
    <Labelled label={label} error={error} note={note}>
      {(p) => <input {...p} type="date" min={min} value={value} onChange={(e) => onChange(e.target.value)} className={cx(field(!!error), 'fa-nums')} />}
    </Labelled>
  );
}
/** null = left empty, undefined = not an amount. */
export function toMinor(typed: string): number | null | undefined {
  const s = typed.replace(/[J$,\s]/gi, '');
  if (!s) return null;
  return /^\d{1,9}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : undefined;
}
export const fromMinor = (m: number | null | undefined) => (m == null ? '' : (m / 100).toLocaleString('en-US', { minimumFractionDigits: m % 100 ? 2 : 0 }));
export const toCount = (typed: string): number | null => (typed.replace(/,/g, '') ? Number(typed.replace(/,/g, '')) : null);
export const BAD_MONEY = 'Type an amount, like 1,000.';

/** A few big choices, one picked. */
export function Choices<T extends string>({ label, value, onChange, options, columns = 2, look }: { label: string; value: T; onChange: (v: T) => void; options: { id: T; label: string; icon?: string }[]; columns?: 2 | 3 | 4; /** One bar with the chosen half filled, or two tall tiles for a phone. */ look?: 'bar' | 'tall' }) {
  const pick = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + options.length) % options.length;
    onChange(options[next].id);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cx('grid', look === 'bar' ? 'gap-1 rounded-[16px] border border-[#e2e8f0] bg-[#f1f5f9] p-1' : look === 'tall' ? 'gap-3' : 'gap-2', columns === 4 ? 'grid-cols-2 md:grid-cols-4' : columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onKeyDown={(e) => pick(e, i)} onClick={() => onChange(o.id)}
            className={cx('flex rounded-[14px] text-[15px] font-semibold transition-colors', look === 'bar' ? 'min-h-[48px] items-center justify-center gap-1.5 whitespace-nowrap px-2 !text-[14px]' : look === 'tall' ? 'min-h-[84px] items-start justify-between gap-2 border-2 p-3.5 text-left' : 'min-h-[56px] items-center justify-center gap-2 border-2 px-3', look === 'bar' ? (on ? 'fa-harbour text-white' : 'text-[#334155] hover:bg-white') : on ? 'border-[#0d9488] bg-[#f0fdfa] text-[#0f766e]' : 'border-[#e2e8f0] bg-white text-[#334155] hover:border-[#cbd5e1]')}>
            {o.icon ? <Icon name={o.icon} /> : null}
            {on && look === 'bar' ? <Icon name="check" className="text-[18px]" /> : null}
            {o.label}
            {on && look !== 'bar' ? <Icon name="check_circle" fill className="text-[18px]" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** A small (i) that opens its words when pressed. */
export function InfoTip({ about, children }: { about: string; children: React.ReactNode }) {
  const [open, set] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) {
        if (e instanceof KeyboardEvent) e.stopImmediatePropagation();
        set(false);
      }
    };
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', away, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', away, true);
    };
  }, [open]);
  return (
    <span ref={box} className="relative inline-flex">
      <button type="button" aria-label={`About ${about}`} aria-expanded={open} onClick={() => set(!open)} className="inline-flex h-12 w-12 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f1f5f9] md:h-11 md:w-11">
        <Icon name="info" />
      </button>
      {open ? (
        <span role="status" className="absolute right-0 top-full z-20 w-64 rounded-[14px] bg-[#0f172a] px-4 py-3 text-left text-[14px] font-normal leading-5 text-white shadow-xl">
          {children}
        </span>
      ) : null}
    </span>
  );
}

/* ── Pop-ups: a card on a computer, a sheet or a full page on a phone ──────────────── */

const FOCUS = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
export function Pop({ title, lead, onClose, children, footer, width = 600, phone = 'sheet', step, busy, side, typing }: {
  title: string; lead?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; width?: number; phone?: 'sheet' | 'page'; step?: { now: number; of: number }; busy?: boolean; side?: boolean; /** Something is typed here: a tap outside doesn't close it. */ typing?: boolean;
}) {
  const isPhone = useIsPhone();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const scroll = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('[data-pk-pop]');
      if (all[all.length - 1] !== box.current) return; // only the top one
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x.offsetParent !== null);
      const first = items[0], last = items[items.length - 1];
      if (!first) return;
      const inside = box.current.contains(document.activeElement) && document.activeElement !== box.current;
      if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = scroll;
      if (from?.isConnected) from.focus();
    };
  }, []);
  const x = (
    <button type="button" aria-label="Close" disabled={busy} onClick={() => close.current()} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8fafc] disabled:opacity-40">
      <Icon name="close" />
    </button>
  );
  const progress = step ? (
    <div className="flex items-center gap-3">
      <span className="text-[13px] font-semibold text-[#64748b]">{`Step ${step.now} of ${step.of}`}</span>
      <span aria-hidden className="h-1.5 w-28 overflow-hidden rounded-full bg-[#e2e8f0]">
        <span className="fa-harbour block h-full rounded-full transition-all duration-300" style={{ width: `${(step.now / step.of) * 100}%` }} />
      </span>
    </div>
  ) : null;
  const shared = { ref: box, tabIndex: -1, role: 'dialog', 'aria-modal': true, 'aria-label': title, 'data-pk-pop': '' } as const;

  if (isPhone && phone === 'page') {
    return (
      <div {...shared} className="fixed inset-0 z-50 flex flex-col bg-[#f6f8fb] outline-none">
        <header className="flex min-h-[64px] shrink-0 items-center gap-3 border-b border-[#e2e8f0] bg-white px-3">
          {x}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-bold text-[#0f172a]">{title}</h2>
            {progress}
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-[15px] text-[#475569]">{children}</div>
        <div className="pk-foot shrink-0 border-t border-[#e2e8f0] bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">{footer}</div>
      </div>
    );
  }
  return (
    <div className={cx('fixed inset-0 z-50 flex', isPhone ? 'items-end' : side ? 'justify-end' : 'items-center justify-center p-4')}>
      <div className="absolute inset-0 bg-[#334155]/45 backdrop-blur-[6px]" onClick={typing ? undefined : () => close.current()} />
      <div {...shared} style={isPhone ? undefined : { maxWidth: width }}
        className={cx('relative flex w-full flex-col bg-white shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)] outline-none',
          isPhone ? 'pk-sheet max-h-[92dvh] rounded-t-[28px]' : side ? 'pk-pop h-full rounded-l-[24px]' : 'pk-pop max-h-[92vh] rounded-[24px]')}>
        {isPhone ? <span aria-hidden className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-[#cbd5e1]" /> : null}
        <div className={cx('flex shrink-0 items-center justify-between gap-4', isPhone ? 'px-4 pb-3 pt-2' : 'px-7 pb-4 pt-6')}>
          <div className="flex min-w-0 items-center gap-3.5">
            {lead}
            <div className="min-w-0">
              <h2 className="text-[22px] font-bold leading-[30px] text-[#0f172a]">{title}</h2>
              {progress}
            </div>
          </div>
          {x}
        </div>
        <div className={cx('min-h-0 flex-1 space-y-5 overflow-y-auto text-[15px] text-[#475569]', isPhone ? 'px-4 pb-4' : 'px-7 pb-5')}>{children}</div>
        <div className={cx('pk-foot shrink-0 border-t border-[#f1f5f9] bg-white', isPhone ? 'px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3' : 'rounded-b-[24px] px-7 py-4')}>{footer}</div>
      </div>
    </div>
  );
}

/** Buttons at the foot of a pop-up: in a row on a computer, stacked with the main one on top on a phone. */
export function Foot({ main, other, left, row }: { main?: React.ReactNode; other?: React.ReactNode; left?: React.ReactNode; row?: boolean }) {
  return (
    <div className={cx('flex gap-3 md:flex-row md:items-center md:justify-end [&_button]:h-[52px] md:[&_button]:h-12', row ? 'flex-row [&>*:last-child]:flex-1 md:[&>*:last-child]:flex-none' : 'flex-col-reverse')}>
      {left ? <div className="contents md:mr-auto md:block">{left}</div> : null}
      {other}
      {main}
    </div>
  );
}
export const AMBER_BTN = '!border-0 !bg-none !bg-[#b45309] !text-white hover:!bg-[#92400e]';

export function ConfirmPop({ title, lead, body, yes, no, danger, amber, onYes, onClose }: { title: string; lead?: React.ReactNode; body?: React.ReactNode; yes: string; no: string; danger?: boolean; amber?: boolean; onYes: () => Promise<void> | void; onClose: () => void }) {
  const { busy, error, run } = useBusy();
  return (
    <Pop title={title} lead={lead} onClose={onClose} width={480} busy={busy}
      footer={<Foot other={<Button onClick={onClose} disabled={busy}>{no}</Button>} main={<Button kind={danger ? 'dangerSolid' : 'primary'} className={amber ? AMBER_BTN : undefined} disabled={busy} onClick={() => void run(async () => { await onYes(); })}>{busy ? 'One moment…' : yes}</Button>} />}>
      {body}
      <Problem say={error} />
    </Pop>
  );
}

/** One press at a time, and the reason when it didn't work. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ say: string; field?: string; code?: string } | null>(null);
  const going = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  const run = async (work: () => Promise<void>) => {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      const x = e as Error & { field?: string; code?: string };
      if (here.current) setProblem({ say: x.message || 'That didn’t work. Try again.', field: x.field, code: x.code });
    } finally {
      going.current = false;
      if (here.current) setBusy(false);
    }
  };
  return { busy, error: problem?.field ? null : problem?.say ?? null, fieldError: (f: string) => (problem?.field === f ? problem.say : null), code: problem?.code, run, clear: () => setProblem(null) };
}
export function Problem({ say }: { say: string | null | undefined }) {
  return say ? (
    <p role="alert" className="flex items-start gap-2.5 rounded-[14px] bg-[#fff1f2] px-4 py-3 text-[15px] font-semibold text-[#be123c]">
      <Icon name="error" />
      <span>{say}</span>
    </p>
  ) : null;
}
export const SafeLine = () => (
  <p className="flex items-center gap-2.5 rounded-[14px] bg-[#ecfdf5] px-4 py-3 text-[15px] font-semibold text-[#047857]">
    <Icon name="verified_user" />
    Old records stay and can be seen
  </p>
);
export const IconBadge = ({ icon, tone }: { icon: string; tone: 'amber' | 'rose' | 'teal' }) => (
  <span aria-hidden className={cx('inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full', tone === 'amber' ? 'bg-[#fef3c7] text-[#b45309]' : tone === 'rose' ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#ccfbf1] text-[#0f766e]')}>
    <Icon name={icon} className="text-[24px]" />
  </span>
);
export const SmallHead = ({ children }: { children: React.ReactNode }) => <h3 className="text-[15px] font-bold text-[#0f172a]">{children}</h3>;

/* ── The bill ──────────────────────────────────────────────────────────────── */

/** How an extra is charged, in the words Roam staff read. */
export const CHARGE: Record<string, { label: string; each: string; field: string; one: string }> = {
  company: { label: 'Company', each: '', field: '', one: '' },
  car: { label: 'Vehicle', each: ' a vehicle', field: ', each vehicle', one: 'vehicle' },
  tracked_car: { label: 'Tracked vehicle', each: ' a tracked vehicle', field: ', each tracked vehicle', one: 'tracked vehicle' },
  card: { label: 'Card', each: ' a card', field: ', each card', one: 'card' },
};
/** The month's sum, one row for each price. The server works every number out; nothing is added up here. */
export function Bill({ total, reads, title = 'Each month', foot }: { total: PlanTotal; reads: number; title?: string; foot?: React.ReactNode }) {
  const row = (label: string, amount: number | null, key?: string) => (
    <div key={key ?? label} className="flex items-baseline justify-between gap-3 py-1.5 text-[15px]">
      <dt className="text-[#475569]">{label}</dt>
      <dd className="fa-nums shrink-0 font-semibold text-[#0f172a]">{amount === null ? NO_PRICE : jmd(amount)}</dd>
    </div>
  );
  const count = many(total.vehicles, 'vehicle');
  const both = new Set(total.steps.map((s) => s.serviceLine)).size > 1;
  const flat = total.lines.filter((l) => l.charged === 'flat');
  const least = total.vehiclesMinor !== null && total.minMinor > total.vehiclesMinor;
  return (
    <section className="drop-shadow-[0_14px_20px_rgba(13,148,136,0.14)]" aria-label={title}>
      <div className="pk-torn rounded-t-[20px] bg-white px-5 pb-8 pt-5">
        <h3 className="mb-2 text-[18px] font-bold text-[#0f172a]">{title}</h3>
        <dl>
          {total.vehiclesMinor === null ? row(count, null) : least ? row(`Smallest monthly bill, ${count}`, total.minMinor) : flat.length ? flat.map((l) => row('One amount', l.priceMinor, l.packageId)) : total.steps.length ? total.steps.map((s, i) => row(`${both && s.serviceLine ? `${SERVICE_NAME[s.serviceLine]}, ` : ''}${many(s.vehicles, 'vehicle')} × ${jmd(s.eachMinor)}`, s.minor, String(i))) : row(count, 0)}
          {total.extras.map((e) => row(`${e.name}${e.chargedBy === 'company' || e.priceMinor === null ? '' : `, ${many(e.count, CHARGE[e.chargedBy].one)} × ${jmd(e.priceMinor)}`}`, e.totalMinor, e.key))}
          {reads > 0 ? row(`${reads.toLocaleString('en-US')} more photo reads`, total.readsMinor) : null}
        </dl>
        <div aria-hidden className="my-3 border-t border-dashed border-[#cbd5e1]" />
        <p className="fa-head fa-nums text-[32px] font-extrabold leading-10 tracking-[-0.02em] text-[#0f172a]" data-testid="bill-total">{total.totalMinor === null ? NO_PRICE : jmd(total.totalMinor)}</p>
        {foot}
        {total.countedOn ? <p className="mt-1 text-[13px] text-[#64748b]">Vehicles counted {dayWords(total.countedOn)}</p> : null}
      </div>
    </section>
  );
}
export const extraPrice = (p: number | null, by: string) => (p === null ? NO_PRICE : `${jmd(p)}${CHARGE[by]?.each ?? ''} a month`);

/* ── Page states ───────────────────────────────────────────────────────────── */

export function BoxesLoading({ n = 3, tall = 260 }: { n?: number; tall?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="fa-card overflow-hidden !rounded-[24px]" style={{ height: tall }}>
          <div className="fa-shimmer h-[72px]" />
          <div className="flex gap-3 p-5">{[0, 1, 2, 3].map((k) => <div key={k} className="fa-shimmer h-12 w-12 rounded-[14px]" />)}</div>
        </div>
      ))}
    </div>
  );
}
/** One wide button in a solid white bar at the foot of a phone page. */
export function PhoneFoot({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#e2e8f0] bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 [&_button]:h-[52px] [&_button]:w-full">{children}</div>;
}
