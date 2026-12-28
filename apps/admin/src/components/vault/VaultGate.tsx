import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Eye, EyeOff, TriangleAlert, WifiOff } from 'lucide-react';
import { vault, type VaultMood } from './vaultControl';
import { useOnline } from './useOnline';
import './vault.css';

const isPhone = () => window.innerWidth <= 700;

/**
 * Where a sign-in screen sits on the door: in the middle of it on a computer or tablet, a panel at the bottom of
 * the screen on a phone. It also tells the door what is going on.
 */
export function VaultGate({
  mood,
  busy = false,
  error = null,
  wide = false,
  bare = false,
  children,
  onSubmit,
}: {
  mood: VaultMood;
  busy?: boolean;
  /** A new error jolts the door. */
  error?: unknown;
  wide?: boolean;
  /** Nothing to fill in: only the door. */
  bare?: boolean;
  children?: ReactNode;
  onSubmit?: (e: FormEvent) => void;
}) {
  const hub = useRef<HTMLDivElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => { if (!bare) vault.door(); }, [bare]);
  useEffect(() => { vault.mood(mood); }, [mood]);
  useEffect(() => { vault.busy(busy); return () => vault.busy(false); }, [busy]);
  useEffect(() => { if (error) vault.refuse(); }, [error]);

  useLayoutEffect(() => {
    const el = hub.current;
    if (!el) return;
    const root = document.documentElement;
    const place = () => {
      // The on-screen keyboard covers part of the page on a phone: use what is really visible.
      const view = window.visualViewport;
      const W = window.innerWidth;
      const H = Math.round(view?.height ?? window.innerHeight);
      root.style.setProperty('--dv-vh', `${H}px`);
      root.style.setProperty('--dv-vt', `${Math.round(view?.offsetTop ?? 0)}px`);
      const full = window.innerHeight;
      const base = Math.max(248, Math.min(full * 0.284, 330));
      let next = { hubPx: wide ? Math.max(330, full * 0.37) : bare ? base * 0.86 : base, offY: 0 };
      if (isPhone()) {
        const r = Math.min(W * 0.3, 122);
        const top = H - el.offsetHeight;
        next = bare
          ? { hubPx: r * 1.15, offY: full * 0.04 }
          : { hubPx: r, offY: full / 2 - Math.max(r * 1.2, top / 2 + 4) };
      }
      root.style.setProperty('--dv-hubd', `${next.hubPx * 1.98}px`);
      root.style.setProperty('--dv-hy', `${-next.offY}px`);
      vault.place(next, !placed.current);
      placed.current = true;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [wide, bare]);

  const className = `dv-hub${wide ? ' is-wide' : ''}${bare ? ' is-bare' : ''}`;
  return (
    <div className="dv dv-gate" onFocus={() => vault.focus(true)} onBlur={() => vault.focus(false)} onInput={() => vault.key()}>
      <div ref={hub} className="dv-hubwrap">
        {onSubmit
          ? <form className={className} noValidate onSubmit={onSubmit}>{children}</form>
          : <div className={className}>{children}</div>}
      </div>
    </div>
  );
}

/** The step's name. It takes the focus when nothing else has it, so a screen reader says where you are. */
export function VaultHead({ title, step }: { title: string; step?: 1 | 2 }) {
  const name = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) name.current?.focus({ preventScroll: true }); }, [title]);
  return (
    <div className="dv-head">
      <h1 ref={name} tabIndex={-1}>{title}</h1>
      {step ? (
        <span className="dv-steps" role="img" aria-label={`Step ${step} of 2`}>
          <i className={step === 1 ? 'is-on' : 'is-done'} />
          <i className={step === 2 ? 'is-on' : ''} />
        </span>
      ) : null}
    </div>
  );
}

export function VaultNote({ kind, children }: { kind: 'bad' | 'warn' | 'good'; children: ReactNode }) {
  const Icon = kind === 'good' ? Check : kind === 'warn' ? WifiOff : TriangleAlert;
  return (
    <div id={kind === 'bad' ? 'dv-problem' : undefined} className={`dv-note is-${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>
      <Icon size={20} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** Puts the cursor in the first box on a computer. Phones would pop the keyboard up over the door. */
export function useFirstBox<T extends HTMLElement>() {
  const box = useRef<T>(null);
  useEffect(() => { if (!isPhone() && matchMedia('(hover: hover)').matches) box.current?.focus({ preventScroll: true }); }, []);
  return box;
}

export function VaultEmail({ value, onChange, invalid = false }: { value: string; onChange: (value: string) => void; invalid?: boolean }) {
  const box = useFirstBox<HTMLInputElement>();
  return (
    <div className="dv-field">
      <label htmlFor="email">Work email</label>
      <input ref={box} id="email" type="email" aria-invalid={invalid || undefined} aria-describedby={invalid ? 'dv-problem' : undefined} autoComplete="username" autoCapitalize="none" spellCheck={false} className="dv-input" value={value} onChange={(e) => onChange(e.target.value)} placeholder="you@example.com" />
    </div>
  );
}

export function VaultPassword({
  id,
  label,
  value,
  onChange,
  autoComplete,
  first = false,
  invalid = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  first?: boolean;
  invalid?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (first && !isPhone()) box.current?.focus({ preventScroll: true }); }, [first]);
  return (
    <div className="dv-field">
      <label htmlFor={id}>{label}</label>
      <input ref={box} id={id} type={shown ? 'text' : 'password'} aria-invalid={invalid || undefined} aria-describedby={invalid ? 'dv-problem' : undefined} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} className="dv-input has-peek" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="dv-peek" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((v) => !v)}>
        {shown ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
      </button>
    </div>
  );
}

/** One real box for the code (paste and phone suggestions work); the six squares are only drawn. */
export function VaultCode({ value, onChange, invalid = false }: { value: string; onChange: (value: string) => void; invalid?: boolean }) {
  const id = useId();
  const box = useFirstBox<HTMLInputElement>();
  return (
    <div className="dv-code">
      <label htmlFor={id} className="dv-sr">6-digit code</label>
      <input ref={box} id={id} inputMode="numeric" autoComplete="one-time-code" aria-invalid={invalid || undefined} aria-describedby={invalid ? 'dv-problem' : undefined} value={value} placeholder="6-digit code" onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      <div className="dv-digits" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i === Math.min(5, value.length) ? 'is-at' : ''}>{value[i] ? <b key={value[i]}>{value[i]}</b> : null}</span>
        ))}
      </div>
    </div>
  );
}

export function VaultGo({ busy, busyText = 'Checking', disabled, icon, children }: { busy?: boolean; busyText?: string; disabled?: boolean; icon?: ReactNode; children: ReactNode }) {
  return (
    <button type="submit" className="dv-btn is-go" disabled={busy || disabled} aria-busy={busy || undefined}>
      {busy ? <><span className="dv-spin" aria-hidden />{busyText}</> : <>{children}{icon}</>}
    </button>
  );
}

/** Said while the device has no internet. Goes away by itself when it is back. */
export function VaultNoSignal() {
  return useOnline() ? null : <VaultNote kind="warn">No signal. You need the internet to sign in.</VaultNote>;
}

/** A saved session is being picked up: only the door. Sign out appears if it takes unusually long. */
export function VaultOpening({ onSignOut }: { onSignOut?: () => void }) {
  return (
    <VaultGate mood="resume" bare>
      <p className="dv-sr" role="status">Opening Dominion</p>
      {onSignOut ? <button type="button" className="dv-btn dv-late" onClick={onSignOut}>Sign out</button> : null}
    </VaultGate>
  );
}
