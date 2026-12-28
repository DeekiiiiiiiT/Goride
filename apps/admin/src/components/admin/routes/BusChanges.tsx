// Dominion → Routes → Buses → Changes: what the company's page says now, beside what people see. The owner says yes or no (docs/plans/jutc-buses.md §6)
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { PinMap, PlaceIcon, Popup } from "@roam/platform-ops-ui";
import { BusSign } from "./BusList";
import { busesWord, changeLines, changeTitle, firstPart, kindWord, lineName, MADE, metresBetween, farLine, type BusChange, type BusHome, type ChangeList, type ChangePart } from "./busWords";
import { road, useRoadQuery, words } from "./roadApi";
import { Btn, Confirm, Empty, Foot, Head, Loading, Shown, STAND } from "./roadParts";
import { money } from "./roadFormat";
import type { Page } from "./RoutesSection";

const PARTS = [["fares", "Fares"], ["buses", "Buses"], ["stops", "Stops"]] as const;
type Answer = "use" | "not-now" | "bring-back";
const NAMES = { cash: "Cash fare", card: "Card fare" } as const;

export function BusChanges({ country, f, open, change, back, say, fresh, canEdit, owner }: Page) {
  const company = useRoadQuery<BusHome>("/buses").data?.name || "JUTC", count = useRoadQuery<ChangeList>("/buses/changes?part=fares"), counts = count.data?.counts;
  const away = f.state === "away", part: ChangePart = away || PARTS.some(([k]) => k === f.state) ? (f.state as ChangePart) : firstPart(counts);
  const list = useInfiniteQuery({ queryKey: ["road", "buschanges", part], initialPageParam: 0, networkMode: "always", retry: 1, staleTime: 10_000, enabled: Boolean(counts) || count.isError || Boolean(f.state), queryFn: ({ pageParam }) => road<ChangeList>(`/buses/changes?part=${part}&skip=${pageParam}`), getNextPageParam: (last, pages) => { const have = pages.reduce((n, p) => n + p.rows.length, 0); return last.rows.length && have < last.total ? have : undefined; } });
  const d = list.data?.pages[0], rows = useMemo(() => [...new Map((list.data?.pages || []).flatMap((p) => p.rows).map((r) => [r.key, r])).values()], [list.data]);
  const [busy, setBusy] = useState(""), [wrong, setWrong] = useState<{ key: string; text: string } | null>(null), [all, setAll] = useState(false), [taking, setTaking] = useState<BusChange | null>(null), [seeing, setSeeing] = useState<BusChange | null>(null);
  const end = useRef<HTMLDivElement>(null), next = list.fetchNextPage, canMore = list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError;
  useEffect(() => { const el = end.current; if (!el || !canMore) return; const seen = new IntersectionObserver((e) => { if (e[0].isIntersecting) void next(); }, { rootMargin: "600px" }); seen.observe(el); return () => seen.disconnect(); }, [canMore, next, rows.length]);
  useEffect(() => setWrong(null), [part]);

  const m = (n: number | null | undefined) => (n === null || n === undefined ? "No fare" : money(n, country)), send = (i: BusChange, what: Answer) => road(`/buses/changes/${what}`, "POST", { key: i.key, rev: i.rev });
  const act = async (i: BusChange, what: Answer) => {
    setBusy(i.key + what); setWrong(null);
    try { await send(i, what); say(what === "use" ? MADE[i.what] : what === "bring-back" ? "Back in Changes" : i.what === "asked" ? "Left as it is" : "Put away"); setSeeing(null); } catch (err) { setWrong({ key: i.key, text: words(err) }); }
    await fresh(); setBusy("");
  };
  const buttons = (i: BusChange) => {
    if (!owner) return null;
    if (away) return <Btn busy={busy === `${i.key}bring-back`} disabled={Boolean(busy)} onClick={() => void act(i, "bring-back")}>Bring back</Btn>;
    const yes = { fare: "Use it", new: "Add it", number: "Use it", stops: "Use it", kind: "Use it", gone: "Take down", moved: "Use it", asked: "Say yes" }[i.what], no = i.what === "asked" ? "No" : i.what === "gone" ? "Keep it" : "Not now";
    return <><Btn busy={busy === `${i.key}not-now`} disabled={Boolean(busy)} onClick={() => void act(i, "not-now")}>{no}</Btn><Btn kind={i.what === "gone" ? "stop" : "main"} busy={busy === `${i.key}use`} disabled={Boolean(busy) || i.ends > 0} onClick={() => (i.what === "gone" ? setTaking(i) : void act(i, "use"))}>{yes}</Btn></>;
  };
  const versus = (label: string, was: string, now: string) => <div key={label} className="pr-change">{label ? <small>{label}</small> : null}<div className="pr-versus"><div><small>Ours</small><strong>{was}</strong></div><div data-new><small>{company}</small><strong>{now}</strong></div></div></div>;
  const card = (i: BusChange) => {
    const about = i.stop !== null, ends = i.what === "stops" && !away ? [i.new.stops![0], i.new.stops![i.new.stops!.length - 1]].filter((s, n, a) => !s.checked && a.findIndex((x) => x.id === s.id) === n) : [];
    return (
      <li key={i.key} className="pm-panel pr-card" data-what={i.what}>
        <header>{about ? <PlaceIcon name={STAND.icon} colour={STAND.colour} /> : <BusSign number={i.number!} />}<strong>{about ? i.name : lineName({ from: i.from || "", to: i.to || "", loop: i.from === i.to })}</strong></header>
        {i.what === "fare" ? null : <p>{changeTitle(i, company)}</p>}
        {i.what === "fare" ? (["cash", "card"] as const).filter((k) => (i.old[k] ?? null) !== (i.new[k] ?? null)).map((k) => versus(NAMES[k], m(i.old[k]), m(i.new[k])))
          : i.what === "number" ? versus("", i.old.number!, i.new.number!) : i.what === "kind" ? versus("", kindWord(i.old.kind!), kindWord(i.new.kind!))
          : i.what === "stops" ? versus("", `${i.old.stops!.length} stops`, `${i.new.stops!.length} stops`) : null}
        {changeLines(i, m).map((t) => <p key={t} className="pm-quiet">{t}</p>)}
        {ends.length ? <ul className="pr-lacks">{ends.map((s) => <li key={s.id}><span>Check {s.name} first</span>{canEdit ? <Btn onClick={() => open({ view: "busstops", id: s.id })}>Check it</Btn> : null}</li>)}</ul> : null}
        {wrong?.key === i.key && !seeing && !taking ? <p className="pm-error" role="alert">{wrong.text}</p> : null}
        <div className="pr-cardbtns">{about ? <Btn icon={<MapPin size={18} aria-hidden="true" />} onClick={() => { setWrong(null); setSeeing(i); }}>See the map</Btn> : null}{i.route ? <Btn onClick={() => open({ view: "bus", id: i.route! })}>Open bus</Btn> : null}{buttons(i)}</div>
      </li>
    );
  };
  const many = owner && part === "fares" && d && d.all > 1 ? <Btn kind="main" disabled={Boolean(busy)} onClick={() => setAll(true)}>Use all {d.all.toLocaleString("en-US")}</Btn> : null, none = counts && !counts.fares && !counts.buses && !counts.stops;
  return (
    <>
      <Head title={away ? "Put away" : "Changes"} back={back} side={many ? <span className="pm-notphone">{many}</span> : null} />
      {away || none ? null : <div className="pm-tabs" role="tablist" aria-label="What changed">{PARTS.map(([key, label]) => <button key={key} type="button" role="tab" className="pm-tab" aria-selected={part === key} onClick={() => change({ state: key })}>{label}{counts?.[key] ? <span className="pm-tabcount">{counts[key].toLocaleString("en-US")}</span> : null}</button>)}</div>}
      {/* The card it was about may be gone now. */}
      {wrong && !rows.some((r) => r.key === wrong.key) ? <p className="pm-error" role="alert">{wrong.text}</p> : null}
      <Shown query={list} rows={5}>
        {rows.length ? <ul className="pr-cards" aria-label={away ? "Put away" : "Changes"}>{rows.map(card)}</ul> : <Empty title={away ? "Nothing put away" : none ? "Everything is up to date" : "Nothing here"} />}
        {list.isFetchNextPageError ? <Btn onClick={() => void next()}>Show more</Btn> : list.hasNextPage ? <div ref={end}><Loading rows={2} /></div> : null}
      </Shown>
      {!away && counts?.away ? <div><Btn onClick={() => open({ view: "buschanges", state: "away" })}>Put away ({counts.away.toLocaleString("en-US")})</Btn></div> : null}
      {many ? <Foot>{many}</Foot> : null}
      {all && d ? <Confirm title={`Use all ${d.all.toLocaleString("en-US")} fares?`} text="People see the new fares at once." yes="Use all" onClose={() => { setAll(false); void fresh(); }} run={async () => { const r = await road<{ used: number }>("/buses/changes/fares", "POST", { mark: d.mark }); await fresh(); say(`${r.used.toLocaleString("en-US")} fares changed`); }} /> : null}
      {taking ? <Confirm title={`Take down bus ${taking.number}?`} text={taking.live ? "People won't see it in Roam Plug." : undefined} yes="Take down" stop onClose={() => { setTaking(null); void fresh(); }} run={async () => { await send(taking, "use"); say(MADE.gone); }} /> : null}
      {seeing ? <Popup title={seeing.name || "Stop"} busy={Boolean(busy)} onClose={() => { setSeeing(null); setWrong(null); }} footer={buttons(seeing) || undefined}>
        <SpotMap i={seeing} company={company} />
        {wrong?.key === seeing.key ? <p className="pm-error" role="alert">{wrong.text}</p> : null}
        <p className="pm-quiet">{busesWord(seeing.buses || 0)} {seeing.buses === 1 ? "uses" : "use"} it</p>
        <Btn onClick={() => { const id = seeing.stop!; setSeeing(null); open({ view: "busstops", id }); }}>Open the stop</Btn>
      </Popup> : null}
    </>
  );
}

/** Where it is now, and where it would go. */
function SpotMap({ i, company }: { i: BusChange; company: string }) {
  const was = i.old.lat != null && i.old.lng != null ? { lat: i.old.lat, lng: i.old.lng } : null, now = i.new.lat != null && i.new.lng != null ? { lat: i.new.lat, lng: i.new.lng } : null, there = i.what === "asked" ? "Where staff want it" : `Where ${company} has it`;
  return <>
    <PinMap height={260} link={false} pins={[...(was ? [{ ...was, icon: null, text: "1" }] : []), ...(now ? [{ ...now, icon: null, text: was ? "2" : "1", main: true }] : [])]} />
    <ol className="pr-spots">{was ? <li><b aria-hidden="true">1</b>Where it is now</li> : null}{now ? <li><b aria-hidden="true">{was ? 2 : 1}</b><span>{there}{was ? <small>{farLine(metresBetween(was, now))}</small> : null}</span></li> : null}</ol>
  </>;
}
