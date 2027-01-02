import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { Look } from './kinds';
import { smallLogo } from './picture';

/** The building blocks of every Roam Plug screen, in the "Transit signs" look (look.css). */
export function Icon({ name, fill }: { name: string; fill?: boolean }) {
  // Not in the icon font.
  if (name === 'bookmark') return <svg aria-hidden="true" className="rp-ico rp-svg" width="1em" height="1em" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" /></svg>;
  if (name === 'verified') return <svg aria-hidden="true" className="rp-ico rp-svg" width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor"><path d="m23 12-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z" /></svg>;
  const turned = name === 'expand_less' ? 'expand_more' : name === 'chevron_left' ? 'chevron_right' : null;
  return <span aria-hidden="true" className="material-symbols-outlined rp-ico" style={fill ? { fontVariationSettings: "'FILL' 1" } : turned ? { transform: 'rotate(180deg)' } : undefined}>{turned || name}</span>;
}
export const Picture = ({ icon }: { icon: string }) => <img src={`${import.meta.env.BASE_URL}icons/${icon.includes('/') ? icon : `places/${icon}`}.svg`} alt="" draggable={false} />;
export const Tile = ({ look, size = '' }: { look: Pick<Look, 'icon' | 'tint'>; size?: '' | 's28' | 's56' | 's64' }) => <span aria-hidden="true" className={`rp-tile ${size}`} style={{ background: `var(--${look.tint})` }}><Picture icon={look.icon} /></span>;
/** A place's own logo when it has one, else the picture for its kind. */
export function Face({ look, logo, size = '' }: { look: Pick<Look, 'icon' | 'tint'>; logo?: string | null; size?: '' | 's28' | 's56' | 's64' }) {
  const [bad, setBad] = useState<string | null>(null);
  return logo && bad !== logo ? <span aria-hidden="true" className={`rp-tile logo ${size}`}><img src={smallLogo(logo)} alt="" draggable={false} decoding="async" onError={() => setBad(logo)} /></span> : <Tile look={look} size={size} />;
}

export const Round = ({ icon, label, onClick, kind = '', fill, pressed, off }: { icon: string; label: string; onClick: () => void; kind?: '' | 'float' | 'main' | 'soft' | 'out' | 'edge'; fill?: boolean; pressed?: boolean; off?: boolean }) => <button type="button" disabled={off} aria-label={label} aria-pressed={pressed} className={`rp-round ${kind}`} onClick={onClick}><Icon name={icon} fill={fill} /></button>;
type BtnProps = { icon?: string; children?: ReactNode; label?: string; kind?: string; busy?: boolean; onClick?: () => void; submit?: boolean };
/** One solid button on a screen; the others are `kind="second"`. */
export const Btn = ({ icon, children, label, kind = '', busy, onClick, submit }: BtnProps) => <button type={submit ? 'submit' : 'button'} aria-label={label} aria-busy={busy || undefined} disabled={busy} className={`rp-btn ${kind}`} onClick={onClick}>{icon ? <Icon name={icon} /> : null}{children}</button>;
export const LinkBtn = ({ icon, children, label, kind = '', href, onClick }: Omit<BtnProps, 'busy' | 'submit'> & { href: string }) => <a aria-label={label} className={`rp-btn ${kind}`} href={href} onClick={onClick} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{icon ? <Icon name={icon} /> : null}{children}</a>;

/** How far down each page was left, so Back returns there. */
const leftAt = new Map<string, number>();
export function useKeepsPlace(ready = true) {
  const box = useRef<HTMLDivElement>(null);
  const at = useLocation(); const how = useNavigationType(); const done = useRef('');
  useLayoutEffect(() => {
    const el = box.current; const key = at.pathname + at.search;
    if (!el || !ready || done.current === key) return;
    const was = how === 'POP' ? leftAt.get(key) : 0;
    if (!done.current && was) el.scrollTop = was;
    done.current = key;
  });
  return { ref: box, onScroll: () => { if (box.current && done.current) leftAt.set(done.current, box.current.scrollTop); } };
}

/** Back the way the person came. A page opened from a link goes to `to` instead. */
export function useBack(to = '/home') {
  const navigate = useNavigate();
  return useCallback(() => { if (Number(window.history.state?.idx) > 0) navigate(-1); else navigate(to, { replace: true }); }, [navigate, to]);
}

export function Screen({ name, title, back, right, top, under, foot, col, plain, ready = true, children }: {
  name: string; title?: string; /** Where Back goes when there is nothing to go back to, or what it does. */ back?: string | (() => void); right?: ReactNode; /** In place of the title. */ top?: ReactNode; under?: ReactNode; foot?: ReactNode; col?: boolean; plain?: boolean; ready?: boolean; children: ReactNode;
}) {
  const goBack = useBack(typeof back === 'string' ? back : undefined);
  const keeps = useKeepsPlace(ready);
  return (
    <div className="rp-screen" data-plug-screen={name} data-filled={ready ? '1' : undefined}>
      <header className={`rp-top ${back ? 'back' : ''}`}>
        {back ? <Round icon="arrow_back" label="Go back" onClick={typeof back === 'string' ? goBack : back} /> : null}
        {top || <h1 className={(title || '').length > 24 ? 'long' : ''}>{title}</h1>}
        {right}
      </header>
      {under}
      <main ref={keeps.ref} onScroll={keeps.onScroll} className={`rp-body ${plain ? 'plain' : ''}`}>{children}</main>
      {foot ? <footer className={`rp-foot ${col ? 'col' : ''}`}>{foot}</footer> : null}<div className="rp-sys" aria-hidden="true" />
    </div>
  );
}

/** What a page says when there is nothing to list, or it couldn't be loaded. */
export const Say = ({ icon, look, title, alert, children }: { icon?: string; look?: Pick<Look, 'icon' | 'tint'>; title: string; alert?: boolean; children?: ReactNode }) => (
  <div className="rp-say" role={alert ? 'alert' : undefined}>
    <span className="mark" style={look ? { background: `var(--${look.tint})` } : undefined}>{look ? <Picture icon={look.icon} /> : <Icon name={icon || 'info'} />}</span>
    <h2>{title}</h2>{children}
  </div>
);
export const Failed = ({ title, again }: { title: string; again: () => void }) => <Say alert icon="cloud_off" title={navigator.onLine ? title : 'No signal'}><Btn kind="second" icon="refresh" onClick={again}>Try again</Btn></Say>;
export const Waiting = ({ rows = 4, label, tall = 60 }: { rows?: number; label: string; tall?: number }) => <div role="status" aria-label={label} className="rp-stack" style={{ paddingTop: 8 }}>{Array.from({ length: rows }, (_, n) => <div key={n} className="rp-bone" style={{ height: tall }} />)}</div>;

/** A sheet is a step in the phone's history, so Back closes only it. */
export function useSheet<T extends string>() {
  const navigate = useNavigate(); const at = useLocation(); const leaving = useRef(false), after = useRef<(() => void) | null>(null);
  const open = (at.state as { sheet?: T } | null)?.sheet || null;
  useEffect(() => { leaving.current = false; const then = after.current; after.current = null; if (!open) then?.(); }, [open]);
  return {
    open,
    show: (sheet: T) => navigate({ pathname: at.pathname, search: at.search }, { state: { ...(at.state as object | null), sheet }, replace: Boolean(open) }),
    // Two quick taps are one step back, not two.
    close: () => { if (leaving.current) return; leaving.current = true; navigate(-1); },
    /** For what changes the page's address: a phone can take a moment to step back, and that step would undo it. */
    closeThen: (then: () => void) => { after.current = then; if (leaving.current) return; leaving.current = true; navigate(-1); },
  };
}
export type SheetOf<T extends string> = ReturnType<typeof useSheet<T>>;
export function Sheet({ title, sub, art, onClose, foot, col, children }: { title: string; sub?: string; /** A drawing above the title. */ art?: ReactNode; onClose: () => void; foot?: ReactNode; /** One button above the other. */ col?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const shut = useRef(onClose); shut.current = onClose;
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') shut.current();
      if (event.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input')];
      const first = all[0], last = all[all.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); was?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <>
      <div className="rp-shade" onClick={onClose} />
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="rp-sheet" style={{ outline: 'none' }}>
        <div className="rp-grab" />
        <header className={art ? 'bare' : undefined}>{art ? null : <div><h2>{title}</h2>{sub ? <p className="rp-sub">{sub}</p> : null}</div>}<Round icon="close" label="Close" kind="soft" onClick={onClose} /></header>
        {art ? <div className="pic">{art}</div> : null}
        <div className="inner">{art ? <h2>{title}</h2> : null}{children}</div>
        {foot ? <footer className={`rp-foot ${col ? 'col' : ''}`}>{foot}</footer> : null}
      </div>
    </>
  );
}

export const Pill = ({ on, children, onClick, look, logo }: { on: boolean; children: ReactNode; onClick: () => void; look?: Look; logo?: string | null }) => <button type="button" aria-pressed={on} className={`rp-pill ${look ? 'pic' : ''}`} style={look ? { paddingLeft: 10 } : undefined} onClick={onClick}>{look ? <Face look={look} logo={logo} size="s28" /> : null}{children}</button>;
export const Tick = () => <span className="rp-tick"><Icon name="check" /></span>;
export const ServiceBtn = ({ look, on, onClick }: { look: Look; on: boolean; onClick: () => void }) => <button type="button" aria-pressed={on} className="rp-service" onClick={onClick}><Tile look={look} size="s56" />{look.label}{on ? <Tick /> : null}</button>;

export function Field({ label, value, onChange, type = 'text', prefix, placeholder, mode, auto, max = 80, bad, focus, hint }: { label: string; value: string; onChange: (v: string) => void; type?: string; prefix?: string; placeholder?: string; mode?: 'decimal' | 'email' | 'search'; auto?: string; max?: number; bad?: boolean; focus?: boolean; hint?: string }) {
  const [seen, setSeen] = useState(false); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) input.current?.focus({ preventScroll: true }); }, [focus]);
  return (
    <label className="rp-field"><span>{label}{hint ? <small style={{ float: 'right', color: 'var(--app-muted)', fontWeight: 400, fontSize: 14 }}>{hint}</small> : null}</span>
      <span className={`rp-input ${bad ? 'bad' : ''}`}>{prefix ? <b>{prefix}</b> : null}
        <input ref={input} type={type === 'password' && seen ? 'text' : type} aria-label={label} aria-invalid={bad || undefined} inputMode={mode} autoComplete={auto || 'off'} autoCapitalize={type === 'text' && !mode ? undefined : 'none'} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
        {type === 'password' ? <Round icon={seen ? 'visibility_off' : 'visibility'} label={seen ? 'Hide the password' : 'Show the password'} onClick={() => setSeen(!seen)} /> : null}</span></label>
  );
}
export function SearchField({ value, onChange, label, onClose, focus = true }: { value: string; onChange: (v: string) => void; label: string; onClose?: () => void; /** Ready to type in when the page opens. */ focus?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const first = useRef(focus);
  useEffect(() => { if (first.current) input.current?.focus({ preventScroll: true }); }, []);
  return <div className="rp-input" style={{ flex: 1, minWidth: 0, marginRight: 8 }}><input ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" maxLength={80} aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.blur(); }} />{value || onClose ? <Round icon="close" label="Clear search" onClick={() => { if (value) { onChange(''); input.current?.focus(); } else onClose?.(); }} /> : null}</div>;
}

let tell: ((text: string) => void) | null = null;
export const toast = (text: string) => tell?.(text);
export function Toasts() {
  const [text, setText] = useState('');
  useEffect(() => { let t = 0; tell = (next) => { window.clearTimeout(t); setText(next); t = window.setTimeout(() => setText(''), 4000); }; return () => { tell = null; window.clearTimeout(t); }; }, []);
  return <div role="status" aria-live="polite">{text ? <div className="rp-toast">{text}</div> : null}</div>;
}
/** The words that were typed, marked inside a name. */
export function Marked({ text, q }: { text: string; q: string }) {
  const at = q.trim() ? text.toLowerCase().indexOf(q.trim().toLowerCase()) : -1;
  return at < 0 ? <>{text}</> : <>{text.slice(0, at)}<span style={{ color: 'var(--app-primary)' }}>{text.slice(at, at + q.trim().length)}</span>{text.slice(at + q.trim().length)}</>;
}
