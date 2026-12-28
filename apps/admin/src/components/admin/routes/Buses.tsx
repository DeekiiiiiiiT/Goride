// Dominion → Routes → Buses: load a bus company's own page, and see which stops still need checking (docs/plans/jutc-buses.md §6)
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, MapPin, MoreHorizontal, RefreshCw, Search, X } from "lucide-react";
import { PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { busesWord, readLine, type BusHome, type StopList } from "./busWords";
import { road, useRoadQuery, words, type Country } from "./roadApi";
import { Btn, BUS, Empty, Foot, Head, Loading, Shown, STAND } from "./roadParts";
import type { Page } from "./RoutesSection";

/** Taxis and buses, side by side. Only where there is a bus company. */
export function RouteTabs({ on, country, open }: { on: "taxis" | "buses"; country: Country; open: Page["open"] }) {
  const data = useRoadQuery<BusHome>(country.code === "JM" ? "/buses" : null).data, todo = data ? data.left + data.changes : 0;
  if (country.code !== "JM") return null;
  return <div className="pm-tabs" role="tablist" aria-label="Taxis or buses">{([["taxis", "Taxis", ""], ["buses", "Buses", "buses"]] as const).map(([key, label, view]) => <button key={key} type="button" role="tab" className="pm-tab" aria-selected={on === key} onClick={() => { if (on !== key) open(view ? { view } : {}); }}>{label}{key === "buses" && todo ? <span className="pm-tabcount">{todo.toLocaleString("en-US")}</span> : null}</button>)}</div>;
}

export function Buses(page: Page) {
  const { country, f, open, change, say, fresh, canEdit, owner } = page, home = useRoadQuery<BusHome>("/buses"), h = home.data, done = f.state === "done";
  const [typed, setTyped] = useState(f.q), [searching, setSearching] = useState(Boolean(f.q)), [checking, setChecking] = useState(""), [busy, setBusy] = useState(""), [wrong, setWrong] = useState(""), [about, setAbout] = useState(false);
  useEffect(() => { if (typed.trim() === f.q) return; const wait = window.setTimeout(() => change({ q: typed.trim() }), 300); return () => window.clearTimeout(wait); }, [typed, f.q, change]);
  const list = useInfiniteQuery({ queryKey: ["road", "busstops", done, f.q], initialPageParam: 0, networkMode: "always", retry: 1, staleTime: 10_000, enabled: Boolean(h?.buses), queryFn: ({ pageParam }) => road<StopList>(`/buses/stops?part=${done ? "done" : "check"}&q=${encodeURIComponent(f.q)}&skip=${pageParam}`), getNextPageParam: (last, pages) => { const have = pages.reduce((n, p) => n + p.rows.length, 0); return last.rows.length && have < last.total ? have : undefined; } });
  const rows = useMemo(() => [...new Map((list.data?.pages || []).flatMap((p) => p.rows).map((r) => [r.id, r])).values()], [list.data]);
  const end = useRef<HTMLDivElement>(null), next = list.fetchNextPage, canMore = list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError;
  useEffect(() => { const el = end.current; if (!el || !canMore) return; const seen = new IntersectionObserver((e) => { if (e[0].isIntersecting) void next(); }, { rootMargin: "600px" }); seen.observe(el); return () => seen.disconnect(); }, [canMore, next, rows.length]);

  const check = async () => {
    setChecking("Reading their page"); setWrong("");
    try {
      let why: string | null = null;
      // Read it, then put it in: two short steps.
      for (let i = 0, more = true; more && i < 4; i++) { if (i) setChecking("Loading the buses"); const r = await road<{ more: boolean; why: string | null; held: boolean }>("/buses/check", "POST", { more: i > 0 }); more = r.more; if (!r.held) why = r.why ?? why; }
      if (why) setWrong(why); else say("Checked");
    } catch (err) { setWrong(words(err)); }
    await fresh(); setChecking("");
  };
  const held = async (use: boolean) => {
    setBusy(use ? "yes" : "no"); setWrong("");
    try { await road("/buses/held", "POST", { use }); if (use) await road("/buses/check", "POST", { more: true }); say(use ? "Used" : "Thrown away"); } catch (err) { setWrong(words(err)); }
    await fresh(); setBusy("");
  };
  const needs = h ? ([["Changes", h.changes, "memo", "#e4edff", { view: "buschanges" }], ["Ready to publish", owner ? h.ready : 0, "vertical-traffic-light", "#e4edff", { view: "buslist", state: "ready" }], ["Hidden: lost a stop or its fare", h.hidden, "warning", "#fef3c7", { view: "buslist", state: "hidden" }], ["Something's wrong", h.reports, "megaphone", "#ffe4e6", { view: "buslist", state: "reports" }]] as const).filter((n) => n[1]) : [];
  const start = canEdit && h?.left ? <Btn kind="main" icon={<MapPin size={18} aria-hidden="true" />} disabled={Boolean(checking)} onClick={() => open({ view: "busstops" })}>Check stops</Btn> : null, line = h ? readLine(h) : null;
  const again = (label: string, main = false) => <Btn kind={main ? "main" : ""} icon={<RefreshCw size={18} aria-hidden="true" />} busy={Boolean(checking)} disabled={Boolean(busy)} onClick={() => void check()}>{label}</Btn>;
  return (
    <>
      <Head title="Routes and fares" side={start ? <span className="pm-notphone">{start}</span> : null} />
      <RouteTabs on="buses" country={country} open={open} />
      <Shown query={home}>{h ? <>
        {h.buses ? <div className="pr-busline">{checking ? <p className="pr-checked" role="status"><RefreshCw size={16} className="pm-turn" aria-hidden="true" />{checking}</p> : <p className="pr-checked" data-bad={line!.bad || undefined}>{line!.text}</p>}{canEdit ? again("Check now") : null}<button type="button" className="pm-iconbtn pm-round" aria-label="About checks" onClick={() => setAbout(true)}><MoreHorizontal size={20} /></button></div> : null}
        {wrong ? <p className="pm-error" role="alert">{wrong}</p> : null}
        {h.held ? <section className="pm-panel pr-card" aria-label="Looked wrong"><header><strong>Their page looked wrong</strong></header><p>{h.held}</p>{owner ? <div className="pr-cardbtns"><Btn busy={busy === "yes"} disabled={Boolean(busy || checking)} onClick={() => void held(true)}>Use it anyway</Btn><Btn busy={busy === "no"} disabled={Boolean(busy || checking)} onClick={() => void held(false)}>Throw away</Btn></div> : null}</section> : null}
        {!h.buses ? <Empty title="No buses yet" icon={BUS.icon} text={checking || (h.error && !wrong ? h.error : undefined)}>{canEdit ? again(`Load ${h.name}'s buses`, true) : null}</Empty> : <>
          <div className="pr-numbers" data-three role="group" aria-label="Totals">{([[BUS.icon, BUS.colour, h.buses, "All buses", { view: "buslist" }], ["vertical-traffic-light", "#dcf5e7", h.live, "Live", { view: "buslist", state: "live" }], ["round-pushpin", "#ffe4e6", h.left, "Stops to check", { view: "busstops" }]] as const).map(([icon, colour, n, label, to]) => <button key={label} type="button" className="pm-panel pr-number" disabled={label === "Stops to check" && (!n || !canEdit)} onClick={() => open(to)}><PlaceIcon name={icon} colour={colour} /><strong>{n.toLocaleString("en-US")}</strong><span>{label}</span></button>)}</div>
          {needs.length ? <section className="pm-panel pm-block" aria-label="Needs you"><h2>Needs you</h2><ul className="pm-needs pr-needs">{needs.map(([label, n, icon, colour, to]) => <li key={label}><button type="button" className="pm-need" onClick={() => open(to)}><PlaceIcon name={icon} colour={colour} /><span className="pm-needtext"><strong>{label}</strong></span><b>{n.toLocaleString("en-US")}</b><ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul></section> : null}
          {h.first_all && h.first_left ? <section className="pm-panel pr-firstbar" aria-label="First"><span>First: the {h.first_name} buses</span><b>{h.first_all - h.first_left} of {h.first_all} stops</b><span className="pm-bar"><span style={{ width: `${((h.first_all - h.first_left) / h.first_all) * 100}%` }} /></span></section> : null}
          <div className="pr-tabar">
            <div className="pm-tabs" role="tablist" aria-label="Stops">{([["", "To check"], ["done", "Checked"]] as const).map(([key, label]) => <button key={label} type="button" role="tab" className="pm-tab" aria-selected={done === (key === "done")} onClick={() => change({ state: key })}>{label}</button>)}</div>
            <button type="button" className="pm-iconbtn pm-round" aria-label="Search" aria-expanded={searching} onClick={() => { if (searching) setTyped(""); setSearching(!searching); }}>{searching ? <X size={20} /> : <Search size={20} />}</button>
          </div>
          {searching ? <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a stop" placeholder="Search a stop" value={typed} onChange={(e) => setTyped(e.target.value)} /></div> : null}
          <Shown query={list} rows={5}>
            {rows.length ? <ul className="pm-panel pr-stops" aria-label={done ? "Checked stops" : "Stops to check"}>{rows.map((s) => <li key={s.id}><button type="button" onClick={() => open({ view: "busstops", id: s.id })}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{s.name}</strong><small>{[s.town || s.area, busesWord(s.buses)].filter(Boolean).join(" · ")}</small></span>{s.alone || s.doubt.length ? <span className="pm-chip pm-chip-wait">Look closely</span> : null}<ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul>
              : f.q ? <Empty title="No stop by that name" icon={WORK_ICON.noMatch}><Btn onClick={() => { setTyped(""); change({ q: "" }); }}>Clear</Btn></Empty> : <Empty title={done ? "None checked yet" : "Every stop is checked"} />}
            {list.isFetchNextPageError ? <Btn onClick={() => void next()}>Show more</Btn> : list.hasNextPage ? <div ref={end}><Loading rows={2} /></div> : null}
          </Shown>
        </>}
      </> : null}</Shown>
      {start ? <Foot>{start}</Foot> : null}
      {about && h ? <About on={h.daily} name={h.name} canEdit={canEdit} fresh={fresh} onClose={() => setAbout(false)} /> : null}
    </>
  );
}

function About({ on, name, canEdit, fresh, onClose }: { on: boolean; name: string; canEdit: boolean; fresh: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const flip = async () => { setBusy(true); setError(""); try { await road("/buses/setting", "POST", { on: !on }); await fresh(); } catch (err) { setError(words(err)); } setBusy(false); };
  return (
    <Popup title="About checks" onClose={onClose}>
      <div className="pr-backrow"><span id="bus-daily">Check every day, 5:40 am</span>{canEdit ? <button type="button" role="switch" aria-checked={on} aria-labelledby="bus-daily" className="pr-switch" disabled={busy} onClick={() => void flip()}><i /></button> : <b>{on ? "On" : "Off"}</b>}</div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <p className="pm-quiet">It reads {name}'s page once a day. What people see changes only when you say yes.</p>
    </Popup>
  );
}
