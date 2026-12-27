import { useState } from "react";
import { ChevronRight, Lock, MapPin, MoreHorizontal, Plus, Upload } from "lucide-react";
import { PlaceIcon, Popup } from "@roam/platform-ops-ui";
import { AddRoute } from "./AddRoute";
import { RouteTabs } from "./Buses";
import { checkedLine, type TaHome } from "./taWords";
import { useRoadQuery, type Country, type Home } from "./roadApi";
import { Btn, Empty, Foot, Head, Shown } from "./roadParts";
import type { Page } from "./RoutesSection";

export function RoutesHome({ country, countries, onCountry, open, canEdit, owner, say, fresh }: Page & { countries: Country[]; onCountry: (code: string) => void }) {
  const home = useRoadQuery<Home>(`/routes/home?country=${country.code}`), [adding, setAdding] = useState(false), [more, setMore] = useState(false), d = home.data;
  const ta = useRoadQuery<TaHome>(country.code === "JM" ? "/ta" : null).data, found = ta ? ta.prices + ta.routes + ta.look : 0, checked = ta ? checkedLine(ta) : null;
  const cards = d ? [["vertical-traffic-light", "#dcf5e7", d.published, "Published", "published"], ["magnifying-glass-tilted-left", "#fef3c7", d.to_check, "To check", "to_check"], ["round-pushpin", "#ffe4e6", d.no_stand, "Missing a stand", "no_stand"], ["money-bag", "#dcf5e7", d.no_fare, "Missing a fare", "no_fare"]] as const : [];
  const waiting = d ? ([["Transport Authority", found, "classical-building", "#e4edff", { view: "authority" }, true], ["Ready to publish", d.ready, "vertical-traffic-light", "#e4edff", { view: "list", state: "ready" }, owner], ["Fares to check", d.fares, "megaphone", "#ffe4e6", { view: "fares" }, true], ["Suggested routes", d.suggestions, "taxi", "#fef3c7", { view: "ideas" }, true], ["Something's wrong", d.reports, "warning", "#fef3c7", { view: "reports" }, true]] as const).filter((r) => r[5]) : [];
  return (
    <>
      <Head title="Routes and fares" chips={canEdit ? null : <span className="pm-chip"><Lock size={14} aria-hidden="true" />View only</span>} side={<>
        {countries.length > 1 ? <select className="pr-select" aria-label="Country" value={country.code} onChange={(e) => onCountry(e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select> : null}
        {canEdit ? <><Btn className="pm-notphone" icon={<MapPin size={18} aria-hidden="true" />} onClick={() => open({ view: "pin" })}>Pin a stand</Btn><Btn className="pm-notphone" icon={<Upload size={18} aria-hidden="true" />} onClick={() => open({ view: "upload" })}>Upload a file</Btn><Btn kind="main" className="pm-notphone" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>Add a route</Btn>
          <button type="button" className="pm-iconbtn pm-round pr-onlyphone" aria-label="More" onClick={() => setMore(true)}><MoreHorizontal size={20} /></button></> : null}
      </>} />
      <RouteTabs on="taxis" country={country} open={open} />
      <Shown query={home}>{d ? <>
        <div className="pr-numbers" role="group" aria-label="Totals">{cards.map(([icon, colour, n, label, state]) => <button key={state} type="button" className="pm-panel pr-number" onClick={() => open({ view: "list", state })}><PlaceIcon name={icon} colour={colour} /><strong>{n.toLocaleString("en-US")}</strong><span>{label}</span></button>)}</div>
        <div className="pm-homegrid">
          <section className="pm-panel pm-block" aria-label="By town"><h2>By town</h2>
            {d.towns.length ? <ul className="pr-towns">{d.towns.map((t) => <li key={t.id}><button type="button" onClick={() => open({ view: "list", town: t.id })}><strong>{t.name}</strong><span className="pm-bar"><span style={{ width: `${(t.published / t.total) * 100}%` }} /></span><b>{t.published} of {t.total}</b><ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul>
              : <div className="pm-empty"><PlaceIcon name="taxi" colour="#fef3c7" size="hero" /><h3>No routes yet</h3>{canEdit ? <p>Add one, or upload a file</p> : null}</div>}
            {d.total ? <Btn onClick={() => open({ view: "list" })}>All routes</Btn> : null}
          </section>
          <section className="pm-panel pm-block" aria-label="Needs you"><h2>Needs you</h2>
            {waiting.some((r) => r[1]) ? <ul className="pm-needs pr-needs">{waiting.filter((r) => r[1]).map(([label, n, icon, colour, to]) => <li key={label}><button type="button" className="pm-need" onClick={() => open(to)}><PlaceIcon name={icon} colour={colour} /><span className="pm-needtext"><strong>{label}</strong></span><b>{n.toLocaleString("en-US")}</b><ChevronRight size={20} aria-hidden="true" /></button></li>)}</ul> : <Empty title="All caught up" />}
            {ta && checked && !found ? <button type="button" className="pr-open" onClick={() => open({ view: "authority" })}><PlaceIcon name="classical-building" colour="#e4edff" /><span className="pm-itemtext"><strong>Transport Authority</strong><small className="pr-checked" data-bad={checked.bad || undefined}>{checked.text}</small></span><ChevronRight size={20} aria-hidden="true" /></button> : null}
          </section>
        </div>
      </> : null}</Shown>
      {canEdit ? <Foot><Btn kind="main" icon={<MapPin size={18} aria-hidden="true" />} onClick={() => open({ view: "pin" })}>Pin a stand</Btn></Foot> : null}
      {more ? <Popup title="More" onClose={() => setMore(false)}><Btn icon={<Plus size={18} aria-hidden="true" />} onClick={() => { setMore(false); setAdding(true); }}>Add a route</Btn><Btn icon={<Upload size={18} aria-hidden="true" />} onClick={() => { setMore(false); open({ view: "upload" }); }}>Upload a file</Btn></Popup> : null}
      {adding ? <AddRoute country={country} onClose={() => setAdding(false)} onAdded={(id, already) => { setAdding(false); void fresh(); say(already ? "That route was already here" : "Added"); window.setTimeout(() => open({ view: "route", id })); }} /> : null}
    </>
  );
}
