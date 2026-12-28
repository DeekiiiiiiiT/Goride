import { useState, type ReactNode } from "react";
import { ChevronRight, Check, Circle, CircleCheck, MoreHorizontal, Pencil } from "lucide-react";
import { PinMap, PlaceIcon, Popup } from "@roam/platform-ops-ui";
import { road, RoadError, useRoadQuery, words, type Change, type Country, type Route, type Stand, type Way } from "./roadApi";
import { Btn, Confirm, fareOf, Foot, Head, kindLook, KindTiles, Line, MoneyBox, Shown, STAND, StateChip } from "./roadParts";
import { dayOf } from "./taWords";
import { changeLine, dayMonth, isBus, kindName, money } from "./roadFormat";
import { leave, useUnsaved } from "./leave";
import { StandPicker } from "./StandPicker";
import type { Page } from "./RoutesSection";

const ends = (r: Route, way: Way) => (way === "ab" ? [r.a, r.b] : [r.b, r.a]);
export const ONE_FROM_FILE = "From the file. Check it";

export function RoutePage(page: Page & { countries: Country[] }) {
  const { f, back, open, say, fresh, canEdit, owner } = page, query = useRoadQuery<Route>(`/routes/${encodeURIComponent(f.id)}`), r = query.data, country = page.countries.find((c) => c.code === r?.country) || page.country;
  const [editing, setEditing] = useState<Way | null>(f.way === "ab" || f.way === "ba" ? f.way : null), [more, setMore] = useState(false), [down, setDown] = useState<Way | null>(null), [history, setHistory] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!r) return <><Head title="Route" back={back} /><Shown query={query}>{null}</Shown></>;
  const names = { ab: `${r.a.name} → ${r.b.name}`, ba: `${r.b.name} → ${r.a.name}` }, bus = isBus(r.type, country.transport), look = kindLook(r.type, country.transport);
  const ready = (["ab", "ba"] as const).filter((w) => { const i = r.ways[w]; return (i.state === "ready" || (i.state === "published" && i.fare_next !== null && i.fare_checked)) && !i.missing.length; }), live = (["ab", "ba"] as const).filter((w) => r.ways[w].state === "published");
  const publish = async () => {
    setBusy(true); setError("");
    try { await road(`/routes/${r.id}/publish`, "POST", { seen: r.seen }); await fresh(); say("Published. People can see it now"); }
    catch (err) { setError(words(err)); if (err instanceof RoadError && err.status === 409) await fresh(); }
    setBusy(false);
  };
  const button = owner ? <Btn kind="main" busy={busy} disabled={!ready.length} onClick={() => void publish()}>Publish</Btn> : null;
  const one = (way: Way) => {
    const i = r.ways[way], fare = i.fare_next ?? i.live_fare, off = i.state === "unknown" || i.state === "taken_down";
    const fact = (label: string, value: string | null, ok: boolean, none: string) => <div className="pr-fact" data-bad={!ok || undefined}><small>{ok ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}{label}</small>{ok || !canEdit ? <strong>{value || none}</strong> : <button type="button" onClick={() => setEditing(way)}>{value ? `${value}. Check it` : none}<ChevronRight size={16} aria-hidden="true" /></button>}</div>;
    return (
      <section key={way} className="pm-panel pr-way" aria-label={names[way]}>
        <header><Line bus={bus} /><h2>{names[way]}</h2><span className="pr-chips"><StateChip state={i.state} waiting={i.state === "published" && i.fare_next !== null} /></span></header>
        {i.state === "unknown" ? <p className="pm-quiet">Nobody has said it goes this way</p> : <div className="pr-facts">
          {fact("Leaves from", i.anywhere ? `Anywhere in ${ends(r, way)[0].name}` : i.stands.map((s) => s.name).join(", ") || null, !i.missing.includes("stand"), "Choose a stand")}
          {fact("Usual fare", fare === null ? null : money(fare, country), !i.missing.includes("fare"), "Add the fare")}
          {r.via ? <div className="pr-fact"><small><CircleCheck size={16} aria-hidden="true" />Via</small><strong>{r.via}</strong></div> : null}
          {i.missing.includes("kind") ? fact("Kind of taxi", null, false, "Choose the kind") : null}
        </div>}
        {i.official ? <p className="pm-quiet">Transport Authority: {money(i.official.fare, country)} from {dayOf(i.official.from)}</p> : null}
        {i.stand_fare ? <p className="pm-quiet">{i.anywhere ? "Asked the driver" : "Asked at the stand"}: {money(i.stand_fare.fare, country)}, {dayMonth(i.stand_fare.at)}</p> : null}
        {i.state === "published" && i.fare_next !== null && i.live_fare !== null ? <p className="pm-quiet">People see {money(i.live_fare, country)} until it's published</p> : null}
        {canEdit ? <Btn icon={off ? <Check size={18} aria-hidden="true" /> : <Pencil size={18} aria-hidden="true" />} onClick={() => setEditing(way)}>{off ? "It goes this way" : "Edit"}</Btn> : null}
      </section>
    );
  };
  const past = r.history.length ? <ul className="pr-history">{r.history.map((h: Change) => <li key={h.id}><time dateTime={h.at}>{dayMonth(h.at)}</time><span>{changeLine(h, country, names)}{h.way && !["goes_back", "not_back"].includes(h.what) && live.length + ready.length > 1 ? <small>{names[h.way]}</small> : null}{h.reason ? <small>{h.reason}</small> : null}{h.by ? <small>{h.by}</small> : null}</span></li>)}</ul> : <p className="pm-quiet">Nothing yet</p>;
  return (
    <>
      <Head title={`${r.a.name} – ${r.b.name}`} back={back} picture={<span className="pm-notphone"><PlaceIcon name={look.icon} colour={look.colour} /></span>} chips={<span className="pm-quiet">{r.type_sure ? kindName(r.type, country.transport) : "Kind not known"}</span>} side={<>{owner && live.length ? <button type="button" className="pm-iconbtn pm-round" aria-label="More" onClick={() => setMore(true)}><MoreHorizontal size={20} /></button> : null}<span className="pm-notphone">{button}</span></>} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-two">
        <div className="pr-ways">{one("ab")}{one("ba")}</div>
        <div className="pr-ways pr-mapside">
          <PinMap height={300} colour={bus ? "#7c3aed" : "#1d4ed8"} pins={[r.a, r.b].map((t) => ({ lat: t.lat, lng: t.lng, icon: "cityscape" }))} />
          <section className="pm-panel pm-block pm-notphone" aria-label="History"><h2>History</h2>{past}</section>
          <button type="button" className="pm-panel pr-open pr-onlyphone" onClick={() => setHistory(true)}><PlaceIcon name="mantelpiece-clock" /><strong>History</strong><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
      </div>
      {owner ? <Foot>{button}</Foot> : null}
      {history ? <Popup title="History" onClose={() => setHistory(false)}>{past}</Popup> : null}
      {more ? <Popup title="Take down" onClose={() => setMore(false)}>{live.map((w) => <Btn key={w} kind="stop" onClick={() => { setMore(false); setDown(w); }}>{names[w]}</Btn>)}</Popup> : null}
      {down ? <Confirm title={`Take down ${names[down]}?`} text="People won't see it in Roam Plug." yes="Take down" stop reason={{ label: "Why?", quick: ["Not running now", "Wrong fare", "Wrong stand"] }} onClose={() => setDown(null)} run={async (reason) => { await road(`/routes/${r.id}/${down}/down`, "POST", { seen: r.seen, reason }); await fresh(); say("Taken down"); }} /> : null}
      {editing ? <WayPanel key={editing} page={page} country={country} r={r} way={editing} onClose={() => setEditing(null)} onStand={(id) => leave(() => { setEditing(null); open({ view: "stand", stand: id }); })} /> : null}
    </>
  );
}

const Block = ({ title, done, children, side }: { title: string; done: boolean; children?: ReactNode; side?: ReactNode }) => <section className="pr-block" aria-label={title}><header><span className="pr-tick" data-on={done || undefined}>{done ? <Check size={16} aria-hidden="true" /> : null}</span><h3>{title}</h3><span className="sr-only">{done ? "checked" : "to check"}</span>{side}</header>{children}</section>;

function WayPanel({ page, country, r, way, onClose, onStand }: { page: Page; country: Country; r: Route; way: Way; onClose: () => void; onStand: (id: string) => void }) {
  const other: Way = way === "ab" ? "ba" : "ab", i = r.ways[way], o = r.ways[other], [from, to] = ends(r, way), sign = country.money_sign || "$";
  const read = () => ({ type: r.type_sure ? r.type : "", stands: i.stands, any: Boolean(i.anywhere), fare: String(i.fare_next ?? i.live_fare ?? ""), right: i.fare_next === null ? false : i.fare_checked, asked: false, via: r.via || "", back: !["unknown", "taken_down"].includes(o.state), backFare: "" });
  const [seen, setSeen] = useState(r.seen), [first, setFirst] = useState(read), [v, setV] = useState(first), [busy, setBusy] = useState<"" | "save" | "ready">(""), [error, setError] = useState(""), [newer, setNewer] = useState(false), [picking, setPicking] = useState(false);
  // Someone else saved while this was open: show theirs, and say so.
  if (r.seen !== seen) { const next = read(); setSeen(r.seen); setFirst(next); setV(next); if (!busy) setNewer(true); }
  const set = (next: Partial<typeof v>) => { setError(""); setNewer(false); setV((now) => ({ ...now, ...next })); };
  const dirty = JSON.stringify(v) !== JSON.stringify(first);
  useUnsaved(dirty);
  const amount = fareOf(v.fare), changed = v.fare !== first.fare, live = i.state === "published", typed = amount !== "" && amount !== null;
  const fareOk = typed && (changed || v.right || v.asked || (i.fare_next === null && i.live_fare !== null)), standOk = v.any || v.stands.some((s) => s.on_map), locked = (r.ways.ab.state === "published" || r.ways.ba.state === "published") && !page.owner;
  const turned = v.back !== first.back, backAmount = fareOf(v.backFare);
  const save = async (ready: boolean) => {
    setBusy(ready ? "ready" : "save"); setError("");
    const ids = (s: Stand[]) => s.map((x) => x.id).sort().join();
    try {
      await road(`/routes/${r.id}/${way}`, "PATCH", {
        seen, ...(v.type && v.type !== first.type ? { type: v.type } : {}), ...(v.via.trim() !== first.via ? { via: v.via } : {}), ...(ids(v.stands) !== ids(first.stands) ? { stands: v.stands.map((s) => s.id) } : {}), ...(v.any !== first.any ? { anywhere: v.any } : {}),
        ...(typed && (changed || v.asked || (v.right && !first.right)) ? { fare: amount, ...(v.asked ? { asked: true } : {}) } : {}), ...(turned ? { back: v.back, ...(v.back && backAmount ? { back_fare: backAmount } : {}) } : {}), ...(ready ? { ready: true } : {}),
      });
      await page.fresh();
      page.say(ready ? (page.owner ? "Ready. You can publish it" : "Ready. The owner can publish it") : "Saved");
      setV(first); onClose();
    } catch (err) {
      setError(words(err)); setBusy("");
      if (err instanceof RoadError && err.status === 409 && !err.body.missing) await page.fresh();
    }
  };
  const look = kindLook(v.type || r.type, country.transport);
  return (
    <>
      <Popup title={`${from.name} → ${to.name}`} side full width={560} busy={Boolean(busy)} onClose={() => leave(onClose)} picture={<PlaceIcon name={look.icon} colour={look.colour} />}
        footer={<><Btn busy={busy === "save"} disabled={Boolean(busy) || amount === null || (!dirty && i.state !== "unknown" && i.state !== "taken_down")} onClick={() => void save(false)}>Save</Btn>{live ? null : <Btn kind="main" busy={busy === "ready"} disabled={Boolean(busy) || !v.type || !standOk || !fareOk || backAmount === null} onClick={() => void save(true)}>Ready to publish</Btn>}</>}>
        <div className="pr-chips"><StateChip state={i.state} waiting={live && i.fare_next !== null} /></div>
        {newer ? <p className="pm-warn" role="status"><span>Someone else just changed this route. This is the newer one.</span></p> : null}
        <Block title="Kind of taxi" done={Boolean(v.type)}>{locked ? <p>{kindName(r.type, country.transport)}</p> : <KindTiles taxis={country.transport} value={v.type} onPick={(type) => set({ type })} />}</Block>
        <Block title="Leaves from" done={standOk}>
          {v.stands.map((s) => <div key={s.id} className="pr-stand"><PlaceIcon name={STAND.icon} colour={STAND.colour} /><button type="button" className="pr-standname" onClick={() => onStand(s.id)}><strong>{s.name}</strong>{s.on_map ? null : <small>Not on the map yet. Open it</small>}<ChevronRight size={18} aria-hidden="true" /></button><Btn aria-label={`Take off ${s.name}`} onClick={() => set({ stands: v.stands.filter((x) => x.id !== s.id) })}>Take off</Btn></div>)}
          {v.any ? null : <Btn onClick={() => setPicking(true)}>{v.stands.length ? "Add another stand" : "Choose a stand"}</Btn>}
          {v.stands.length ? null : <button type="button" className="pm-pickchip" aria-pressed={v.any} onClick={() => set({ any: !v.any })}><Check size={16} aria-hidden="true" />Anywhere in {from.name}</button>}
        </Block>
        <Block title="Usual fare" done={fareOk}>
          <MoneyBox label="Usual fare" hideLabel sign={sign} value={v.fare} onChange={(fare) => set({ fare, asked: false })} note={i.fare_next !== null && !changed && !i.fare_checked ? (i.fare_from === "file" ? ONE_FROM_FILE : "Check it") : i.checked_on && !changed ? `Checked ${dayMonth(i.checked_on)}` : undefined} />
          {amount === null ? <p className="pm-error" role="alert">Type the fare as a number</p> : typed && !changed && !(i.fare_next !== null && i.fare_checked) ? <button type="button" className="pm-pickchip" aria-pressed={v.right} onClick={() => set({ right: !v.right })}><Check size={16} aria-hidden="true" />{live && i.fare_next === null ? "Still right today" : "It's right"}</button> : null}
          {typed ? <button type="button" className="pm-pickchip" aria-pressed={v.asked} onClick={() => set({ asked: !v.asked })}><Check size={16} aria-hidden="true" />{v.any ? "I asked the driver" : "I asked at the stand"}</button> : null}
        </Block>
        {locked ? null : <Block title="Via (if any)" done><label className="pm-field"><span className="sr-only">Via</span><input value={v.via} maxLength={80} onChange={(e) => set({ via: e.target.value })} /></label></Block>}
        <Block title="It goes back too" done={v.back} side={<button type="button" role="switch" aria-checked={v.back} aria-label="It goes back too" className="pr-switch" disabled={o.state === "published"} onClick={() => set({ back: !v.back, backFare: "" })}><i /></button>}>
          {v.back && turned ? <MoneyBox label={`Fare from ${to.name}`} sign={sign} value={v.backFare} onChange={(backFare) => set({ backFare })} note="Leave it empty if you don't know" /> : null}
        </Block>
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {picking ? <StandPicker country={country} town={from} to={to} fresh={page.fresh} say={page.say} have={v.stands.map((s) => s.id)} onClose={() => setPicking(false)} onPick={(s) => { set({ stands: [...v.stands, s] }); setPicking(false); }} /> : null}
    </>
  );
}
