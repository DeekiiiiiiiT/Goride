import { useState } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, Pencil } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, PIN_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { dayName } from "../../places-home/placesHomeFormat";
import type { AreaDetail, MapSummary } from "../jamaica-map/jamaicaMapApi";
import { formatCentre, formatKm, formatPoints } from "../jamaica-map/jamaicaMapFormat";
import { SMALL, type VersionRow } from "../levels/levelsFormat";
import { isLive, kindName, plural, sourceName } from "./mapFormat";

const FEW = 8;

export function CountryPanel({ summary, onPick, onHover }: { summary: MapSummary; onPick: (pcode: string) => void; onHover: (pcode: string | null) => void }) {
  return (
    <aside className="pm-panel pm-areapanel" aria-label="Jamaica">
      <header className="pm-hero"><PlaceIcon name={AREA_ICON[0]} size="hero" /><div className="pm-herotext"><h2>Jamaica</h2></div></header>
      <div className="pm-areabody">
        <ul className="pm-minis">
          <li><PlaceIcon name={AREA_ICON[1]} size="small" /><b>{summary.parishes}</b>parishes</li>
          <li><PlaceIcon name={AREA_ICON[2]} size="small" /><b>{summary.towns}</b>towns</li>
          <li><PlaceIcon name={AREA_ICON[3]} size="small" /><b>{summary.communities}</b>communities</li>
        </ul>
        <ul className="pm-arearows">{summary.parishes_list.map((row) => (
          <li key={row.pcode}><button type="button" className="pm-row" onClick={() => onPick(row.pcode)} onMouseEnter={() => onHover(row.pcode)} onMouseLeave={() => onHover(null)}>
            <PlaceIcon name={AREA_ICON[1]} size="small" />
            <span className="pm-itemtext pm-grow"><strong>{row.name}</strong><small>{plural(row.towns, "town", "towns")} · {plural(row.communities, "community", "communities")}</small></span>
            <ChevronRight size={18} className="pm-chev" />
          </button></li>
        ))}</ul>
      </div>
    </aside>
  );
}

export function AreaPanel({ area, versions, canWrite, onPick, onBack, onEdit, onNote }: {
  area: AreaDetail; versions: VersionRow[]; canWrite: boolean; onPick: (pcode: string | null) => void; onBack: () => void; onEdit: (draw: boolean) => void; onNote: (text: string) => void;
}) {
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const { place, metrics, children, used_by: used } = area;
  const live = versions.find((row) => isLive(row, place.current_version_id));
  const draft = versions.find((row) => row.status === "draft");
  const parent = area.path[area.path.length - 2];
  const kids = place.admin_level === 0 ? "Parishes" : place.admin_level === 1 ? "Towns" : place.admin_level === 2 ? "Communities" : "Small communities";
  const small = place.admin_level === SMALL;
  // Nothing drawn yet, so the button starts the drawing.
  const blank = small && !place.current_version_id && !versions.some((row) => row.status !== "discarded");
  async function copy() {
    try {
      await navigator.clipboard.writeText(place.pcode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { onNote("Couldn't copy the code"); }
  }
  return (
    <aside className="pm-panel pm-areapanel" aria-label={place.name}>
      <header className="pm-hero">
        <button type="button" className="pm-iconbtn pm-round" aria-label="Back" onClick={onBack}><ArrowLeft size={20} /></button>
        <PlaceIcon name={AREA_ICON[place.admin_level]} size="type" />
        <div className="pm-herotext"><h2>{place.name}</h2><p className="pm-path">{kindName(place.admin_level)}{parent ? ` in ${parent.name}` : ""}</p></div>
      </header>
      <div className="pm-areabody">
        <nav className="pm-crumbs" aria-label="Where this is">
          {area.path.slice(0, -1).map((node, i) => <span key={node.pcode}><button type="button" className="pm-crumb" onClick={() => onPick(node.admin_level === 0 ? null : node.pcode)}>{node.name}</button>{i < area.path.length - 2 ? <ChevronRight size={14} aria-hidden="true" /> : null}</span>)}
        </nav>
        <div className="pm-chipset">
          {metrics?.version != null ? <span className="pm-chip pm-chip-used">Live {metrics.version}</span> : <span className="pm-chip">No border yet</span>}
          {draft ? <span className="pm-chip pm-chip-wait">Draft {draft.version} waiting</span> : null}
        </div>
        <dl className="pm-areafacts">
          {small && !metrics ? null : <><div><dt>Size</dt><dd>{formatKm(metrics?.area_sqkm)}</dd></div>
          <div><dt>Border points</dt><dd>{formatPoints(metrics?.vertex_count)}</dd></div></>}
          {place.admin_level < 3 || children.length ? <div><dt>{kids}</dt><dd>{children.length}</dd></div> : null}
          <div><dt>Area code</dt><dd className="pm-codefact">{place.pcode}<button type="button" className="pm-iconbtn" aria-label={copied ? "Copied" : "Copy area code"} onClick={() => void copy()}>{copied ? <Check size={18} className="pm-yes" /> : <Copy size={18} />}</button></dd></div>
          <div><dt>Centre</dt><dd>{formatCentre(place.center_lat, place.center_lng)}</dd></div>
          {live ? <div><dt>{sourceName(live)}</dt><dd>{dayName(live.created_at)}</dd></div> : null}
        </dl>
        {small ? null : <section>
          <h3>Used by</h3>
          <ul className="pm-minis">
            <li><PlaceIcon name={WORK_ICON.places} colour="#f8cecc" size="small" /><b>{used.places}</b>{used.places === 1 ? "place" : "places"}</li>
            <li><PlaceIcon name={WORK_ICON.rushArea} colour="#ffe6cc" size="small" /><b>{used.rush_markets}</b>{used.rush_markets === 1 ? "Rush area" : "Rush areas"}</li>
            <li><PlaceIcon name={PIN_ICON.pin} colour="#f8cecc" size="small" /><b>{used.pins}</b>{used.pins === 1 ? "pin" : "pins"}</li>
          </ul>
        </section>}
        {children.length ? (
          <section>
            <h3>{kids}</h3>
            <ul className="pm-arearows">{children.slice(0, all ? undefined : FEW).map((child) => (
              <li key={child.pcode}><button type="button" className="pm-row" onClick={() => onPick(child.pcode)}><PlaceIcon name={AREA_ICON[child.admin_level]} size="small" /><span className="pm-name">{child.name}</span><ChevronRight size={18} className="pm-chev" /></button></li>
            ))}</ul>
            {!all && children.length > FEW ? <button type="button" className="pm-btn pm-wide" onClick={() => setAll(true)}>Show all {children.length}</button> : null}
          </section>
        ) : null}
      </div>
      {place.admin_level > 0 && !(blank && !canWrite) ? <footer className="pm-actions"><button type="button" className={`pm-btn pm-grow${canWrite ? " pm-btn-main" : ""}`} onClick={() => onEdit(canWrite && blank)}>{canWrite ? <><Pencil size={18} />{blank ? "Draw the border" : "Edit border"}</> : "See border"}</button></footer> : null}
    </aside>
  );
}
