import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, LoaderCircle, Search, Trash2, WifiOff, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { road, type Town } from "./roadApi";
import { Btn, CENTRE, Confirm, Loading, STAND } from "./roadParts";
import { standPhotoUrl } from "./standPhoto";
import { deletePin, keepKit, keptKit, savePin, sendPins, usePins, type Kit, type KitStand, type Pin } from "./pins";
import type { Page } from "./RoutesSection";

export const plain = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/\bst\b\.?/g, "saint").replace(/\bmt\b\.?/g, "mount").replace(/[^a-z0-9]/g, "");
export const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
const SAYS = { draft: ["Not finished", ""], waiting: ["Waiting to send", "pm-chip-wait"], asked: ["Same stand?", "pm-chip-wait"], refused: ["Needs a look", "pm-chip-wait"], sent: ["Saved", "pm-chip-used"] } as const;
/** A stand is called after where its taxis go. */
export const taxisTo = (place: string) => `${place.slice(0, 74)} taxis`;
export const standsWord = (n: number) => (n ? `${n} ${n === 1 ? "stand" : "stands"}` : "No stands yet");

/** The towns and routes, kept on the phone for when there is no signal. */
export function useKit(country: string) {
  return useQuery({
    queryKey: ["road", "kit", country], networkMode: "always", retry: 0, staleTime: 5 * 60_000,
    queryFn: async () => {
      try { const { kit } = await road<{ kit: Kit }>(`/stand-kit?country=${country}`); void keepKit(country, kit); return kit; }
      catch (err) { const kept = await keptKit(country); if (kept) return kept; throw err; }
    },
  });
}

/** The phone's location, the best of up to 20 seconds. A pin moved by hand stops it. */
export function useSpot(auto: boolean, onSpot: (at: { lat: number; lng: number }, accuracy: number) => void) {
  const [on, setOn] = useState(false), [error, setError] = useState(""), watch = useRef<number | null>(null), wait = useRef(0), best = useRef(Infinity), tell = useRef(onSpot);
  tell.current = onSpot;
  const stop = () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); watch.current = null; window.clearTimeout(wait.current); setOn(false); };
  const start = () => {
    stop(); setError(""); best.current = Infinity;
    if (!navigator.geolocation) { setError("This phone can't share its location. Tap the map instead"); return; }
    setOn(true);
    watch.current = navigator.geolocation.watchPosition((p) => {
      if (p.coords.accuracy < best.current) { best.current = p.coords.accuracy; tell.current({ lat: Number(p.coords.latitude.toFixed(7)), lng: Number(p.coords.longitude.toFixed(7)) }, Math.max(1, Math.round(p.coords.accuracy))); }
      if (p.coords.accuracy <= 8) stop();
    }, (e) => { if (best.current === Infinity) setError(e.code === 1 ? "Location is off for Dominion. Turn it on, or tap the map" : "Couldn't find you. Try again, or tap the map"); stop(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
    wait.current = window.setTimeout(() => { if (best.current === Infinity) setError("Couldn't find you. Try again, or tap the map"); stop(); }, 20_000);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (auto) start(); return stop; }, []);
  return { on, error, start, stop };
}

/** What still has to reach Dominion. */
export function Waiting({ fresh }: Pick<Page, "fresh">) {
  const { pins, centres, sending, full, stuck } = usePins(), waiting = (pins || []).filter((p) => p.state === "waiting").length + centres.filter((c) => !c.why).length;
  return (
    <>
      {full ? <p className="pm-warn" role="alert"><span>This phone can't keep stands. Stay on this page until each one is saved</span></p> : null}
      {waiting && !sending ? <div className="pm-warn" role="status"><WifiOff size={18} aria-hidden="true" /><span>{stuck || `${waiting} waiting for signal. Keep Dominion open`}</span><Btn onClick={() => void sendPins(fresh)}>Send now</Btn></div> : null}
    </>
  );
}

export function DeletePin({ pin, say, onClose }: { pin: Pin; say: (text: string) => void; onClose: () => void }) {
  return <Confirm title={`Delete ${pin.name.trim() || "this stand"}?`} text={pin.tried ? "It may already be saved in Dominion. This only takes it off this phone." : "It was never sent, so it can't be brought back."} yes="Delete" stop onClose={onClose} run={async () => { await deletePin(pin.key); say("Deleted"); }} />;
}

/** The stands still on this phone: finish one, answer its question, or delete it. */
export function PhoneStands({ pins, open, fresh, say }: Page & { pins: Pin[] }) {
  const { sending } = usePins(), [asking, setAsking] = useState(""), [deleting, setDeleting] = useState("");
  const asked = pins.find((p) => p.key === asking && p.state === "asked"), gone = pins.find((p) => p.key === deleting);
  if (!pins.length) return null;
  return (
    <>
      <ul className="pm-panel pr-list pr-withbin" aria-label="Stands on this phone">{pins.map((p) => <li key={p.key}><button type="button" disabled={sending === p.key} onClick={() => (p.state === "sent" ? open({ view: "stand", stand: p.stand! }) : p.state === "asked" ? setAsking(p.key) : open({ view: "pin", id: p.key, p: "1" }))}>
        {p.photos[0] ? <img className="pr-thumb" src={p.photos[0]} alt="" /> : <PlaceIcon name={STAND.icon} colour={STAND.colour} />}
        <span className="pr-names"><strong><span>{p.name.trim() || "New stand"}</span></strong><small>{p.goes.length ? `To ${p.goes.map((g) => g.name).join(", ")}` : p.centre ? "" : p.town?.name}</small>{p.state === "refused" ? <small className="pr-why">{p.why}</small> : null}</span>
        <span className={`pm-chip ${SAYS[p.state][1]}`}>{sending === p.key ? <><LoaderCircle size={14} className="pm-turn" aria-hidden="true" />Sending</> : SAYS[p.state][0]}</span></button>
        {p.state !== "sent" && sending !== p.key ? <button type="button" className="pm-iconbtn pm-round" aria-label={`Delete ${p.name.trim() || "this stand"}`} onClick={() => setDeleting(p.key)}><Trash2 size={20} /></button> : null}</li>)}</ul>
      {asked ? <SameStand pin={asked} onEdit={() => { setAsking(""); open({ view: "pin", id: asked.key, p: "1" }); }} onClose={() => setAsking("")} answer={(next) => { savePin({ ...asked, ...next, state: "waiting", near: undefined }); setAsking(""); void sendPins(fresh); }} /> : null}
      {gone ? <DeletePin pin={gone} say={say} onClose={() => setDeleting("")} /> : null}
    </>
  );
}

/** Every town, nearest to the pin first. Works with no signal. */
export function TownList({ kit, at, onPick, onClose }: { kit?: Kit; at: { lat: number; lng: number } | null; onPick: (town: Town) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(""), text = plain(typed);
  const towns = !kit ? null : kit.towns.filter((t) => plain(t.name).includes(text)).sort((a, b) => Number(plain(b.name).startsWith(text)) - Number(plain(a.name).startsWith(text)) || (at ? metres(at, a) - metres(at, b) : a.name.localeCompare(b.name))).slice(0, 30);
  return (
    <Popup title="Town" full onClose={onClose}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a town" placeholder="Search a town" maxLength={80} value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {!towns ? <Loading rows={3} /> : towns.length ? <ul className="pm-pickrows" aria-label="Towns">{towns.map((t) => <li key={t.id}><button type="button" className="pm-row" onClick={() => onPick(t)}><PlaceIcon name="cityscape" /><span className="pm-itemtext"><strong>{t.name}</strong>{t.area ? <small>{t.area}</small> : null}</span></button></li>)}</ul>
        : <div className="pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No town by that name</h3></div>}
    </Popup>
  );
}

export function CentrePicker({ centres, value, onPick, onNew, onClose }: { centres: NonNullable<Kit["centres"]>; value?: string; onPick: (key: string) => void; onNew?: () => void; onClose: () => void }) {
  const row = (key: string, name: string, sub: string, look: { icon: string; colour: string }) => <li key={key}><button type="button" className="pm-row" aria-pressed={value === key} onClick={() => onPick(key)}><PlaceIcon name={look.icon} colour={look.colour} /><span className="pm-itemtext"><strong>{name}</strong>{sub ? <small>{sub}</small> : null}</span>{value === key ? <Check size={20} aria-hidden="true" /> : null}</button></li>;
  return <Popup title="Transport centre" full onClose={onClose} footer={onNew ? <Btn kind="main" onClick={onNew}>New transport centre</Btn> : undefined}><ul className="pm-pickrows" aria-label="Transport centres">{centres.map((c) => row(c.key, c.name, c.town.name, CENTRE))}{row("", "None. On the roadside", "", STAND)}</ul></Popup>;
}

export function SavedStands({ stands, open }: { stands: KitStand[]; open: Page["open"] }) {
  return <ul className="pm-panel pr-list" aria-label="Saved stands">{stands.map((s) => <li key={s.id}><button type="button" onClick={() => open({ view: "stand", stand: s.id })}><PlaceIcon name={STAND.icon} colour={STAND.colour} />
    <span className="pr-names"><strong><span>{s.name}</span></strong><small>{s.goes.length ? `To ${s.goes.join(", ")}` : "No places yet"}</small></span><ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul>;
}

/** Another stand within 50 m. Only the person standing there knows. */
function SameStand({ pin, answer, onEdit, onClose }: { pin: Pin; answer: (next: Partial<Pin>) => void; onEdit: () => void; onClose: () => void }) {
  return (
    <Popup title="Is it the same stand?" full width={560} onClose={onClose} footer={<><Btn onClick={onEdit}>Change it</Btn><Btn kind="main" onClick={() => answer({ different: [...new Set([...pin.different, ...pin.near!.map((n) => n.id)])], into: undefined })}>It's a different stand</Btn></>}>
      <p>You pinned <strong>{pin.name.trim()}</strong>. {pin.near!.length === 1 ? "This one is" : "These are"} close by:</p>
      <ul className="pr-near" aria-label="Stands close by">{pin.near!.map((n) => <li key={n.id}>
        {n.photo ? <img src={standPhotoUrl(n.photo)} alt={`The stand at ${n.name}`} onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <PlaceIcon name={STAND.icon} colour={STAND.colour} />}
        <span className="pm-itemtext"><strong>{n.name}</strong><small>{[n.how, n.park ? `In ${n.park}` : null, `${n.metres} m away`].filter(Boolean).join(" · ")}</small></span>
        <Btn aria-label={`Same stand as ${n.name}`} onClick={() => answer({ into: n.id })}>Same stand</Btn></li>)}</ul>
    </Popup>
  );
}
