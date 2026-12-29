// Stitch: places_and_maps_coverage (web), coverage (phone)
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, RefreshCw } from "lucide-react";
import { placesSend } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { AREA_ICON, WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import type { Desk } from "../register/PinPicker";
import { areaNames, areaWords } from "../register/registerFormat";
import type { Go } from "../register/PlaceSheet";

type Parish = { parish: string; verified: number; waiting: number; types: { type: string; label: string; verified: number; waiting: number }[] };
/** Draws the country. `shade` is 0 to 1 for each parish name. */
export type ParishMapSlot = (props: { shade: Record<string, number>; picked: string; onPick: (parish: string) => void }) => ReactNode;

export function CoverageView({ desk, parish, onPick, onBack, onNavigate, renderMap }: { desk: Desk; parish: string; onPick: (parish: string) => void; onBack: () => void; onNavigate?: Go; renderMap?: ParishMapSlot }) {
  const query = useQuery({ queryKey: ["places-coverage"], networkMode: "always", queryFn: () => placesSend<{ parishes: Parish[] }>(desk.apiBase, desk.getToken, "/admin/register/coverage", { cache: "no-store" }) });
  const [spun, setSpun] = useState(false);
  const rows = query.data ? [...query.data.parishes, ...areaNames().filter((name) => !query.data.parishes.some((row) => row.parish === name)).map((name) => ({ parish: name, verified: 0, waiting: 0, types: [] }))] : [];
  const sum = (key: "verified" | "waiting") => rows.reduce((total, row) => total + row[key], 0);
  const most = Math.max(1, ...rows.map((row) => row.verified));
  const longest = Math.max(1, ...rows.map((row) => row.verified + row.waiting));
  const pick = (name: string) => onPick(parish === name ? "" : name);
  const cards: [string, string, string | undefined, string][] = [
    [sum("verified").toLocaleString("en-US"), "Verified", "#d5e8d4", WORK_ICON.verified], [sum("waiting").toLocaleString("en-US"), "Waiting", "#fff2cc", WORK_ICON.waiting],
    [`${rows.filter((row) => row.verified > 0).length} of ${rows.length}`, `${areaWords()} covered`, undefined, AREA_ICON[1]],
  ];
  return (
    <div className="pm pm-coverage">
      <button type="button" className="pm-btn pm-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />Review</button>
      <header className="pm-head"><h1>Coverage</h1><div className="pm-headside"><button type="button" className="pm-iconbtn pm-round" aria-label="Refresh" disabled={query.isFetching} onClick={() => { setSpun(true); void query.refetch(); }}><RefreshCw size={20} className={query.isFetching && spun ? "pm-turn" : undefined} /></button></div></header>
      {query.isLoading ? <div role="status" aria-label="Loading" className="pm-rowskels">{[1, 2, 3, 4].map((n) => <div key={n} className="pm-skel" />)}</div> : !query.data ? (
        <section className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h2>Couldn't load coverage</h2><p>Nothing was changed</p><button type="button" className="pm-btn pm-btn-main" disabled={query.isFetching} onClick={() => void query.refetch()}>Try again</button></section>
      ) : <>
        <div className="pm-counts pm-counts3" role="group" aria-label="Totals">{cards.map(([n, label, colour, icon]) => <div key={label} className="pm-panel pm-countcard"><PlaceIcon name={icon} colour={colour} /><span><strong>{n}</strong>{label}</span></div>)}</div>
        {query.isError ? <p className="pm-error" role="alert">Couldn't refresh. These are the last numbers.</p> : null}
        <div className="pm-covercols">
          <section className="pm-panel pm-covermap" aria-label="Verified places on the map">
            {renderMap?.({ shade: Object.fromEntries(rows.map((row) => [row.parish, row.verified / most])), picked: parish, onPick: pick })}
            <p className="pm-scale"><span>Verified places</span><b>0</b><i aria-hidden="true" /><b>{Math.max(0, ...rows.map((row) => row.verified))}</b></p>
          </section>
          <section className="pm-panel pm-coverlist" aria-label={areaWords()}>
            <p className="pm-key"><span data-key="verified">Verified</span><span data-key="waiting">Waiting</span></p>
            <ul>{rows.map((row) => { const on = parish === row.parish; return (
              <li key={row.parish}>
                <button type="button" className="pm-coverrow" aria-expanded={on} aria-label={`${row.parish}: ${row.verified} verified, ${row.waiting} waiting`} onClick={() => pick(row.parish)}>
                  <span className="pm-name">{row.parish}</span>
                  <span className="pm-coverbar" aria-hidden="true"><i style={{ width: `${(row.verified / longest) * 100}%` }} /><i style={{ width: `${(row.waiting / longest) * 100}%` }} /></span>
                  <b>{row.verified}</b><span className="pm-coverwait">{row.waiting}</span><ChevronDown size={18} aria-hidden="true" />
                </button>
                {on ? <div className="pm-inset pm-coveropen">
                  {row.types.length ? <div className="pm-chipset">{row.types.map((type) => <button key={type.type} type="button" className="pm-pickchip" onClick={() => onNavigate?.("places-register", { parish: row.parish, type: type.type })}><PlaceIcon name={iconFor("place_type", type.type)} colour={typeTint(type.type)} size="peek" />{type.label}<small>{type.verified + type.waiting}</small></button>)}</div> : <p className="pm-quiet">No places here yet</p>}
                  {row.types.length ? <button type="button" className="pm-btn" onClick={() => onNavigate?.("places-register", { parish: row.parish })}>Open places</button> : null}
                </div> : null}
              </li>); })}</ul>
          </section>
        </div>
      </>}
    </div>
  );
}
