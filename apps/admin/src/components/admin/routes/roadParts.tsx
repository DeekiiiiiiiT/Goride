import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Check, LoaderCircle, Search, WifiOff, X } from "lucide-react";
import { PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { leave } from "./leave";
import { useRoadQuery, words, type State, type Taxi, type Town } from "./roadApi";
import { isBus, STATE } from "./roadFormat";

export type Go = (next: Record<string, string>) => void;
export const TAXI = { icon: "taxi", colour: "#fef3c7" }, BUS = { icon: "minibus", colour: "#dbe6ff" }, STAND = { icon: "bus-stop", colour: "#dcf5e7" }, CENTRE = { icon: "office-building", colour: "#dbe6ff" };
export const kindLook = (type: string, taxis?: Taxi[]) => (isBus(type, taxis) ? BUS : TAXI);

export const Line = ({ bus, tall }: { bus?: boolean; tall?: boolean }) => <span className={`pr-line${tall ? " pr-tall" : ""}`} data-bus={bus || undefined} aria-hidden="true" />;
export const StateChip = ({ state, waiting }: { state: State; waiting?: boolean }) => <><span className={`pm-chip ${STATE[state][1]}`}>{STATE[state][0]}</span>{waiting ? <span className="pm-chip pm-chip-wait">New fare</span> : null}</>;
export const Btn = ({ kind = "", busy, icon, children, ...rest }: { kind?: "main" | "stop" | "stopmain" | ""; busy?: boolean; icon?: ReactNode; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...rest} className={`pm-btn${kind ? ` pm-btn-${kind}` : ""} ${rest.className || ""}`} disabled={busy || rest.disabled}>{busy ? <LoaderCircle size={18} className="pm-turn" aria-hidden="true" /> : icon}{children}</button>
);

export function Head({ title, back, picture, chips, side }: { title: string; back?: () => void; picture?: ReactNode; chips?: ReactNode; side?: ReactNode }) {
  return (
    <header className="pm-head pr-head">
      <div className="pm-titlerow">
        {back ? <button type="button" className="pm-iconbtn pm-round" aria-label="Back" onClick={() => leave(back)}><ArrowLeft size={20} /></button> : null}
        {picture}
        <h1>{title}</h1>{chips}
      </div>
      {side ? <div className="pm-headside">{side}</div> : null}
    </header>
  );
}
/** The page's one main button: at the top on a wide screen, always in reach at the bottom of a phone. */
export const Foot = ({ children }: { children: ReactNode }) => <div className="pr-foot">{children}</div>;

export function Loading({ rows = 4 }: { rows?: number }) {
  return <div className="pm-rowskels" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="pm-skel" />)}</div>;
}
export function Empty({ title, text, icon = WORK_ICON.allDone, children }: { title: string; text?: string; icon?: string; children?: ReactNode }) {
  return <section className="pm-panel pm-empty"><PlaceIcon name={icon} colour="#d5e8d4" size="hero" /><h2>{title}</h2>{text ? <p>{text}</p> : null}{children}</section>;
}
type Asked = { isError: boolean; isFetching: boolean; refetch: () => unknown; data?: unknown; error?: unknown };
/** Loading, couldn't load, or what is there with a note that it may be old. */
export function Shown({ query, rows, children }: { query: Asked; rows?: number; children: ReactNode }) {
  if (query.data === undefined) return query.isError ? (
    <section className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h2>{navigator.onLine ? words(query.error) : "No signal"}</h2><Btn kind="main" busy={query.isFetching} onClick={() => void query.refetch()}>Try again</Btn></section>
  ) : <Loading rows={rows} />;
  return <>{children}{query.isError ? <div className="pm-float" role="status"><WifiOff size={18} aria-hidden="true" /><span>{navigator.onLine ? "Couldn't refresh" : "No signal"}</span><button type="button" className="pm-btn" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</button></div> : null}</>;
}
export function Note({ text, onClose }: { text: string; onClose: () => void }) {
  useEffect(() => { const wait = window.setTimeout(onClose, 6000); return () => window.clearTimeout(wait); }, [text, onClose]);
  return <div className="pm-float pm-float-ok" role="status"><Check size={18} aria-hidden="true" /><span>{text}</span><button type="button" className="pm-iconbtn" aria-label="Close" onClick={onClose}><X size={18} /></button></div>;
}
export function Confirm({ title, text, yes, stop, reason, run, onClose }: { title: string; text?: string; yes: string; stop?: boolean; /** Asks why first. The words are kept, and shown to whoever sent it. */ reason?: { label: string; quick: string[] }; run: (reason: string) => Promise<unknown>; onClose: () => void }) {
  const [why, setWhy] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async () => { setBusy(true); setError(""); try { await run(why.trim()); onClose(); } catch (err) { setError(words(err)); setBusy(false); } };
  return (
    <Popup title={title} busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Cancel</Btn><Btn kind={stop ? "stopmain" : "main"} busy={busy} disabled={Boolean(reason) && why.trim().length < 3} onClick={() => void go()}>{yes}</Btn></>}>
      {text ? <p>{text}</p> : null}
      {reason ? <><div className="pm-chipset">{reason.quick.map((q) => <button key={q} type="button" className="pm-pickchip" aria-pressed={why === q} onClick={() => setWhy(q)}>{q}</button>)}</div>
        <label className="pm-field"><span>{reason.label}</span><input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></label></> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

/** Type two letters, pick a town. */
export function TownPicker({ country, title, start = "", onPick, onClose }: { country: string; title: string; start?: string; onPick: (town: Town) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(start), [text, setText] = useState(start);
  useEffect(() => { const wait = window.setTimeout(() => setText(typed.trim()), 250); return () => window.clearTimeout(wait); }, [typed]);
  const found = useRoadQuery<{ towns: Town[] }>(`/towns?country=${country}&q=${encodeURIComponent(text)}`);
  return (
    <Popup title={title} full onClose={onClose}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a town" placeholder="Search a town" value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {found.isError ? <p className="pm-error" role="alert">{words(found.error)}</p> : !found.data ? <Loading rows={3} /> : found.data.towns.length ? (
        <ul className="pm-pickrows" aria-label="Towns">{found.data.towns.map((t) => <li key={t.id}><button type="button" className="pm-row" onClick={() => onPick(t)}><PlaceIcon name="cityscape" /><span className="pm-itemtext"><strong>{t.name}</strong>{t.area ? <small>{t.area}</small> : null}</span></button></li>)}</ul>
      ) : <div className="pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No town by that name</h3><p>Towns come from the Map page</p></div>}
    </Popup>
  );
}

export function KindTiles({ taxis, value, onPick }: { taxis: Taxi[]; value: string; onPick: (slug: string) => void }) {
  return <div className="pr-kinds" role="group" aria-label="Kind of taxi">{taxis.map((t) => { const look = kindLook(t.slug, taxis); return <button key={t.slug} type="button" className="pm-pick" aria-pressed={value === t.slug} onClick={() => onPick(t.slug)}><PlaceIcon name={look.icon} colour={look.colour} size="type" /><span>{t.name}</span>{value === t.slug ? <Check className="pm-pickon" aria-hidden="true" /> : null}</button>; })}</div>;
}
export function MoneyBox({ label, sign, value, onChange, note, hideLabel }: { label: string; sign: string; value: string; onChange: (value: string) => void; note?: string; hideLabel?: boolean }) {
  return <label className="pm-field"><span className={hideLabel ? "sr-only" : undefined}>{label}</span><span className="pr-money"><b aria-hidden="true">{sign}</b><input inputMode="decimal" value={value} placeholder="0" onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, "").slice(0, 9))} /></span>{note ? <small>{note}</small> : null}</label>;
}
/** A typed fare: a number, "" for none, or null when it isn't one. */
export const fareOf = (typed: string) => (typed.trim() === "" ? "" : Number(typed) > 0 && Number(typed) < 1_000_000 ? Math.round(Number(typed) * 100) / 100 : null);
