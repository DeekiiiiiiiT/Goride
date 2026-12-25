import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight, Ellipsis, Info, Shapes, X, type LucideIcon } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { areaColour, partPicture } from "./scheduleWords";

const SIZE = { peek: [28, 20], small: [36, 24], row: [44, 30], type: [56, 38], hero: [72, 50] } as const;
type Size = keyof typeof SIZE;

/** A part's colour picture on its area's tile, always beside its name. */
export function PartIcon({ code, area, size = "row" }: { code: string | null | undefined; area: string | null | undefined; size?: Size }) {
  const [tile, icon] = SIZE[size];
  const name = partPicture(code, area);
  return (
    <span className={`pm-tile pm-tile-${size}${name ? "" : " pm-tile-none"}`} style={{ width: tile, height: tile, "--pm-group": areaColour(area) } as CSSProperties} aria-hidden="true">
      {name ? <img src={`/icons/parts/${name}.svg`} alt="" width={icon} height={icon} /> : <Shapes size={Math.round(icon * 0.8)} />}
    </span>
  );
}

/** The section's one switch: two or three choices side by side. */
export function Switch({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string; icon?: LucideIcon; tone?: "warm" }>; onChange: (id: string) => void }) {
  return (
    <div className="pm-tabs ss-switch" role="group" aria-label={label}>
      {options.map(({ id, label: text, icon: Icon, tone }) => (
        <button key={id} type="button" className="pm-tab" data-tone={tone} aria-pressed={value === id} onClick={() => { if (value !== id) onChange(id); }}>
          {Icon ? <Icon size={18} aria-hidden="true" /> : null}{text}
        </button>
      ))}
    </div>
  );
}

export type MoreItem = { icon: LucideIcon; label: string; onClick: () => void; stop?: boolean };
/** Three dots: a small menu on a wide screen, a sheet from the bottom on a phone. */
export function More({ items, up }: { items: MoreItem[]; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopImmediatePropagation(); setOpen(false); button.current?.focus(); } };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [open]);
  if (!items.length) return null;
  return (
    <div className="pm-add">
      <button ref={button} type="button" className="pm-iconbtn pm-round" aria-label="More" aria-expanded={open} onClick={() => setOpen(!open)}><Ellipsis size={20} /></button>
      {open ? <><div className="pm-scrim" onClick={() => setOpen(false)} /><div className={`pm-menu${up ? " pm-menu-up" : ""}`}>
        {items.map(({ icon: Icon, label, onClick, stop }) => <button key={label} type="button" className={stop ? "ss-danger" : undefined} onClick={() => { setOpen(false); onClick(); }}><Icon size={20} aria-hidden="true" />{label}</button>)}
      </div></> : null}
    </div>
  );
}

/** Help text behind a small (i), so the page stays light on words. */
export function Hint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="ss-hint">
      <button type="button" className="pm-iconbtn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} onBlur={() => setOpen(false)}><Info size={18} /></button>
      {open ? <span role="note">{children}</span> : null}
    </span>
  );
}

export function Loading({ rows = 6, cards = 0 }: { rows?: number; cards?: number }) {
  return (
    <div role="status" aria-label="Loading" className="pm-rowskels">
      {cards ? <div className="ss-cards" style={{ "--ss-cols": cards } as CSSProperties}>{Array.from({ length: cards }, (_, i) => <div key={i} className="pm-skel" />)}</div> : null}
      {Array.from({ length: rows }, (_, i) => <div key={i} className="pm-skel" />)}
    </div>
  );
}

export function Failed({ what, busy, onRetry }: { what: string; busy?: boolean; onRetry: () => void }) {
  return (
    <section className="pm-panel pm-empty" role="alert">
      <PlaceIcon name="electric-plug" colour="#f8cecc" size="hero" />
      <h2>Couldn&apos;t load {what}</h2><p>Nothing was changed</p>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={onRetry}>Try again</button>
    </section>
  );
}

export function Empty({ icon, colour, title, line, children }: { icon: string; colour?: string; title: string; line?: string; children?: ReactNode }) {
  return <section className="pm-panel pm-empty"><PlaceIcon name={icon} colour={colour} size="hero" /><h2>{title}</h2>{line ? <p>{line}</p> : null}{children}</section>;
}

/** "Offline, showing 10:40 AM" over the page; it never pushes the page down. */
export function Stale({ query }: { query: { data?: unknown; isError: boolean; dataUpdatedAt: number; refetch: () => unknown } }) {
  if (!query.data || !query.isError) return null;
  const at = new Date(query.dataUpdatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return <div className="pm-float ss-offline" role="status"><span>{navigator.onLine ? "Couldn't refresh" : "Offline"} · showing {at}</span><button type="button" className="pm-btn" onClick={() => void query.refetch()}>Retry</button></div>;
}

export function Notice({ text, bad, onClose }: { text: string; bad?: boolean; onClose: () => void }) {
  return <div className={`pm-float${bad ? "" : " pm-float-ok"}`} role={bad ? "alert" : "status"}><span>{text}</span><button type="button" className="pm-iconbtn" aria-label="Close message" onClick={onClose}><X size={18} /></button></div>;
}

let counted = false;
/** Counts up once, the first time the section opens. Still when motion is off. */
export function CountUp({ to }: { to: number }) {
  const still = counted || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [now, setNow] = useState(still ? to : 0);
  const from = useRef(now);
  useEffect(() => {
    if (from.current === to) { setNow(to); return; }
    const begin = performance.now(), start = from.current;
    let frame = 0;
    const tick = (t: number) => {
      const part = Math.min(1, Math.max(0, (t - begin) / 450));
      setNow(Math.round(start + (to - start) * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(tick);
      else { from.current = to; counted = true; }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{now.toLocaleString("en-US")}</>;
}

export function NumberCard({ icon, colour, count, label, on, onClick }: { icon: string; colour?: string; count: number; label: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="pm-panel pm-countcard" aria-pressed={on} aria-label={`${label}: ${count}`} onClick={onClick}>
      <PlaceIcon name={icon} colour={colour} /><span><strong><CountUp to={count} /></strong>{label}</span>
    </button>
  );
}

export const Chevron = () => <ChevronRight size={18} className="pm-chev" aria-hidden="true" />;

export const HardUseIcon = () => <span className="pm-tile pm-tile-row" style={{ width: 44, height: 44, "--pm-group": "#fff2cc" } as CSSProperties} aria-hidden="true"><img src="/icons/parts/hard-use.svg" alt="" width={30} height={30} /></span>;
