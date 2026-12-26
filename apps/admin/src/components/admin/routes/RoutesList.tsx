import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { AddRoute } from "./AddRoute";
import { useRoadQuery, type Home, type ListRow } from "./roadApi";
import { Btn, Empty, Foot, Head, kindLook, Line, Shown, StateChip, TownPicker } from "./roadParts";
import { isBus, kindName, money } from "./roadFormat";
import type { Page } from "./RoutesSection";

const STATES = [["", "Any state"], ["published", "Published"], ["ready", "Ready"], ["to_check", "To check"], ["unknown", "Not known"], ["taken_down", "Taken down"], ["no_stand", "Missing a stand"], ["no_fare", "Missing a fare"]];
const PAGE = 50;

export function RoutesList({ country, f, open, change, back, canEdit, say, fresh }: Page) {
  const [typed, setTyped] = useState(f.q), [sheet, setSheet] = useState(false), [adding, setAdding] = useState(false), [towns, setTowns] = useState(false), [townName, setTownName] = useState("");
  useEffect(() => { if (typed.trim() === f.q) return; const wait = window.setTimeout(() => change({ q: typed.trim() }), 300); return () => window.clearTimeout(wait); }, [typed, f.q, change]);
  const p = Math.max(1, Number(f.p) || 1), params = new URLSearchParams({ country: country.code, q: f.q, town: f.town, type: f.type, state: f.state, p: String(p) });
  const list = useRoadQuery<{ total: number; rows: ListRow[] }>(`/routes?${params}`), home = useRoadQuery<Home>(`/routes/home?country=${country.code}`);
  const d = list.data, on = [f.town, f.type, f.state].filter(Boolean).length, last = d ? Math.max(1, Math.ceil(d.total / PAGE)) : 1;
  const options = home.data?.towns || [], known = options.find((t) => t.id === f.town)?.name || townName || "Chosen town";
  const filters = <>
    <select className="pr-select" aria-label="Town" value={f.town} onChange={(e) => { if (e.target.value === "+") setTowns(true); else change({ town: e.target.value }); }}><option value="">Any town</option>{f.town && !options.some((t) => t.id === f.town) ? <option value={f.town}>{known}</option> : null}{options.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="+">Another town…</option></select>
    <select className="pr-select" aria-label="Type" value={f.type} onChange={(e) => change({ type: e.target.value })}><option value="">Any type</option>{country.transport.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}</select>
    <select className="pr-select" aria-label="State" value={f.state} onChange={(e) => change({ state: e.target.value })}>{STATES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
  </>;
  return (
    <>
      <Head title="All routes" back={back} side={<><button type="button" className="pm-iconbtn pm-round pr-onlyphone" aria-label={on ? `Filters, ${on} on` : "Filters"} onClick={() => setSheet(true)}><SlidersHorizontal size={20} />{on ? <span className="pm-dot" /> : null}</button>{canEdit ? <Btn kind="main" className="pm-notphone" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>Add a route</Btn> : null}</>} />
      <div className="pm-panel pr-tools">
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search a town" placeholder="Search a town" value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
        <div className="pr-filters pm-notphone">{filters}</div>
      </div>
      <Shown query={list} rows={6}>{d ? d.rows.length ? <>
        <ul className="pm-panel pr-list" aria-label="Routes" aria-busy={list.isFetching}>{d.rows.map((r) => { const look = kindLook(r.type, country.transport), bus = isBus(r.type, country.transport); return (
          <li key={r.route + r.way}><button type="button" onClick={() => open({ view: "route", id: r.route })}>
            <span className="pm-notphone"><PlaceIcon name={look.icon} colour={look.colour} /></span><span className="sr-only">{kindName(r.type, country.transport)}</span><span className="pm-notphone"><Line bus={bus} /></span><span className="pr-onlyphone"><Line bus={bus} tall /></span>
            <span className="pr-names"><strong><span>{r.from}</span><i aria-label="to"> → </i><span>{r.to}</span></strong>{r.via ? <small>via {r.via}</small> : null}</span>
            <span className="pr-side"><b data-none={(r.fare === null && r.state !== "unknown") || undefined}>{r.fare !== null ? money(r.fare, country) : r.state === "unknown" ? "" : "No fare"}</b><span className="pr-chips"><StateChip state={r.state} waiting={r.waiting} /></span></span>
            <ChevronRight className="pm-notphone" size={20} aria-hidden="true" /></button></li>); })}</ul>
        <div className="pm-pagerwide pm-pager"><span className="pm-quiet">{((p - 1) * PAGE + 1).toLocaleString("en-US")}–{((p - 1) * PAGE + d.rows.length).toLocaleString("en-US")} of {d.total.toLocaleString("en-US")}</span><span className="pm-pagebtns"><button type="button" className="pm-iconbtn pm-round" aria-label="Previous page" disabled={p <= 1} onClick={() => change({ p: String(p - 1) })}><ChevronLeft size={20} /></button><button type="button" className="pm-iconbtn pm-round" aria-label="Next page" disabled={p >= last} onClick={() => change({ p: String(p + 1) })}><ChevronRight size={20} /></button></span></div>
      </> : <Empty title={f.q || on ? "No routes match" : "No routes yet"} icon={f.q || on ? WORK_ICON.noMatch : "taxi"}>{f.q || on ? <Btn onClick={() => { setTyped(""); change({ q: "", town: "", type: "", state: "" }); }}>Clear</Btn> : null}</Empty> : null}</Shown>
      {canEdit ? <Foot><Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>Add a route</Btn></Foot> : null}
      {sheet ? <Popup title="Filters" onClose={() => setSheet(false)} footer={<><Btn onClick={() => change({ town: "", type: "", state: "" })}>Clear</Btn><Btn kind="main" onClick={() => setSheet(false)}>Show {d ? d.total.toLocaleString("en-US") : ""}</Btn></>}><div className="pr-sheetfilters">{filters}</div></Popup> : null}
      {towns ? <TownPicker country={country.code} title="Choose a town" onClose={() => setTowns(false)} onPick={(t) => { setTownName(t.name); setTowns(false); change({ town: t.id }); }} /> : null}
      {adding ? <AddRoute country={country} onClose={() => setAdding(false)} onAdded={(id, already) => { setAdding(false); void fresh(); say(already ? "That route was already here" : "Added"); window.setTimeout(() => open({ view: "route", id })); }} /> : null}
    </>
  );
}
