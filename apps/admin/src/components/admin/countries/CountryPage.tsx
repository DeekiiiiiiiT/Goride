import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Plus } from "lucide-react";
import { PlaceIcon, Popup } from "@roam/platform-ops-ui";
import { road, RoadError, words, type Country, type Ready } from "../routes/roadApi";
import { Btn, Confirm, Foot, Head, kindLook } from "../routes/roadParts";
import { READY, readyCount } from "../routes/roadFormat";
import { useUnsaved } from "../routes/leave";
import { allClocks, clockName } from "./codes";
import { CountryChip } from "./CountriesPage";

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], num = (n: number | null) => (n === null ? "" : String(n));
const read = (c: Country) => {
  const call = (kind: string) => c.emergency.find((e) => e.kind === kind)?.number || "";
  return { north: num(c.max_lat), south: num(c.min_lat), east: num(c.max_lng), west: num(c.min_lng), land: c.has_land_border, sign: c.money_sign || "", code: c.currency || "", low: num(c.fuel_low ?? null), high: num(c.fuel_high ?? null), clock: c.time_zone || "", week: String(c.week_starts_on), unit: c.distance_unit as string, dial: c.dial_code || "", phone: c.phone_example || "", one: c.area_name || "", more: c.area_name_plural || "", areas: c.areas.join("\n"), police: call("police"), ambulance: call("ambulance"), fire: call("fire"), fitness: c.papers.includes("fitness"), registration: c.papers.includes("registration") };
};
type Values = ReturnType<typeof read>;
/** What a tick on the list leads to: a box on this page, or the place in Dominion where that work is done. */
const WHERE: Record<keyof Ready, { box?: string; page?: string }> = { map: { box: "north" }, money: { box: "sign" }, clock: { box: "clock" }, phone: { box: "dial" }, areas: { box: "one" }, emergency: { box: "police" }, towns: { page: "world-jamaica" }, places: { page: "places-register" }, papers: { box: "fitness" } };

export function CountryPage({ country: c, canEdit, owner, back, fresh, say }: { country: Country; canEdit: boolean; owner: boolean; back: () => void; fresh: () => Promise<void>; say: (text: string) => void }) {
  const [seen, setSeen] = useState(c.updated_at), [first, setFirst] = useState(() => read(c)), [v, setV] = useState(first), [tab, setTab] = useState<"ready" | "details">("ready"), [busy, setBusy] = useState(false), [error, setError] = useState(""), [ask, setAsk] = useState<"on" | "off" | null>(null), [taxi, setTaxi] = useState(false), [clocks] = useState(allClocks), go = useRef("");
  if (c.updated_at !== seen) { const next = read(c); setSeen(c.updated_at); setFirst(next); setV(next); }
  const set = (next: Partial<Values>) => { setError(""); setV((now) => ({ ...now, ...next })); }, dirty = JSON.stringify(v) !== JSON.stringify(first), left = 9 - readyCount(c.ready), live = c.status === "live";
  useUnsaved(dirty);
  useEffect(() => { if (tab === "details" && go.current) { const box = document.getElementById(`pr-${go.current}`); go.current = ""; box?.scrollIntoView({ block: "center" }); box?.focus({ preventScroll: true }); } });
  const save = async () => {
    setBusy(true); setError("");
    const did = (...keys: (keyof Values)[]) => keys.some((k) => v[k] !== first[k]), kinds = ["police", "ambulance", "fire"] as const;
    try {
      await road(`/countries/${c.code}`, "PATCH", {
        seen, ...(did("north", "south", "east", "west") ? { box: { min_lat: v.south, max_lat: v.north, min_lng: v.west, max_lng: v.east } } : {}), ...(did("land") ? { has_land_border: v.land } : {}), ...(did("code") ? { currency: v.code } : {}), ...(did("sign") ? { money_sign: v.sign } : {}), ...(did("low", "high") ? { fuel: { low: v.low, high: v.high } } : {}), ...(did("clock") ? { time_zone: v.clock } : {}),
        ...(did("week") ? { week_starts_on: Number(v.week) } : {}), ...(did("unit") ? { distance_unit: v.unit } : {}), ...(did("dial") ? { dial_code: v.dial } : {}), ...(did("phone") ? { phone_example: v.phone } : {}), ...(did("one") ? { area_name: v.one } : {}), ...(did("more") ? { area_name_plural: v.more } : {}), ...(did("areas") ? { areas: v.areas.split("\n") } : {}),
        ...(did(...kinds) ? { emergency: kinds.map((kind) => ({ kind, number: v[kind] })) } : {}), ...(did("fitness", "registration") ? { papers: (["fitness", "registration"] as const).filter((p) => v[p]) } : {}),
      });
      await fresh(); say("Saved");
    } catch (err) { setError(words(err)); if (err instanceof RoadError && err.status === 409 && /someone else/i.test(err.message)) await fresh(); }
    setBusy(false);
  };
  const text = (key: keyof Values, label: string, need: keyof Ready | null, more: { note?: string; mode?: "decimal" | "tel"; most?: number } = {}) => <label className="pm-field" data-bad={(need && !c.ready[need] && !v[key]) || undefined}><span>{label}</span><input id={`pr-${key}`} value={v[key] as string} inputMode={more.mode} maxLength={more.most || 40} onChange={(e) => set({ [key]: e.target.value } as Partial<Values>)} />{more.note ? <small>{more.note}</small> : null}</label>;
  const pick = (key: "clock" | "week" | "unit", label: string, options: ReactNode) => <label className="pm-field" data-bad={(key === "clock" && !v.clock) || undefined}><span>{label}</span><select id={`pr-${key}`} value={v[key]} onChange={(e) => set({ [key]: e.target.value })}>{options}</select></label>;
  const tick = (key: "land" | "fitness" | "registration", label: string) => <label className="pm-check"><input id={`pr-${key}`} type="checkbox" checked={v[key]} onChange={(e) => set({ [key]: e.target.checked })} />{label}</label>;
  const button = !owner ? null : live ? <Btn kind="stop" disabled={dirty} onClick={() => setAsk("off")}>Switch off</Btn> : <Btn kind="main" disabled={left > 0 || dirty} onClick={() => setAsk("on")}>Switch on</Btn>;
  const row = (key: keyof Ready, label: string) => { const to = WHERE[key], on = c.ready[key], inner = <><span className="pr-tick" data-on={on || undefined}>{on ? <Check size={16} aria-hidden="true" /> : null}</span><span>{label}<span className="sr-only">{on ? ", ready" : ", not ready"}</span></span></>; return <li key={key}>{to.page ? <a className="pr-readylink" href={`/?page=${to.page}`}>{inner}<ChevronRight size={18} aria-hidden="true" /></a> : <button type="button" onClick={() => { go.current = to.box || ""; setTab("details"); if (tab === "details") setV({ ...v }); }}>{inner}<ChevronRight size={18} aria-hidden="true" /></button>}</li>; };
  return (
    <>
      <Head title={c.name} back={back} picture={<span className="pm-notphone"><PlaceIcon name="globe-showing-americas" /></span>} chips={<CountryChip status={c.status} />} side={<span className="pm-notphone">{button}</span>} />
      <div className="pm-tabs pr-onlyphone" role="tablist">{([["ready", "Ready list"], ["details", "Details"]] as const).map(([key, label]) => <button key={key} type="button" role="tab" className="pm-tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-two pr-countrypage" data-tab={tab}>
        <section className="pm-panel pm-block pr-readycard" aria-label="Ready to switch on"><h2>{live ? "All ready" : "Ready to switch on"}{live ? null : <span className="pm-quiet">{9 - left} of 9</span>}</h2><ul className="pr-ready">{READY.map(([key, label]) => row(key, label))}</ul>{owner && !live && left > 0 ? <p className="pm-quiet">Tick everything, then you can switch it on</p> : null}</section>
        <section className="pm-panel pm-block pr-detailcard" aria-label="Details">
          <fieldset className="pr-plain" disabled={!canEdit || busy}><div className="pr-fields">
            {canEdit ? null : <p className="pm-quiet pr-wide">{live ? "People use this country now. Only the owner can change it" : "View only"}</p>}
            {text("sign", "Money sign", "money", { note: "Like J$", most: 6 })}{text("code", "Money code", "money", { note: "3 letters, like JMD", most: 3 })}
            {text("low", "Lowest fuel price", null, { note: "One litre", mode: "decimal", most: 10 })}{text("high", "Highest fuel price", null, { note: "One litre", mode: "decimal", most: 10 })}
            {pick("clock", "Clock", <><option value="">Choose</option>{v.clock && !clocks.includes(v.clock) ? <option value={v.clock}>{clockName(v.clock)}</option> : null}{clocks.map((z) => <option key={z} value={z}>{clockName(z)}</option>)}</>)}{pick("week", "Week starts", WEEK.map((d, i) => <option key={d} value={i + 1}>{d}</option>))}
            {pick("unit", "Distance", <><option value="km">km</option><option value="mi">Miles</option></>)}{text("dial", "Dialling code", "phone", { note: "Like 1 or 44", mode: "tel", most: 4 })}
            {text("phone", "A phone number looks like", "phone", { note: "Without the dialling code", mode: "tel", most: 24 })}<span className="pm-notphone" />
            {text("one", "One area is called", "areas", { note: "Like Parish" })}{text("more", "Many are called", "areas", { note: "Like Parishes" })}
            <label className="pm-field pr-wide" data-bad={(!c.ready.areas && !v.areas.trim()) || undefined}><span>Area names</span><textarea id="pr-areas" rows={4} value={v.areas} onChange={(e) => set({ areas: e.target.value })} /><small>One on each line</small></label>
            <h3>Emergency numbers</h3>{text("police", "Police", "emergency", { mode: "tel", most: 15 })}{text("ambulance", "Ambulance", "emergency", { mode: "tel", most: 15 })}{text("fire", "Fire", "emergency", { mode: "tel", most: 15 })}
            <h3>Papers a car needs</h3><div className="pr-wide">{tick("fitness", "Fitness")} {tick("registration", "Registration")}</div>
            <h3>Map area</h3>{text("north", "Top edge", "map", { note: "Latitude, like 18.6", mode: "decimal", most: 12 })}{text("south", "Bottom edge", "map", { note: "Latitude, like 17.6", mode: "decimal", most: 12 })}{text("west", "Left edge", "map", { note: "Longitude, like -78.4", mode: "decimal", most: 12 })}{text("east", "Right edge", "map", { note: "Longitude, like -76.1", mode: "decimal", most: 12 })}
            <div className="pr-wide">{tick("land", "It touches another country")}{v.land ? <p className="pm-quiet">Its outline has to be on the Map page first</p> : null}</div>
          </div></fieldset>
          {canEdit ? <div className="pr-endrow pr-savebar"><Btn kind="main" busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Btn></div> : null}
          <h3>Kinds of taxi</h3>
          {c.transport.length ? <ul className="pr-kindlist">{c.transport.map((t) => <li key={t.slug} className="pr-kind"><PlaceIcon size="small" name={kindLook(t.slug, c.transport).icon} colour={kindLook(t.slug, c.transport).colour} />{t.name}</li>)}</ul> : <p className="pm-quiet">None yet. Routes need one</p>}
          {canEdit ? <Btn icon={<Plus size={18} aria-hidden="true" />} onClick={() => setTaxi(true)}>Add a kind</Btn> : null}
        </section>
      </div>
      {button ? <Foot>{button}</Foot> : null}
      {taxi ? <AddKind country={c} onClose={() => setTaxi(false)} onAdded={async () => { await fresh(); setTaxi(false); say("Added"); }} /> : null}
      {ask ? <Confirm title={ask === "on" ? `Switch ${c.name} on?` : `Switch ${c.name} off?`} stop={ask === "off"} yes={ask === "on" ? "Switch on" : "Switch off"} text={ask === "off" ? "People there lose the app until it's back on. What they saved stays." : `Everyone can choose it in Roam Plug.${c.waiting ? ` ${c.waiting === 1 ? "1 person" : `${c.waiting.toLocaleString("en-US")} people`} who asked will be told.` : ""}`} onClose={() => setAsk(null)} run={async () => { try { await road(`/countries/${c.code}/switch`, "POST", { on: ask === "on", seen }); } catch (err) { await fresh(); throw err; } await fresh(); say(ask === "on" ? `${c.name} is live` : `${c.name} is off`); }} /> : null}
    </>
  );
}

function AddKind({ country, onClose, onAdded }: { country: Country; onClose: () => void; onAdded: () => Promise<void> }) {
  const [name, setName] = useState(""), [icon, setIcon] = useState("taxi"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const add = async () => { setBusy(true); setError(""); try { await road(`/countries/${country.code}/taxis`, "POST", { name, icon }); await onAdded(); } catch (err) { setError(words(err)); setBusy(false); } };
  return (
    <Popup title="Add a kind of taxi" busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Cancel</Btn><Btn kind="main" busy={busy} disabled={name.trim().length < 3} onClick={() => void add()}>Add</Btn></>}>
      <label className="pm-field"><span>What people call it</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <div className="pr-kinds" role="group" aria-label="Looks like">{([["taxi", "taxi", "#fef3c7", "A car"], ["bus", "minibus", "#dbe6ff", "A bus"]] as const).map(([key, picture, colour, label]) => <button key={key} type="button" className="pm-pick" aria-pressed={icon === key} onClick={() => setIcon(key)}><PlaceIcon name={picture} colour={colour} size="type" /><span>{label}</span></button>)}</div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
