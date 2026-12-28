import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronRight, LocateFixed, LoaderCircle, Pencil, Plus, Search, Trash2, WifiOff, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PinMap, PlaceFinder, PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { road, words, type Country, type Town } from "./roadApi";
import { Btn, Confirm, Empty, fareOf, Foot, Head, KindTiles, Loading, MoneyBox, STAND } from "./roadParts";
import { kindName, money } from "./roadFormat";
import { HoursField } from "./HoursField";
import { smallPhoto, standPhotoUrl } from "./standPhoto";
import { dropPin, keepKit, keptKit, newPin, remember, savePin, sendPins, usePins, type Goes, type Kit, type Pin } from "./pins";
import type { Page } from "./RoutesSection";

const plain = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/\bst\b\.?/g, "saint").replace(/\bmt\b\.?/g, "mount").replace(/[^a-z0-9]/g, "");
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
const STEPS = ["Where it is", "The stand", "Where they go"];
const SAYS = { draft: ["Not finished", ""], waiting: ["Waiting to send", "pm-chip-wait"], asked: ["Same stand?", "pm-chip-wait"], refused: ["Needs a look", "pm-chip-wait"], sent: ["Saved", "pm-chip-used"] } as const;

/** The towns and routes, kept on the phone for when there is no signal. */
function useKit(country: string) {
  return useQuery({
    queryKey: ["road", "kit", country], networkMode: "always", retry: 0, staleTime: 5 * 60_000,
    queryFn: async () => {
      try { const { kit } = await road<{ kit: Kit }>(`/stand-kit?country=${country}`); void keepKit(country, kit); return kit; }
      catch (err) { const kept = await keptKit(country); if (kept) return kept; throw err; }
    },
  });
}

export function PinStand(page: Page) {
  const { f, back, open, change, country, fresh, say } = page, { pins, sending, full, stuck } = usePins(), kit = useKit(country.code);
  const [asking, setAsking] = useState(""), [deleting, setDeleting] = useState("");
  const pin = pins?.find((p) => p.key === f.id && p.state !== "sent"), asked = pins?.find((p) => p.key === asking && p.state === "asked"), gone = pins?.find((p) => p.key === deleting);
  // Back to the list when the stand in the address was sent or deleted.
  const lost = Boolean(pins && f.id && !pin);
  useEffect(() => { if (lost) change({ view: "pin", id: "", p: "1" }); }, [lost, change]);
  if (!page.canEdit) return <><Head title="Pin a stand" back={back} /><Empty title="Your role can't pin stands" icon={WORK_ICON.noMatch} /></>;
  if (!pins || lost) return <><Head title="Pin a stand" back={back} /><Loading rows={3} /></>;
  const start = () => { const next = newPin(country.code); savePin(next); open({ view: "pin", id: next.key }); };
  const ask = deleting && gone ? <Confirm title={`Delete ${gone.name.trim() || "this stand"}?`} text="It was never sent, so it can't be brought back." yes="Delete" stop onClose={() => setDeleting("")} run={async () => { dropPin(gone.key); say("Deleted"); }} /> : null;
  // On its way: what is changed now would be lost.
  if (pin && sending === pin.key) return <><Head title={pin.name.trim()} back={back} /><p className="pm-quiet" role="status">Sending…</p><Loading rows={3} /></>;
  if (pin) return <><Steps key={pin.key} {...page} pin={pin} kit={kit.data} kitFailed={kit.isError} onDelete={() => setDeleting(pin.key)} />{ask}</>;
  const mine = pins.filter((p) => p.country === country.code), waiting = mine.filter((p) => p.state === "waiting").length, button = <Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={start}>New stand</Btn>;
  return (
    <>
      <Head title="Pin a stand" back={() => open({})} side={<span className="pm-notphone">{button}</span>} />
      {full ? <p className="pm-warn" role="alert"><span>This phone can't keep stands. Stay on this page until each one is saved</span></p> : null}
      {waiting && !sending ? <div className="pm-warn" role="status"><WifiOff size={18} aria-hidden="true" /><span>{stuck || `${waiting} waiting for signal. Keep Dominion open`}</span><Btn onClick={() => void sendPins(fresh)}>Send now</Btn></div> : null}
      {mine.length ? <ul className="pm-panel pr-list" aria-label="Stands on this phone">{mine.map((p) => <li key={p.key}><button type="button" disabled={sending === p.key} onClick={() => (p.state === "sent" ? open({ view: "stand", stand: p.stand! }) : p.state === "asked" ? setAsking(p.key) : open({ view: "pin", id: p.key, p: p.state === "draft" ? "1" : "3" }))}>
        {p.photos[0] ? <img className="pr-thumb" src={p.photos[0]} alt="" /> : <PlaceIcon name={STAND.icon} colour={STAND.colour} />}
        <span className="pr-names"><strong><span>{p.name.trim() || "New stand"}</span></strong><small>{[p.town?.name, p.goes.length ? `${p.goes.length} ${p.goes.length === 1 ? "place" : "places"}` : ""].filter(Boolean).join(" · ")}</small>{p.state === "refused" ? <small className="pr-why">{p.why}</small> : null}</span>
        <span className={`pm-chip ${SAYS[p.state][1]}`}>{sending === p.key ? <><LoaderCircle size={14} className="pm-turn" aria-hidden="true" />Sending</> : SAYS[p.state][0]}</span></button></li>)}</ul>
        : <Empty title="Stand where the taxis wait" text="Then start a new stand" icon={STAND.icon} />}
      <Foot>{button}</Foot>
      {asked ? <SameStand pin={asked} onEdit={() => { setAsking(""); open({ view: "pin", id: asked.key, p: "1" }); }} onClose={() => setAsking("")} answer={(next) => { savePin({ ...asked, ...next, state: "waiting", near: undefined }); setAsking(""); void sendPins(fresh); }} /> : null}
      {ask}
    </>
  );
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

function Steps({ pin, kit, kitFailed, country, open, back, f, fresh, say, onDelete }: Page & { pin: Pin; kit?: Kit; kitFailed: boolean; onDelete: () => void }) {
  const step = Math.min(3, Math.max(1, Number(f.p) || 1)), [found, setFound] = useState({ on: false, goes: 0, hand: 0 }), [error, setError] = useState(""), [busy, setBusy] = useState(false), [towns, setTowns] = useState<"in" | "to" | null>(null), [going, setGoing] = useState<Goes | null>(null);
  const now = useRef(pin); now.current = pin;
  const set = (next: Partial<Pin>) => { setError(""); savePin({ ...now.current, ...next, state: "draft", why: undefined, near: undefined, edited: now.current.tried }); };
  const gps = useSpot(!pin.at, (at, accuracy) => set({ at, accuracy, different: [], into: undefined }));
  const missing = (upTo: number) => (!pin.at ? [1, "Put the pin on the map"] : !pin.town ? [1, "Choose the town"] : upTo > 1 && pin.name.trim().length < 3 ? [2, "Give the stand a name"] : upTo > 1 && pin.hours.mode === "some" && (!pin.hours.days.length || !pin.hours.from || !pin.hours.to || pin.hours.from === pin.hours.to) ? [2, "Choose the days and two different times"] : null) as [number, string] | null;
  const go = (n: number) => { const bad = missing(n - 1); if (bad) { if (bad[0] !== step) open({ view: "pin", id: pin.key, p: String(bad[0]) }); setError(bad[1]); return; } setError(""); gps.stop(); open({ view: "pin", id: pin.key, p: String(n) }); };
  const save = () => {
    const bad = missing(3);
    if (bad) { if (bad[0] !== step) open({ view: "pin", id: pin.key, p: String(bad[0]) }); setError(bad[1]); return; }
    remember(pin); savePin({ ...pin, state: "waiting" });
    if (!navigator.onLine) say("Kept on this phone. It sends itself when there's signal");
    void sendPins(fresh); open({ view: "pin" });
  };
  const add = async (file: File, n: number) => {
    setBusy(true); setError("");
    try { const photo = await smallPhoto(file), photos = [...now.current.photos]; photos[n] = photo; set({ photos: photos.filter(Boolean) }); } catch (err) { setError(words(err)); }
    setBusy(false);
  };
  const button = step < 3 ? <Btn kind="main" onClick={() => go(step + 1)}>Next</Btn> : <Btn kind="main" onClick={save}>Save stand</Btn>;
  return (
    <>
      <Head title={STEPS[step - 1]} back={back} chips={<span className="pm-chip">{step} of 3</span>} side={<><button type="button" className="pm-iconbtn pm-round" aria-label="Delete this stand" onClick={onDelete}><Trash2 size={20} /></button><span className="pm-notphone">{button}</span></>} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-pin">
        {step === 1 ? <section className="pm-panel pm-block" aria-label={STEPS[0]}>
          <PlaceFinder country={country} near={pin.at ?? pin.town} hand={found.hand} onPick={(at) => { gps.stop(); setFound((was) => ({ ...was, on: true, goes: was.goes + 1 })); set({ at, accuracy: null, different: [], into: undefined }); }} />
          <PinMap google goes={found.goes} height={380} radius={pin.accuracy ?? undefined} pins={pin.at ? [{ ...pin.at, icon: STAND.icon }] : []} onPick={(lat, lng) => { gps.stop(); setFound((was) => ({ ...was, on: false, hand: was.hand + 1 })); set({ at: { lat, lng }, accuracy: null, different: [], into: undefined }); }}
            label={gps.on ? "Finding you…" : !pin.at ? "Tap the map where the taxis wait" : pin.accuracy ? `Good to ${Math.round(pin.accuracy)} m` : found.on ? "Now tap where the taxis wait" : "Pin placed by hand"} />
          <Btn icon={gps.on ? <LoaderCircle size={18} className="pm-turn" aria-hidden="true" /> : <LocateFixed size={18} aria-hidden="true" />} onClick={() => { setFound((was) => ({ ...was, on: false, hand: was.hand + 1 })); gps.start(); }}>I'm at the stand</Btn>
          {gps.error ? <p className="pm-warn" role="alert"><span>{gps.error}</span></p> : pin.accuracy && pin.accuracy > 25 && !gps.on ? <p className="pm-warn" role="status"><span>Your location is weak here. Move the pin if it's off</span></p> : null}
          <button type="button" className="pr-town pr-open1" onClick={() => setTowns("in")}><small>Town it leaves from</small><strong data-none={!pin.town || undefined}>{pin.town?.name ?? "Choose a town"}</strong><ChevronRight size={20} aria-hidden="true" /></button>
        </section> : null}
        {step === 2 ? <section className="pm-panel pm-block" aria-label={STEPS[1]}>
          <div className="pr-shots">{[0, 1].map((n) => { const photo = pin.photos[n], label = n ? "Sign or landmark" : "The stand"; return n && !pin.photos[0] ? null : (
            <div key={n} className="pr-shot">{photo ? <img src={photo} alt={label} /> : null}<label className="pm-btn pm-filebtn"><Camera size={18} aria-hidden="true" />{photo ? "Take again" : n ? "Another photo" : "Take a photo"}<input type="file" accept="image/*" aria-label={`Photo: ${label}`} disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void add(file, n); }} /></label>
              {photo ? <button type="button" className="pm-iconbtn pm-round" aria-label={`Remove photo: ${label}`} onClick={() => set({ photos: pin.photos.filter((_, i) => i !== n) })}><X size={18} /></button> : null}</div>); })}</div>
          <label className="pm-field"><span>Name</span><input value={pin.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
          <label className="pm-field"><span>How to find it</span><input value={pin.how} maxLength={160} placeholder="In front of the pharmacy" onChange={(e) => set({ how: e.target.value })} /></label>
          <label className="pm-field"><span>Taxi park (if it's in one)</span><input value={pin.park} maxLength={80} onChange={(e) => set({ park: e.target.value })} /></label>
          <HoursField value={pin.hours} onChange={(hours) => set({ hours })} />
        </section> : null}
        {step === 3 ? <section className="pm-panel pm-block" aria-label={STEPS[2]}>
          {pin.goes.length ? <ul className="pr-list pr-inner" aria-label="Places">{pin.goes.map((g) => <li key={g.id}><button type="button" onClick={() => setGoing(g)}><span className="pr-names"><strong><span>{g.name}</span></strong><small>{[kindName(g.type, country.transport), g.back ? "Goes back too" : "", g.town ? "" : "Not on the town list"].filter(Boolean).join(" · ")}</small></span><b data-none={!g.fare || undefined}>{g.fare ? money(g.fare, country) : "No fare"}</b><Pencil size={18} aria-hidden="true" /></button></li>)}</ul>
            : <div className="pm-empty"><PlaceIcon name="taxi" colour="#fef3c7" size="hero" /><h2>Where do the taxis go?</h2></div>}
          <Btn icon={<Plus size={18} aria-hidden="true" />} onClick={() => setTowns("to")}>Add a place</Btn>
        </section> : null}
      </div>
      <Foot>{button}</Foot>
      {towns ? <Places kit={kit} failed={kitFailed} country={country} pin={pin} into={towns === "in"} onClose={() => setTowns(null)}
        onPick={(g) => { setTowns(null); if (towns === "in") set({ town: kit!.towns.find((t) => t.id === g.town)!, goes: pin.goes.filter((x) => x.town !== g.town).map((x) => ({ ...x, route: null, usual: null })) }); else setGoing(g); }} /> : null}
      {going ? <OnePlace key={going.id} g={going} kit={kit} pin={pin} country={country} onClose={() => setGoing(null)} have={pin.goes.some((g) => g.id === going.id)}
        onRemove={() => { set({ goes: pin.goes.filter((g) => g.id !== going.id) }); setGoing(null); }}
        onDone={(g) => { set({ goes: pin.goes.some((x) => x.id === g.id) ? pin.goes.map((x) => (x.id === g.id ? g : x)) : [...pin.goes, g] }); setGoing(null); }} /> : null}
    </>
  );
}

/** The phone's location, the best of up to 20 seconds. A pin moved by hand stops it. */
function useSpot(auto: boolean, onSpot: (at: { lat: number; lng: number }, accuracy: number) => void) {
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

type Offer = { key: string; g: Omit<Goes, "id" | "fare" | "back">; sub: string; at?: Town };
/** Works with no signal: the towns and routes are on the phone. */
function Places({ kit, failed, country, pin, into, onPick, onClose }: { kit?: Kit; failed: boolean; country: Country; pin: Pin; /** Choosing the stand's own town. */ into: boolean; onPick: (g: Goes) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(""), text = plain(typed), here = pin.town;
  const { known, towns } = useMemo(() => {
    if (!kit) return { known: [] as Offer[], towns: [] as Offer[] };
    const byId = new Map(kit.towns.map((t) => [t.id, t])), sorted = [...kit.towns].sort((a, b) => (pin.at ? metres(pin.at, a) - metres(pin.at, b) : a.name.localeCompare(b.name)));
    const town = (t: Town): Offer => ({ key: t.id, at: t, sub: t.area || "", g: { town: t.id, name: t.name, route: null, type: "" } });
    if (into || !here) return { known: [], towns: sorted.map(town) };
    const from = kit.routes.filter(([, a, b]) => a === here.id || b === here.id).flatMap(([id, a, b, via, type, fare]): Offer[] => {
      const t = byId.get(a === here.id ? b : a);
      return t ? [{ key: id, at: t, g: { town: t.id, name: t.name, route: id, type: type || "", usual: fare }, sub: [via ? `via ${via}` : "", fare ? `File says ${money(fare, country)}` : ""].filter(Boolean).join(" · ") }] : [];
    });
    // Rows of the file whose other end isn't on the town list.
    const ours = new Set([plain(here.name), ...kit.names.filter(([, id]) => id === here.id).map(([key]) => key)]), seen = new Set<string>();
    const loose = kit.loose.flatMap(([a, b, via, type, fare]): Offer[] => {
      const to = ours.has(plain(a)) ? b : ours.has(plain(b)) ? a : null;
      if (!to || seen.has(plain(to))) return [];
      seen.add(plain(to));
      return [{ key: `f:${to}`, g: { town: null, name: to, route: null, type: country.transport.find((t) => plain(t.name) === plain(type || "") || plain(t.short_name) === plain(type || ""))?.slug || "", usual: fare }, sub: [via ? `via ${via}` : "", fare ? `File says ${money(fare, country)}` : ""].filter(Boolean).join(" · ") }];
    });
    return { known: [...from, ...loose].sort((a, b) => a.g.name.localeCompare(b.g.name)), towns: sorted.filter((t) => t.id !== here.id).map(town) };
  }, [kit, here, into, country, pin.at]);
  const used = new Set(pin.goes.flatMap((g) => [g.route || "", g.town ? "" : plain(g.name)])), hit = (o: Offer) => !text || plain(o.g.name).includes(text);
  const first = known.filter((o) => hit(o) && !used.has(o.key) && (o.g.town || !used.has(plain(o.g.name)))), rest = (text || into ? towns.filter((o) => hit(o) && !first.some((k) => k.g.town === o.g.town)) : []).sort((a, b) => Number(plain(b.g.name).startsWith(text)) - Number(plain(a.g.name).startsWith(text))).slice(0, 30);
  const pick = (g: Offer["g"]) => onPick({ ...g, id: crypto.randomUUID(), fare: "", back: false });
  const row = (o: Offer) => <li key={o.key}><button type="button" className="pm-row" onClick={() => pick(o.g)}><PlaceIcon name={o.g.town ? "cityscape" : "house"} /><span className="pm-itemtext"><strong>{o.g.name}</strong>{o.sub ? <small>{o.sub}</small> : null}</span></button></li>;
  const exact = [...first, ...rest].some((o) => plain(o.g.name) === text) || used.has(text);
  return (
    <Popup title={into ? "Town it leaves from" : "Where do they go?"} full onClose={onClose}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a place" placeholder="Search a place" maxLength={80} value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {!into && text.length > 1 && !exact ? <Btn icon={<Plus size={18} aria-hidden="true" />} onClick={() => pick({ town: null, name: typed.trim().replace(/\s+/g, " "), route: null, type: "" })}>Use “{typed.trim()}”</Btn> : null}
      {!kit ? failed ? <p className="pm-warn" role="alert"><span>The town list isn't on this phone yet. Open this page once with signal</span></p> : <Loading rows={3} /> : <>
        {first.length ? <><h3>{text ? "Routes from here" : `Routes from ${here?.name}`}</h3><ul className="pm-pickrows" aria-label="Routes from here">{first.map(row)}</ul></> : null}
        {rest.length ? <>{first.length ? <h3>Towns</h3> : null}<ul className="pm-pickrows" aria-label="Towns">{rest.map(row)}</ul></> : null}
        {!first.length && !rest.length && into ? <div className="pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No town by that name</h3></div> : null}</>}
    </Popup>
  );
}

function OnePlace({ g, kit, pin, country, have, onDone, onRemove, onClose }: { g: Goes; kit?: Kit; pin: Pin; country: Country; have: boolean; onDone: (g: Goes) => void; onRemove: () => void; onClose: () => void }) {
  const known = kit?.routes.find((r) => r[0] === g.route), usual = g.usual ?? null, sure = Boolean(known?.[4]);
  const [v, setV] = useState({ ...g, type: g.type || pin.goes[pin.goes.length - 1]?.type || (country.transport.length === 1 ? country.transport[0].slug : "") }), [error, setError] = useState(""), set = (next: Partial<Goes>) => { setError(""); setV((now) => ({ ...now, ...next })); };
  const done = () => {
    if (!v.type) return setError("Choose the kind of taxi");
    if (fareOf(v.fare) === null) return setError("Type the fare as a number");
    if (v.town && pin.goes.some((x) => x.id !== v.id && x.town === v.town && x.type === v.type && x.route === v.route)) return setError(`${v.name} is already here`);
    return onDone(v);
  };
  return (
    <Popup title={v.name} full width={560} onClose={onClose} footer={<>{have ? <Btn kind="stop" onClick={onRemove}>Remove</Btn> : null}<Btn kind="main" onClick={done}>{have ? "Done" : "Add"}</Btn></>}>
      {v.town ? null : <p className="pm-quiet">Not on the town list yet. It's kept with the stand</p>}
      {sure ? <p>{kindName(v.type, country.transport)}</p> : <KindTiles taxis={country.transport} value={v.type} onPick={(type) => set({ type })} />}
      <MoneyBox label="Usual fare" sign={country.money_sign || "$"} value={v.fare} onChange={(fare) => set({ fare })} />
      {usual && v.fare !== String(usual) ? <button type="button" className="pm-pickchip" onClick={() => set({ fare: String(usual) })}><Check size={16} aria-hidden="true" />The file's {money(usual, country)} is right</button> : null}
      <div className="pr-backrow"><span>They come back here too</span><button type="button" role="switch" aria-checked={v.back} aria-label="They come back here too" className="pr-switch" onClick={() => set({ back: !v.back })}><i /></button></div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
