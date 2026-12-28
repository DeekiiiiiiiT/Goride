// Dominion → Routes → Buses → one bus: what people see, what it still needs, and the owner's buttons (docs/plans/jutc-buses.md §6)
import { useState } from "react";
import { ChevronRight, CircleAlert, Plus } from "lucide-react";
import { PinMap, PlaceIcon, Popup } from "@roam/platform-ops-ui";
import { BusSign } from "./BusList";
import { kindWord, lackLine, lineName, saidLine, standing, type DeskBus } from "./busWords";
import { road, useRoadQuery, words } from "./roadApi";
import { Btn, Confirm, fareOf, Foot, Head, MoneyBox, Shown, STAND } from "./roadParts";
import { dayMonth, money } from "./roadFormat";
import type { Page } from "./RoutesSection";

const NAMES = { cash: "Cash", card: "SmartFare card" } as const;
/** Today where the owner is, for the date box. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function BusPage(page: Page) {
  const { country, f, back, open, say, fresh, canEdit, owner } = page, query = useRoadQuery<DeskBus>(`/buses/routes/${encodeURIComponent(f.id)}`), b = query.data;
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [asking, setAsking] = useState<"" | "down" | "right">(""), [fare, setFare] = useState<"cash" | "card" | null>(null);
  if (!b) return <><Head title="Bus" back={back} /><Shown query={query}>{null}</Shown></>;
  const m = (n: number) => money(n, country), [word, colour] = standing(b), pins = b.stops.filter((s) => s.lat !== null && s.lng !== null && s.checked), kinds = (b.kind === "premium" ? ["card"] : ["cash", "card"]) as ("cash" | "card")[];
  const act = async (what: "publish" | "up", done: string) => { setBusy(what); setError(""); try { await road(`/buses/routes/${b.id}/${what}`, "POST", { seen: b.seen }); say(done); } catch (err) { setError(words(err)); } await fresh(); setBusy(""); };
  const decide = (used: boolean, reason?: string) => road(`/buses/routes/${b.id}/reports`, "POST", { until: b.reports[0].at, used, ...(reason ? { reason } : {}) });
  const button = !owner ? null : b.state === "to_check" ? <Btn kind="main" busy={busy === "publish"} disabled={Boolean(busy || b.missing.length)} onClick={() => void act("publish", "Published")}>Publish</Btn> : b.state === "taken_down" ? <Btn busy={busy === "up"} disabled={Boolean(busy)} onClick={() => void act("up", "Put back. Check it, then publish it")}>Put it back</Btn> : <Btn kind="stop" disabled={Boolean(busy)} onClick={() => setAsking("down")}>Take down</Btn>;
  const lost = { start: b.stops[0], end: b.stops[b.stops.length - 1] };
  return (
    <>
      <Head title={lineName(b)} back={back} picture={<BusSign number={b.number} big />} chips={<span className={`pm-chip ${colour}`}>{word}</span>} side={button ? <span className="pm-notphone">{button}</span> : null} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {b.state !== "taken_down" && b.missing.length ? <section className="pm-panel pr-card" aria-label="What it needs"><header><strong>{b.state === "published" ? "Hidden until this is fixed" : "Before you can publish it"}</strong></header>
        <ul className="pr-lacks">{b.missing.map((k) => <li key={k}><CircleAlert size={20} aria-hidden="true" /><span>{lackLine(k, b)}</span>{(k === "start" || k === "end") && canEdit ? <Btn onClick={() => open({ view: "busstops", id: lost[k].id })}>Check it</Btn> : k === "fare" && owner ? <Btn onClick={() => setFare(kinds[0])}>Add a fare</Btn> : null}</li>)}</ul></section> : null}
      {b.reports.length ? <section className="pm-panel pr-card" aria-label="What people said"><header><strong>What people said</strong></header>
        <ul className="pr-said">{b.reports.map((r, i) => <li key={i}><b>{saidLine(r, m)}</b>{r.note ? <span>{r.note}</span> : null}</li>)}</ul>
        {canEdit ? <div className="pr-cardbtns"><Btn kind="main" busy={busy === "fixed"} disabled={Boolean(busy)} onClick={async () => { setBusy("fixed"); setError(""); try { await decide(true); say("Thanks sent"); } catch (err) { setError(words(err)); } await fresh(); setBusy(""); }}>I fixed it</Btn><Btn disabled={Boolean(busy)} onClick={() => setAsking("right")}>It's right</Btn></div> : null}</section> : null}
      <div className="pr-busgrid">
        <section className="pm-panel pm-block" aria-label="Stops"><h2>{b.loop ? "Main stops, one way round" : "Main stops"}</h2>
          {pins.length ? <PinMap key={pins.map((s) => s.id).join()} pins={pins.map((s, i) => ({ lat: s.lat!, lng: s.lng!, icon: null, text: String(i + 1), main: i === 0 || i === pins.length - 1 }))} colour="#1d4ed8" height={260} /> : null}
          <ol className="pr-busstops">{b.stops.map((s, i) => <li key={`${s.id}-${i}`}><button type="button" onClick={() => open({ view: "busstops", id: s.id })}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{s.name}</strong>{s.town ? <small>{s.town}</small> : null}</span>{s.checked ? null : <span className="pm-chip pm-chip-wait">To check</span>}<ChevronRight size={20} aria-hidden="true" /></button></li>)}</ol>
          {b.stops.some((s, i) => !s.checked && i > 0 && i < b.stops.length - 1) ? <p className="pm-quiet">People don't see a stop until it's checked.</p> : null}
        </section>
        <section className="pm-panel pm-block" aria-label="Fares"><h2>Fares</h2>
          <dl className="pr-busfares">{kinds.map((k) => { const x = b.fares[k]; return <div key={k}><dt>{NAMES[k]}</dt><dd>{x ? <><strong>{m(x.amount)}</strong><small>{x.came_from === "typed" ? `Typed in: ${x.note}` : `From ${b.company}'s page`}{x.checked ? `. Checked ${dayMonth(x.checked)}` : ""}</small></> : <strong data-none>No fare</strong>}{owner && x?.came_from !== "page" ? <Btn icon={x ? undefined : <Plus size={18} aria-hidden="true" />} aria-label={`${x ? "Change" : "Add"} the ${k} fare`} onClick={() => setFare(k)}>{x ? "Change" : "Add"}</Btn> : null}</dd></div>; })}</dl>
          <p className="pm-quiet">{kindWord(b.kind)} bus. {b.kind === "country" ? "The fare is for the whole way." : b.kind === "premium" ? "It takes the card only." : "One fare, wherever you get on."}</p>
        </section>
      </div>
      {button ? <Foot>{button}</Foot> : null}
      {asking === "down" ? <Confirm title={`Take down bus ${b.number}?`} text="People won't see it in Roam Plug." yes="Take down" stop onClose={() => setAsking("")} run={async () => { try { await road(`/buses/routes/${b.id}/down`, "POST", { seen: b.seen }); say("Taken down"); } finally { await fresh(); } }} /> : null}
      {asking === "right" ? <Confirm title={`Bus ${b.number} is right?`} yes="It's right" reason={{ label: "Why? They will see this", quick: ["We checked, it's right", "We couldn't check this one"] }} onClose={() => setAsking("")} run={async (reason) => { await decide(false, reason); await fresh(); say("Saved"); }} /> : null}
      {fare ? <FareBox bus={b} kind={fare} sign={country.money_sign || "$"} onClose={() => setFare(null)} onSaved={async () => { setFare(null); await fresh(); say("Saved"); }} /> : null}
    </>
  );
}

function FareBox({ bus, kind, sign, onClose, onSaved }: { bus: DeskBus; kind: "cash" | "card"; sign: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const had = bus.fares[kind], [v, setV] = useState({ amount: had ? String(had.amount) : "", from: had?.note || "", day: today() }), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const amount = fareOf(v.amount), set = (next: Partial<typeof v>) => { setV({ ...v, ...next }); setError(""); };
  const save = async () => { setBusy(true); setError(""); try { await road(`/buses/routes/${bus.id}/fare`, "POST", { seen: bus.seen, kind, amount, from: v.from.trim(), day: v.day }); await onSaved(); } catch (err) { setError(words(err)); setBusy(false); } };
  return (
    <Popup title={`${NAMES[kind]} fare, bus ${bus.number}`} busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Cancel</Btn><Btn kind="main" busy={busy} disabled={!amount || v.from.trim().length < 3 || !v.day} onClick={() => void save()}>Save</Btn></>}>
      <MoneyBox label={bus.kind === "country" ? "Fare for the whole way" : "Fare"} sign={sign} value={v.amount} onChange={(next) => set({ amount: next })} />
      {amount === null ? <p className="pm-error" role="alert">Type the fare as a number</p> : null}
      <label className="pm-field"><span>Where did it come from?</span><input value={v.from} maxLength={200} placeholder="The driver, a notice, a news page" onChange={(e) => set({ from: e.target.value })} /></label>
      <label className="pm-field"><span>When was it right?</span><input type="date" value={v.day} max={today()} onChange={(e) => set({ day: e.target.value })} /></label>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
