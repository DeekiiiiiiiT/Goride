import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronRight, LocateFixed, LoaderCircle, MapPin, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { PinMap, PlaceFinder, PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { words, type Country, type Town } from "./roadApi";
import { Btn, CENTRE, Empty, fareOf, Foot, Head, KindTiles, Loading, MoneyBox, Shown, STAND } from "./roadParts";
import { kindName, money } from "./roadFormat";
import { HoursField } from "./HoursField";
import { smallPhoto } from "./standPhoto";
import { CentreForm } from "./CentreForm";
import { DeletePin, metres, PhoneStands, plain, SavedStands, standsWord, taxisTo, useKit, useSpot, Waiting } from "./standParts";
import { newPin, remember, savePin, sendPins, usePins, type Goes, type Kit, type Pin } from "./pins";
import type { Page } from "./RoutesSection";

const STEPS = ["Where it is", "Where they go", "The stand"];

/** The transport centres first; each one has its taxi stands inside it. A stand on the roadside stands alone. */
export function PinStand(page: Page) {
  const { f, back, open, change, country, fresh } = page, { pins, sending, centres } = usePins(), kit = useKit(country.code);
  const [adding, setAdding] = useState(false), [deleting, setDeleting] = useState("");
  const all = pins?.find((p) => p.key === f.id), pin = all?.state === "sent" ? undefined : all, where = useRef<string | undefined>(undefined);
  if (pin) where.current = pin.centre?.key;
  // Back to its centre, or the list, when the stand in the address was sent or deleted.
  const lost = Boolean(pins && f.id && !pin), home = all?.centre?.key ?? where.current;
  useEffect(() => { if (lost) change(home ? { view: "centre", id: home, p: "1" } : { view: "pin", id: "", p: "1" }); }, [lost, home, change]);
  if (!page.canEdit) return <><Head title="Taxi stands" back={back} /><Empty title="Your role can't pin stands" icon={WORK_ICON.noMatch} /></>;
  if (!pins || lost) return <><Head title="Taxi stands" back={back} /><Loading rows={3} /></>;
  // On its way: what is changed now would be lost.
  if (pin && sending === pin.key) return <><Head title={pin.name.trim()} back={back} /><p className="pm-quiet" role="status">Sending…</p><Loading rows={3} /></>;
  if (pin) return <><Steps key={pin.key} {...page} pin={pin} kit={kit.data} kitFailed={kit.isError} onDelete={() => setDeleting(pin.key)} />{deleting ? <DeletePin pin={pin} say={page.say} onClose={() => setDeleting("")} /> : null}</>;
  const mine = pins.filter((p) => p.country === country.code), known = kit.data?.centres || [], fresher = centres.filter((c) => c.country === country.code && !known.some((k) => k.key === c.key)), roadside = kit.data?.roadside || [];
  const rows = [...fresher.map((c) => ({ key: c.key, name: c.name, town: c.town.name, stands: 0, note: c.why ? "Needs a look" : "Waiting to send" })), ...known.map((c) => ({ key: c.key, name: c.name, town: c.town.name, stands: c.stands.length, note: "" }))]
    .map((c) => ({ ...c, todo: mine.filter((p) => p.centre?.key === c.key && p.state !== "sent").length }));
  // A stand whose centre isn't on this phone any more is still here to finish or delete.
  const loose = mine.filter((p) => !p.centre || !rows.some((c) => c.key === p.centre!.key));
  const start = () => { const next = newPin(country.code, null); savePin(next); open({ view: "pin", id: next.key }); };
  const add = <Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>New transport centre</Btn>, road1 = <Btn icon={<MapPin size={18} aria-hidden="true" />} onClick={start}>Roadside stand</Btn>;
  const nothing = !rows.length && !loose.length && !roadside.length;
  return (
    <>
      <Head title="Taxi stands" back={() => open({})} side={<span className="pm-notphone pr-footpair">{road1}{add}</span>} />
      <Waiting fresh={fresh} />
      {nothing ? !kit.data && !kit.isError ? <Loading rows={3} /> : !kit.data ? <Shown query={kit}>{null}</Shown> : <Empty title="Start with the transport centre" text="The whole place where taxis and buses park. Then add each taxi stand inside it" icon={CENTRE.icon} /> : null}
      {rows.length ? <section className="pr-part" aria-labelledby="pr-centres"><h2 id="pr-centres">Transport centres</h2><ul className="pm-panel pr-list" aria-label="Transport centres">{rows.map((c) => <li key={c.key}><button type="button" onClick={() => open({ view: "centre", id: c.key })}>
        <PlaceIcon name={CENTRE.icon} colour={CENTRE.colour} /><span className="pr-names"><strong><span>{c.name}</span></strong><small>{[c.town, standsWord(c.stands), c.todo ? `${c.todo} not finished` : ""].filter(Boolean).join(" · ")}</small></span>
        {c.note ? <span className="pm-chip pm-chip-wait">{c.note}</span> : null}<ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul></section> : null}
      {loose.length || roadside.length ? <section className="pr-part" aria-labelledby="pr-roadside"><h2 id="pr-roadside">Roadside stands</h2><PhoneStands {...page} pins={loose} />{roadside.some((s) => !loose.some((p) => p.stand === s.id)) ? <SavedStands stands={roadside.filter((s) => !loose.some((p) => p.stand === s.id))} open={open} /> : null}</section> : null}
      <Foot>{road1}{add}</Foot>
      {adding ? <CentreForm country={country} kit={kit.data} onClose={() => setAdding(false)} onSaved={(key) => { setAdding(false); open({ view: "centre", id: key }); }} {...{ fresh, say: page.say }} /> : null}
    </>
  );
}

function Steps({ pin, kit, kitFailed, country, open, back, f, fresh, say, onDelete }: Page & { pin: Pin; kit?: Kit; kitFailed: boolean; onDelete: () => void }) {
  const step = Math.min(3, Math.max(1, Number(f.p) || 1)), [found, setFound] = useState({ on: false, goes: 0, hand: 0 }), [error, setError] = useState(""), [busy, setBusy] = useState(false), [towns, setTowns] = useState<"in" | "to" | null>(null), [going, setGoing] = useState<Goes | null>(null);
  const now = useRef(pin); now.current = pin;
  const set = (next: Partial<Pin>) => { setError(""); savePin({ ...now.current, ...next, state: "draft", why: undefined, near: undefined, edited: now.current.tried }); };
  const gps = useSpot(!pin.at && !pin.centre, (at, accuracy) => set({ at, accuracy, different: [], into: undefined }));
  const missing = (upTo: number) => (!pin.at ? [1, "Put the pin on the map"] : !pin.town ? [1, "Choose the town"] : upTo > 2 && pin.goes.length < 2 && pin.name.trim().length < 3 ? [3, "Give the stand a name"] : upTo > 2 && pin.hours.mode === "some" && (!pin.hours.days.length || !pin.hours.from || !pin.hours.to || pin.hours.from === pin.hours.to) ? [3, "Choose the days and two different times"] : null) as [number, string] | null;
  const go = (n: number) => { const bad = missing(n - 1); if (bad) { if (bad[0] !== step) open({ view: "pin", id: pin.key, p: String(bad[0]) }); setError(bad[1]); return; } setError(""); gps.stop(); if (n === 3 && pin.goes.length === 1 && nameOf(pin, 0) !== pin.name.trim()) set({ name: nameOf(pin, 0) }); open({ view: "pin", id: pin.key, p: String(n) }); };
  const save = () => {
    const bad = missing(3);
    if (bad) { if (bad[0] !== step) open({ view: "pin", id: pin.key, p: String(bad[0]) }); setError(bad[1]); return; }
    if (!pin.centre) remember(pin.country, pin.town);
    for (const one of apart(pin)) savePin({ ...one, state: "waiting" });
    if (!navigator.onLine) say("Kept on this phone. It sends itself when there's signal");
    void sendPins(fresh); open(pin.centre ? { view: "centre", id: pin.centre.key } : { view: "pin" });
  };
  const add = async (file: File, n: number) => {
    setBusy(true); setError("");
    try { const photo = await smallPhoto(file), photos = [...now.current.photos]; photos[n] = photo; set({ photos: photos.filter(Boolean) }); } catch (err) { setError(words(err)); }
    setBusy(false);
  };
  // The other stands already here, so this one goes in the right spot.
  const others = !pin.centre ? [] : (kit?.centres?.find((x) => x.key === pin.centre!.key)?.stands || []).map((s) => ({ lat: s.lat, lng: s.lng, icon: STAND.icon, main: false }));
  const button = step < 3 ? <Btn kind="main" onClick={() => go(step + 1)}>Next</Btn> : <Btn kind="main" onClick={save}>{pin.goes.length > 1 ? `Save ${pin.goes.length} stands` : "Save stand"}</Btn>;
  return (
    <>
      <Head title={STEPS[step - 1]} back={back} chips={<span className="pm-chip">{step} of 3</span>} side={<><button type="button" className="pm-iconbtn pm-round" aria-label="Delete this stand" onClick={onDelete}><Trash2 size={20} /></button><span className="pm-notphone">{button}</span></>} />
      {pin.centre ? <p className="pm-quiet pr-in">In <strong>{pin.centre.name}</strong></p> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-pin">
        {step === 1 ? <section className="pm-panel pm-block" aria-label={STEPS[0]}>
          <PlaceFinder country={country} near={pin.at ?? pin.centre ?? pin.town} hand={found.hand} onPick={(at) => { gps.stop(); setFound((was) => ({ ...was, on: true, goes: was.goes + 1 })); set({ at, accuracy: null, different: [], into: undefined }); }} />
          <PinMap google goes={found.goes} height={380} link={false} start={!pin.at && pin.centre ? pin.centre : undefined} radius={pin.at ? pin.accuracy ?? undefined : undefined} pins={[...(pin.at ? [{ ...pin.at, icon: STAND.icon }] : []), ...others]} onPick={(lat, lng) => { gps.stop(); setFound((was) => ({ ...was, on: false, hand: was.hand + 1 })); set({ at: { lat, lng }, accuracy: null, different: [], into: undefined }); }}
            label={gps.on ? "Finding you…" : !pin.at ? "Tap the map where the taxis wait" : pin.accuracy ? `Good to ${Math.round(pin.accuracy)} m` : found.on ? "Now tap where the taxis wait" : "Pin placed by hand"} />
          <Btn icon={gps.on ? <LoaderCircle size={18} className="pm-turn" aria-hidden="true" /> : <LocateFixed size={18} aria-hidden="true" />} onClick={() => { setFound((was) => ({ ...was, on: false, hand: was.hand + 1 })); gps.start(); }}>I'm at the stand</Btn>
          {gps.error ? <p className="pm-warn" role="alert"><span>{gps.error}</span></p> : pin.accuracy && pin.accuracy > 25 && !gps.on ? <p className="pm-warn" role="status"><span>Your location is weak here. Move the pin if it's off</span></p> : null}
          {pin.centre ? null : <button type="button" className="pr-town pr-open1" onClick={() => setTowns("in")}><small>Town it leaves from</small><strong data-none={!pin.town || undefined}>{pin.town?.name ?? "Choose a town"}</strong><ChevronRight size={20} aria-hidden="true" /></button>}
        </section> : null}
        {step === 3 ? <section className="pm-panel pm-block" aria-label={STEPS[2]}>
          <div className="pr-shots">{[0, 1].map((n) => { const photo = pin.photos[n], label = n ? "Sign or landmark" : "The stand"; return n && !pin.photos[0] ? null : (
            <div key={n} className="pr-shot">{photo ? <img src={photo} alt={label} /> : null}<label className="pm-btn pm-filebtn"><Camera size={18} aria-hidden="true" />{photo ? "Take again" : n ? "Another photo" : "Take a photo"}<input type="file" accept="image/*" aria-label={`Photo: ${label}`} disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void add(file, n); }} /></label>
              {photo ? <button type="button" className="pm-iconbtn pm-round" aria-label={`Remove photo: ${label}`} onClick={() => set({ photos: pin.photos.filter((_, i) => i !== n) })}><X size={18} /></button> : null}</div>); })}</div>
          {pin.goes.length > 1 ? <div className="pr-each"><h3>{pin.goes.length} stands on this spot</h3><ul aria-label="Stands to save">{pin.goes.map((g, i) => <li key={g.id}>{nameOf(pin, i)}</li>)}</ul></div>
            : <label className="pm-field"><span>Name</span><input value={pin.name} maxLength={80} onChange={(e) => set({ name: e.target.value, named: Boolean(e.target.value.trim()) })} /></label>}
          <label className="pm-field"><span>How to find it</span><input value={pin.how} maxLength={160} placeholder="In front of the pharmacy" onChange={(e) => set({ how: e.target.value })} /></label>
          <HoursField value={pin.hours} onChange={(hours) => set({ hours })} />
        </section> : null}
        {step === 2 ? <section className="pm-panel pm-block" aria-label={STEPS[1]}>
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

/** A name somebody typed stays with the first; the rest are called after where they go. */
const nameOf = (pin: Pin, i: number) => (!i && pin.named && pin.name.trim() ? pin.name.trim() : taxisTo(pin.goes[i].name));
/** One stand for each place, on the same spot. The first keeps the key: it may have been sent already. */
const apart = (pin: Pin): Pin[] => pin.goes.length < 2 ? [pin] : pin.goes.map((g, i) => ({ ...pin, key: i ? crypto.randomUUID() : pin.key, made: pin.made - i, goes: [g], name: nameOf(pin, i), ...(i ? { tried: false, edited: false, into: undefined, mend: undefined } : {}) }));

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
