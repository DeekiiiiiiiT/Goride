// Dominion → Routes → Buses → Check stops: say where each bus stop really is, several at once or one at a time (docs/plans/jutc-buses.md §6)
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Link2, PersonStanding, Search, X } from "lucide-react";
import { PinMap, PinPicker, PlaceIcon, Popup, streetViewUrl, WORK_ICON, type At } from "@roam/platform-ops-ui";
import { busesWord, doubtLines, farLine, rightLabel, type BusHome, type GroupStop, type NextUp, type OneStop, type StopList } from "./busWords";
import { useUnsaved } from "./leave";
import { desk, road, RoadError, useRoadQuery, words, type Town } from "./roadApi";
import { Btn, BUS, Empty, Foot, Head, Loading, Shown, STAND, TownPicker } from "./roadParts";
import type { Page } from "./RoutesSection";

type Work = Page & { left: number; company: string; /** Saves, then shows the next one. */ act: (id: string, work: () => Promise<string>) => Promise<void>; busy: string; error: string };

export function BusStops(page: Page) {
  const { f, back, say, fresh } = page, next = useRoadQuery<NextUp>(`/buses/next${f.id ? `?stop=${encodeURIComponent(f.id)}` : ""}`), home = useRoadQuery<BusHome>("/buses"), d = next.data;
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const act = async (id: string, work: () => Promise<string>) => {
    setBusy(id); setError("");
    let ok = false;
    try { say(await work()); ok = true; } catch (err) { setError(words(err)); if (!(err instanceof RoadError) || (err.status !== 409 && err.status !== 404)) { setBusy(""); return; } }
    // Saved, or somebody else changed it first: what is there now.
    await fresh(); setBusy("");
    if (ok) { window.scrollTo(0, 0); if (f.id) back(); }
  };
  const work: Work = { ...page, left: d?.left ?? 0, company: home.data?.name || "JUTC", act, busy, error };
  if (d?.group) return <Group key={d.group.map((s) => s.id + s.seen).join()} {...work} stops={d.group} />;
  if (d?.stop) return <One key={d.stop.id + d.stop.seen} {...work} stop={d.stop} />;
  return <><Head title="Check stops" back={back} /><Shown query={next} rows={6}>{d ? <Empty title="Every stop is checked"><Btn kind="main" onClick={back}>Back to buses</Btn></Empty> : null}</Shown></>;
}
/** On a phone the list and the town have to show too. */
const tall = (desktop: number, phone: number) => (window.innerWidth < 768 ? phone : desktop);
const Left = ({ n }: { n: number }) => <span className="pm-chip">{n.toLocaleString("en-US")} left</span>;

/** Up to ten that look fine and are near each other. Tap the ones that don't. */
function Group({ stops, left, act, busy, error, back, canEdit }: Work & { stops: GroupStop[] }) {
  const [wrong, setWrong] = useState<Set<string>>(new Set()), flip = (id: string) => { if (canEdit && !busy) setWrong((was) => { const now = new Set(was); if (!now.delete(id)) now.add(id); return now; }); };
  const save = () => act("right", async () => {
    const right = stops.filter((s) => !wrong.has(s.id)).map((s) => ({ id: s.id, seen: s.seen }));
    await road("/buses/stops/right", "POST", { right, wrong: [...wrong] });
    return right.length ? `${right.length} ${right.length === 1 ? "stop" : "stops"} checked` : "One by one";
  });
  const buttons = canEdit ? <><Btn busy={busy === "skip"} disabled={Boolean(busy)} onClick={() => void act("skip", async () => { await road("/buses/stops/skip", "POST", { ids: stops.map((s) => s.id) }); return "Skipped for now"; })}>Skip</Btn><Btn kind="main" busy={busy === "right"} disabled={Boolean(busy)} onClick={() => void save()}>{rightLabel(stops.length, wrong.size)}</Btn></> : null;
  return (
    <>
      <Head title="Check stops" back={back} chips={<Left n={left} />} side={buttons ? <span className="pm-notphone pr-groupbtns">{buttons}</span> : null} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-two">
        <PinMap height={tall(520, 300)} link={false} pins={stops.map((s, i) => ({ lat: s.lat, lng: s.lng, icon: null, text: String(i + 1), bad: wrong.has(s.id) }))} onTap={(i) => flip(stops[i].id)} />
        <section className="pr-ways" aria-labelledby="bus-group"><h2 id="bus-group">{canEdit ? "Tap any that look wrong" : "Stops to check"}</h2>
          <ul className="pm-panel pr-stops" aria-label="Stops">{stops.map((s, i) => <li key={s.id}><button type="button" role="checkbox" aria-checked={wrong.has(s.id)} disabled={!canEdit} onClick={() => flip(s.id)}><span className="pr-stopno" aria-hidden="true">{i + 1}</span><span className="pm-itemtext"><strong>{s.name}</strong><small>{s.town} · {busesWord(s.buses)}</small></span>{wrong.has(s.id) ? <span className="pm-chip pr-chipbad">Looks wrong</span> : null}</button><a className="pm-btn" href={streetViewUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer" aria-label={`Street View at ${s.name}`}><PersonStanding size={18} aria-hidden="true" /><span className="pm-notphone">Street View</span></a></li>)}</ul>
        </section>
      </div>
      {buttons ? <Foot><span className="pr-footpair">{buttons}</span></Foot> : null}
    </>
  );
}

function One({ stop: s, left, company, act, busy, error, back, canEdit, owner, country, f }: Work & { stop: OneStop }) {
  const [at, setAt] = useState<At | null>(s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : null), [town, setTown] = useState<Town | null>(s.town), [finding, setFinding] = useState(false), [picking, setPicking] = useState<"" | "town" | "same">(""), [moved, setMoved] = useState(false), [townError, setTownError] = useState("");
  const allowed = canEdit, asks = s.live && !owner, turn = useRef(0);
  useUnsaved(moved && !busy);
  useEffect(() => () => { turn.current += 1; }, []);
  const move = (next: At) => {
    const mine = ++turn.current;
    setAt(next); setMoved(true); setFinding(true); setTownError("");
    // The town follows the pin. The last move wins.
    window.setTimeout(() => {
      if (mine !== turn.current) return;
      road<{ town: Town | null }>(`/buses/town?lat=${next.lat}&lng=${next.lng}`).then((r) => { if (mine === turn.current) { setTown(r.town); setFinding(false); } }, (err) => { if (mine === turn.current) { setTown(null); setTownError(words(err)); setFinding(false); } });
    }, 300);
  };
  const send = (id: string, body: object, said: string) => act(id, async () => ((await road<{ asked?: boolean }>(`/buses/stops/${s.id}`, "POST", { seen: s.seen, ...body })).asked ? "Sent to the owner" : said));
  const doubts = doubtLines(s, company), jump = s.towns[0], jumps = allowed && !s.checked && jump && s.doubt.some((d) => d === "named" || d === "no_pin");
  const buttons = allowed ? <>{f.id ? null : <Btn busy={busy === "skip"} disabled={Boolean(busy)} onClick={() => void act("skip", async () => { await road("/buses/stops/skip", "POST", { ids: [s.id] }); return "Skipped for now"; })}>Skip</Btn>}<Btn kind="main" busy={busy === "save"} disabled={Boolean(busy) || !at || !town || finding} onClick={() => void send("save", { lat: at!.lat, lng: at!.lng, town: town!.id }, `${s.name} saved`)}>{asks ? "Ask the owner" : "Save"}</Btn></> : null;
  // Only the ones close by: a far one with the same name would zoom the map right out.
  const others = s.ours.filter((o) => at && Math.abs(o.lat - at.lat) < 0.01 && Math.abs(o.lng - at.lng) < 0.01).map((o) => ({ lat: o.lat, lng: o.lng, icon: o.usable ? STAND.icon : "round-pushpin" }));
  return (
    <>
      <Head title={s.name} back={back} chips={s.checked ? <span className="pm-chip pm-chip-used">Checked</span> : f.id ? null : <Left n={left} />} side={buttons ? <span className="pm-notphone pr-groupbtns">{buttons}</span> : null} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {doubts.length ? <div className="pr-doubts">{doubts.map((t) => <p key={t}>{t}</p>)}{jumps ? <Btn disabled={Boolean(busy)} onClick={() => move({ lat: jump.lat, lng: jump.lng })}>Move the pin to {jump.name}</Btn> : null}</div> : null}
      <div className="pr-two">
        {allowed ? <PinPicker desk={desk} at={at} type="bus_stop" except={s.place?.id} icon={STAND.icon} radius={40} street height={tall(420, 230)} country={country.code} others={others} known={s.ours.map((o) => o.id)} onMove={move} copyLabel="Use this one" onOpenCopy={(p) => void send("place", { place: p.id }, `${s.name} saved`)} />
          : <PinMap street height={tall(420, 230)} link={false} pins={at ? [{ ...at, icon: STAND.icon }, ...others.map((o) => ({ ...o, main: false }))] : []} />}
        <div className="pr-ways">
          <section className="pm-panel pr-card pr-busone">
            <button type="button" className="pr-town pr-open1" disabled={!allowed || Boolean(busy)} onClick={() => setPicking("town")}><small>Town</small><strong data-none={town ? undefined : ""}>{finding ? "Finding it" : town ? town.name : at ? "Choose the town" : "Put the pin down first"}</strong>{allowed ? <ChevronRight size={20} aria-hidden="true" /> : null}</button>
            {townError ? <p className="pm-error" role="alert">{townError}</p> : null}
            {s.place?.with.length ? <p className="pm-quiet">Same place as {s.place.with.join(", ")}</p> : null}
            {s.asked ? <p>{owner ? "Staff want to move this stop. See Changes" : "A move is waiting for the owner"}</p> : asks ? <p>People already use this stop. The owner says yes to a move first</p> : null}
            {allowed ? <Btn icon={<Link2 size={18} aria-hidden="true" />} disabled={Boolean(busy)} onClick={() => setPicking("same")}>Same as another stop</Btn> : null}
          </section>
          {s.ours.length ? <section className="pm-panel pr-card" aria-labelledby="bus-ours"><h2 id="bus-ours">Already on our map</h2><ul className="pr-said">{s.ours.map((o) => <li key={o.id}><span className="pr-stand"><PlaceIcon name={o.usable ? STAND.icon : "round-pushpin"} colour={STAND.colour} /><span className="pm-itemtext"><strong>{o.name}</strong><small>{[o.address, farLine(o.metres)].filter(Boolean).join(" · ")}</small></span>{o.usable && allowed ? <Btn busy={busy === o.id} disabled={Boolean(busy)} onClick={() => void send(o.id, { place: o.id }, `${s.name} saved`)}>Use this one</Btn> : null}</span></li>)}</ul></section> : null}
          <section className="pm-panel pr-card" aria-labelledby="bus-uses"><h2 id="bus-uses">{busesWord(s.buses.length)} {s.buses.length === 1 ? "uses" : "use"} it</h2><span className="pr-signs">{[...s.buses].sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true })).map((b) => <span key={b.number} className="pr-sign" title={`${b.from} → ${b.to}`}>{b.number}</span>)}</span></section>
        </div>
      </div>
      {buttons ? <Foot><span className="pr-footpair">{buttons}</span></Foot> : null}
      {picking === "town" ? <TownPicker country={country.code} title="Which town is it in?" start={town?.name || ""} onClose={() => setPicking("")} onPick={(t) => { turn.current += 1; setFinding(false); setTownError(""); setTown(t); setMoved(true); setPicking(""); }} /> : null}
      {picking === "same" ? <SamePicker except={s.id} onClose={() => setPicking("")} onPick={(id, name) => { setPicking(""); void send("same", { same: id }, `Same place as ${name}`); }} /> : null}
    </>
  );
}

/** Only stops that are checked: the place they share has to be there first. */
function SamePicker({ except, onPick, onClose }: { except: string; onPick: (id: string, name: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(""), [text, setText] = useState("");
  useEffect(() => { const wait = window.setTimeout(() => setText(typed.trim()), 250); return () => window.clearTimeout(wait); }, [typed]);
  const found = useRoadQuery<StopList>(`/buses/stops?part=done&q=${encodeURIComponent(text)}`), rows = found.data?.rows.filter((r) => r.id !== except);
  return (
    <Popup title="Same as which stop?" full onClose={onClose}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a stop" placeholder="Search a stop" value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {found.isError ? <p className="pm-error" role="alert">{words(found.error)}</p> : !rows ? <Loading rows={3} /> : rows.length ? (
        <ul className="pm-pickrows" aria-label="Checked stops">{rows.map((r) => <li key={r.id}><button type="button" className="pm-row" onClick={() => onPick(r.id, r.name)}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{r.name}</strong><small>{[r.town, busesWord(r.buses)].filter(Boolean).join(" · ")}</small></span></button></li>)}</ul>
      ) : <div className="pm-empty"><PlaceIcon name={text ? WORK_ICON.noMatch : BUS.icon} size="hero" /><h3>{text ? "No checked stop by that name" : "No checked stops yet"}</h3><p>Check the other stop first, then join this one to it</p></div>}
    </Popup>
  );
}
