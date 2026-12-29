import { useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui";
import { AddRoute } from "./AddRoute";
import { road, useRoadQuery, words, type FareAsk, type Idea, type PlaceAsk } from "./roadApi";
import { Btn, Confirm, Empty, Head, kindLook, Line, Shown } from "./roadParts";
import { isBus, kindName, money, peopleLine, WHAT } from "./roadFormat";
import type { Page } from "./RoutesSection";

const WHY = "Why not? They will see this";
const Count = ({ n }: { n: number | undefined }) => (n ? <span className="pm-chip pm-chip-wait">{n}</span> : null);
const Cards = ({ children, label }: { children: ReactNode; label: string }) => <ul className="pr-cards" aria-label={label}>{children}</ul>;

/** One decision at a time: the button that was pressed turns, and what went wrong shows on its card. */
function useDecide(fresh: () => Promise<void>, say: (text: string) => void) {
  const [busy, setBusy] = useState(""), [error, setError] = useState<{ id: string; text: string } | null>(null);
  const run = async (id: string, work: () => Promise<unknown>, done: string) => { setBusy(id); setError(null); try { await work(); say(done); } catch (err) { setError({ id, text: words(err) }); } await fresh(); setBusy(""); };
  return { busy, run, wrong: (id: string) => (error?.id === id ? <p className="pm-error" role="alert">{error.text}</p> : null) };
}

export function FaresToCheck({ country, back, open, say, fresh, canEdit }: Page) {
  const list = useRoadQuery<{ fares: FareAsk[] }>(`/fares-to-check?country=${country.code}`), rows = list.data?.fares, act = useDecide(fresh, say), [keep, setKeep] = useState<FareAsk | null>(null), [far, setFar] = useState<FareAsk | null>(null);
  const send = (a: FareAsk, amount: number | null, reason?: string) => road<{ live: boolean }>(`/fares-to-check/${a.route}/${a.way}`, "POST", { seen: a.seen, until: a.last_at, amount, ...(reason ? { reason } : {}) });
  return (
    <>
      <Head title="Fares to check" back={back} chips={<Count n={rows?.length} />} />
      <Shown query={list}>{rows?.length ? <Cards label="Fares">{rows.map((a) => { const id = a.route + a.way; return (
        <li key={id} className="pm-panel pr-card"><button type="button" className="pr-cardhead" onClick={() => open({ view: "route", id: a.route })}><Line bus={isBus(a.type, country.transport)} /><strong>{a.from} → {a.to}</strong>{a.via ? <small>via {a.via}</small> : null}</button>
          <div className="pr-versus"><div><small>Ours</small><strong>{a.ours === null ? "None" : money(a.ours, country)}</strong></div><div data-new><small>People paid</small><strong>{money(a.paid, country)}</strong></div></div>
          <p className="pm-quiet">{peopleLine(a.people, a.first_at)}{a.low !== a.high ? ` · ${money(a.low, country)} to ${money(a.high, country)}` : ""}</p>
          {a.far_off ? <span className="pm-chip pm-chip-wait">Far from ours</span> : null}
          {act.wrong(id)}
          {canEdit ? <div className="pr-cardbtns"><Btn kind="main" busy={act.busy === id} disabled={Boolean(act.busy)} onClick={() => (a.far_off ? setFar(a) : void act.run(id, () => send(a, a.paid), "Saved"))}>Use this fare</Btn><Btn disabled={Boolean(act.busy)} onClick={() => setKeep(a)}>{a.ours === null ? "Don't use it" : "Keep ours"}</Btn></div> : null}
        </li>); })}</Cards> : <Empty title="All caught up" text="Nobody has reported a different fare" />}</Shown>
      {keep ? <Confirm title={keep.ours === null ? "Don't use this fare?" : `Keep ${money(keep.ours, country)}?`} yes={keep.ours === null ? "Don't use it" : "Keep ours"} reason={{ label: WHY, quick: ["We checked, it's still the usual fare", "That was a special trip"] }} onClose={() => setKeep(null)} run={async (reason) => { await send(keep, null, reason); await fresh(); say("Saved"); }} /> : null}
      {far ? <Confirm title={`Use ${money(far.paid, country)}?`} text={`Ours is ${money(far.ours, country)}. That's a big change.`} yes="Use this fare" onClose={() => setFar(null)} run={async () => { await send(far, far.paid); await fresh(); say("Saved"); }} /> : null}
    </>
  );
}

export function PlaceReports({ country, back, say, fresh, canEdit }: Page) {
  const list = useRoadQuery<{ reports: PlaceAsk[] }>(`/place-reports?country=${country.code}`), rows = list.data?.reports, act = useDecide(fresh, say), [no, setNo] = useState<PlaceAsk | null>(null), [gone, setGone] = useState<PlaceAsk | null>(null);
  const send = (a: PlaceAsk, used: boolean, reason?: string) => road(`/place-reports/${encodeURIComponent(a.place)}`, "POST", { until: a.last_at, used, ...(reason ? { reason } : {}) });
  return (
    <>
      <Head title="Something's wrong" back={back} chips={<Count n={rows?.length} />} />
      <Shown query={list}>{rows?.length ? <Cards label="Reports">{rows.map((a) => (
        <li key={a.place} className="pm-panel pr-card"><header><strong>{a.name}</strong>{a.area ? <small>{a.area}</small> : null}</header>
          <ul className="pr-said">{a.said.map((s, i) => <li key={i}><b>{WHAT[s.what] || "Something else"}{s.price ? `: ${money(s.price, country)}` : ""}</b>{s.note ? <span>{s.note}</span> : null}</li>)}</ul>
          <p className="pm-quiet">{a.people} {a.people === 1 ? "person" : "people"}</p>
          {a.hidden ? <span className="pm-chip pm-chip-wait">Hidden until you decide</span> : null}
          {act.wrong(a.place)}
          <div className="pr-cardbtns"><a className="pm-btn" target="_blank" rel="noreferrer" href={`/?page=places-register&place=${encodeURIComponent(a.place)}`}><ExternalLink size={18} aria-hidden="true" />Open the place</a>{canEdit ? <><Btn kind="main" busy={act.busy === a.place} disabled={Boolean(act.busy)} onClick={() => void act.run(a.place, () => send(a, true), "Thanks sent")}>I fixed it</Btn>{a.said.some((s) => ["not_here", "closed"].includes(s.what)) ? <Btn disabled={Boolean(act.busy)} onClick={() => setGone(a)}>It's gone</Btn> : null}<Btn disabled={Boolean(act.busy)} onClick={() => setNo(a)}>Not used</Btn></> : null}</div>
        </li>))}</Cards> : <Empty title="All caught up" text="Nobody has reported a place" />}</Shown>
      {no ? <Confirm title={`${no.name} is right?`} yes="Not used" reason={{ label: WHY, quick: ["We checked, it's right", "We couldn't check this one"] }} onClose={() => setNo(null)} run={async (reason) => { await send(no, false, reason); await fresh(); say("Saved"); }} /> : null}
      {gone ? <Confirm title={`Close ${gone.name}?`} text="It comes off Roam Plug for good." stop yes="It's gone" onClose={() => setGone(null)} run={async () => { await road(`/place-reports/${encodeURIComponent(gone.place)}`, "POST", { until: gone.last_at, gone: true }); await fresh(); say("Closed"); }} /> : null}
    </>
  );
}

export function RouteIdeas({ country, back, open, say, fresh, canEdit }: Page) {
  const list = useRoadQuery<{ ideas: Idea[] }>(`/route-ideas?country=${country.code}`), rows = list.data?.ideas, [no, setNo] = useState<Idea | null>(null), [add, setAdd] = useState<Idea | null>(null);
  const send = (a: Idea, used: boolean, reason?: string) => road("/route-ideas", "POST", { ids: a.ids, used, ...(reason ? { reason } : {}) });
  return (
    <>
      <Head title="Suggested routes" back={back} chips={<Count n={rows?.length} />} />
      <Shown query={list}>{rows?.length ? <Cards label="Suggestions">{rows.map((a) => (
        <li key={a.ids[0]} className="pm-panel pr-card"><header><Line bus={isBus(a.types[0] || "", country.transport)} /><strong>{a.from} → {a.to}</strong></header>
          <div className="pr-facts">{a.types.map((t) => <span key={t} className="pr-kind"><PlaceIcon size="small" name={kindLook(t, country.transport).icon} colour={kindLook(t, country.transport).colour} />{kindName(t, country.transport)}</span>)}{a.fares.length ? <span className="pr-kind"><b>{a.fares.map((f) => money(f, country)).join(", ")}</b></span> : null}</div>
          {a.notes.length ? <ul className="pr-said">{a.notes.map((n) => <li key={n}><span>{n}</span></li>)}</ul> : null}
          <p className="pm-quiet">{peopleLine(a.people, a.first_at)}</p>
          {canEdit ? <div className="pr-cardbtns"><Btn kind="main" onClick={() => setAdd(a)}>Add it</Btn><Btn onClick={() => setNo(a)}>Not used</Btn></div> : null}
        </li>))}</Cards> : <Empty title="All caught up" text="Nobody has suggested a route" />}</Shown>
      {no ? <Confirm title={`Don't add ${no.from} → ${no.to}?`} yes="Don't add it" reason={{ label: WHY, quick: ["We already have it", "We couldn't find that taxi"] }} onClose={() => setNo(null)} run={async (reason) => { await send(no, false, reason); await fresh(); say("Saved"); }} /> : null}
      {add ? <AddRoute country={country} start={{ fromWords: add.from, toWords: add.to, type: country.transport.some((t) => t.slug === add.types[0]) ? add.types[0] : "", fare: add.fares[0] }} onClose={() => setAdd(null)} onAdded={async (id, already) => {
        // The route is in; the thank-you may fail on its own, and then the suggestion simply stays on the list.
        const told = await send(add, true).then(() => true, () => false);
        setAdd(null); void fresh(); say(told ? (already ? "That route was already here" : "Added") : "Added. The suggestion is still on the list");
        window.setTimeout(() => open({ view: "route", id }));
      }} /> : null}
    </>
  );
}
