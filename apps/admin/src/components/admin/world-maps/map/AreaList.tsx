import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import { dayMonth } from "../../places-home/placesHomeFormat";
import type { MapSummary } from "../jamaica-map/jamaicaMapApi";
import { formatKm, formatPoints } from "../jamaica-map/jamaicaMapFormat";
import { fetchBoundaries } from "../levels/levelsApi";
import { SMALL, childWord, levelPlural, levelWord, sortRows, type BoundaryRow, type SortKey } from "../levels/levelsFormat";
import { plural, whereLine } from "./mapFormat";

const PAGE = 25;
type Set = (partial: Record<string, string>, push?: boolean) => void;

export function AreaList({ token, summary, filters, go, onOpen }: { token: string; summary: MapSummary | undefined; filters: Record<string, string>; go: Set; onOpen: (pcode: string) => void }) {
  const phone = usePhone();
  const level = Number(filters.level) || 2;
  const [more, setMore] = useState({ key: "", count: PAGE });
  const [filtering, setFiltering] = useState(false);
  const rows = useQuery({ queryKey: ["map-areas", level], queryFn: () => fetchBoundaries(token, level), staleTime: 60_000, retry: 1, placeholderData: keepPreviousData });
  const drafts = useMemo(() => new Map((summary?.draft_list || []).map((row) => [row.pcode, row.version])), [summary]);
  const { q, parish, town, draft, same, none, sort, dir } = filters;
  const all = useMemo(() => (rows.data || []).filter((row) => row.admin_level === level), [rows.data, level]);
  const towns = useMemo(() => {
    if (level !== 3) return [];
    const seen = new Map<string, string>();
    for (const row of all) if (row.town_pcode && (!parish || row.parish_pcode === parish)) seen.set(row.town_pcode, (row.parent_name || "").split(" › ")[0]);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all, level, parish]);
  const found = useMemo(() => {
    const text = q.trim().toLowerCase();
    return sortRows(all.filter((row) => (!text || row.name.toLowerCase().includes(text) || row.pcode.toLowerCase().includes(text))
      && (!parish || row.parish_pcode === parish) && (!town || row.town_pcode === town) && (!draft || row.has_draft) && (!same || row.same_name_count > 1) && (!none || row.version == null)), sort as SortKey, dir === "desc" ? -1 : 1);
  }, [all, q, parish, town, draft, same, none, sort, dir]);
  const key = JSON.stringify([level, q, parish, town, draft, same, none, sort, dir]);
  const count = more.key === key ? more.count : PAGE;
  const shown = found.slice(0, count);
  const parishName = summary?.parishes_list.find((row) => row.pcode === parish)?.name;
  const townName = towns.find(([code]) => code === town)?.[1];
  const words = (n: number) => plural(n, levelWord(level).toLowerCase(), levelPlural(level));
  const clear = { q: "", parish: "", town: "", draft: "", same: "", none: "" };
  const filtered = Boolean(q || parish || town || draft || same || none);
  const chip = (row: BoundaryRow) => (row.has_draft ? <span className="pm-chip pm-chip-wait">Draft {drafts.get(row.pcode) ?? ""}</span> : row.version != null ? <span className="pm-chip pm-chip-used">Live {row.version}</span> : <span className="pm-chip">None yet</span>);

  const picks = (
    <>
      <label className="pm-typebox"><span className="sr-only">Parish</span><PlaceIcon name={AREA_ICON[1]} size="peek" />
        <select value={parish} onChange={(event) => go({ parish: event.target.value, town: "" })}><option value="">All parishes</option>{summary?.parishes_list.map((row) => <option key={row.pcode} value={row.pcode}>{row.name}</option>)}</select>
      </label>
      {level === 3 ? <label className="pm-typebox"><span className="sr-only">Town</span><PlaceIcon name={AREA_ICON[2]} size="peek" />
        <select value={town} onChange={(event) => go({ town: event.target.value })}><option value="">All towns</option>{towns.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
      </label> : null}
      {level === SMALL ? <button type="button" className="pm-pickchip" aria-pressed={Boolean(none)} onClick={() => go({ none: none ? "" : "1" })}>No border yet</button> : null}
      <button type="button" className="pm-pickchip" aria-pressed={Boolean(draft)} onClick={() => go({ draft: draft ? "" : "1" })}>Has a draft</button>
      <button type="button" className="pm-pickchip" aria-pressed={Boolean(same)} onClick={() => go({ same: same ? "" : "1" })}>Shared name</button>
    </>
  );
  const chips = [parish && [parishName || "Parish", { parish: "", town: "" }], town && [townName || "Town", { town: "" }], none && ["No border yet", { none: "" }], draft && ["Has a draft", { draft: "" }], same && ["Shared name", { same: "" }]].filter(Boolean) as [string, Record<string, string>][];
  const columns: [string, SortKey][] = [
    [levelWord(level), "name"], ...(level > 1 ? [[level === 2 ? "Parish" : level === SMALL ? "Community, parish" : "Town, parish", "parent_name"] as [string, SortKey]] : []), ["Size", "area_sqkm"], ["Border points", "vertex_count"],
    ...(level < 3 ? [[level === 1 ? "Towns" : "Communities", "children"] as [string, SortKey]] : []), ["Border", "version"], ["Updated", "published_at"],
  ];
  return (
    <div className="pm-maplist">
      <div className="pm-counts pm-counts3 pm-counts4" role="group" aria-label="Kind of area">
        {[1, 2, 3, SMALL].map((n) => (
          <button key={n} type="button" className="pm-panel pm-countcard" aria-pressed={level === n} onClick={() => go({ level: String(n), town: "", none: "", ...(n === 1 ? { parish: "" } : {}) })}>
            <PlaceIcon name={AREA_ICON[n]} /><span><strong>{summary ? [0, summary.parishes, summary.towns, summary.communities, summary.small?.total ?? "–"][n] : "–"}</strong>{["", "Parishes", "Towns", "Communities", "Small communities"][n]}</span>
          </button>
        ))}
      </div>
      <div className="pm-findrow pm-listtools">
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search the list" placeholder="Search name or code" value={q} onChange={(event) => go({ q: event.target.value })} />{q ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => go({ q: "" })}><X size={18} /></button> : null}</div>
        {phone ? <button type="button" className="pm-iconbtn pm-round" aria-label="Filters" onClick={() => setFiltering(true)}><SlidersHorizontal size={20} />{chips.length ? <span className="pm-dot" /> : null}</button> : picks}
      </div>
      {phone && chips.length ? <div className="pm-chipset">{chips.map(([label, off]) => <button key={label} type="button" className="pm-pickchip" aria-label={`Remove ${label}`} onClick={() => go(off)}>{label}<X size={16} /></button>)}</div> : null}
      {rows.isError ? (
        <div className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h3>Couldn't load the list</h3><button type="button" className="pm-btn" onClick={() => void rows.refetch()}>Try again</button></div>
      ) : !rows.data || (rows.isPlaceholderData && !all.length) ? (
        <div className="pm-rowskels" role="status" aria-label="Loading">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="pm-skel" />)}</div>
      ) : !found.length ? (
        <div className="pm-panel pm-empty" role="status"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No {levelPlural(level)} match</h3>{filtered ? <button type="button" className="pm-btn" onClick={() => go(clear)}>Clear filters</button> : null}</div>
      ) : (
        <section className={phone ? undefined : "pm-panel pm-tablecard"} aria-label={levelPlural(level)}>
          {phone ? (
            <ul className="pm-placecards">{shown.map((row) => (
              <li key={row.pcode}><button type="button" className="pm-panel pm-placecard" onClick={() => onOpen(row.pcode)}>
                <PlaceIcon name={AREA_ICON[level]} /><span className="pm-itemtext pm-grow"><strong>{row.name}</strong><small>{[row.area_sqkm == null && level === SMALL ? "" : formatKm(row.area_sqkm), level < 3 ? `${row.children ?? 0} ${childWord(level)}` : whereLine(row)].filter(Boolean).join(" · ")}</small></span>{chip(row)}
              </button></li>
            ))}</ul>
          ) : (
            <table className="pm-table">
              <thead><tr>{columns.map(([label, by]) => {
                const here = sort === by;
                const Icon = !here ? ArrowUpDown : dir === "desc" ? ArrowDown : ArrowUp;
                return <th key={by} data-col={label} aria-sort={here ? (dir === "desc" ? "descending" : "ascending") : undefined}><button type="button" onClick={() => go({ sort: by, dir: here && dir === "asc" ? "desc" : "asc" })}>{label}<Icon size={14} aria-hidden="true" /></button></th>;
              })}<th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{shown.map((row) => (
                <tr key={row.pcode} onClick={() => onOpen(row.pcode)}>
                  <td><button type="button" className="pm-namecell"><PlaceIcon name={AREA_ICON[level]} /><strong>{row.name}</strong></button></td>
                  {level > 1 ? <td>{whereLine(row)}</td> : null}
                  <td className="pm-nowrap">{formatKm(row.area_sqkm)}</td><td data-col="Border points">{formatPoints(row.vertex_count)}</td>
                  {level < 3 ? <td>{row.children ?? 0}</td> : null}
                  <td>{chip(row)}</td><td className="pm-nowrap">{row.published_at ? dayMonth(row.published_at) : "–"}</td><td><ChevronRight size={18} className="pm-chev" /></td>
                </tr>
              ))}</tbody>
            </table>
          )}
          <footer className="pm-pager pm-pagerwide">
            <span className="pm-quiet">{shown.length < found.length ? `${shown.length} of ${words(found.length)}` : words(found.length)}{parishName && !phone ? ` in ${parishName}` : ""}</span>
            {shown.length < found.length ? <button type="button" className="pm-btn" onClick={() => setMore({ key, count: count + PAGE })}>Show more</button> : null}
          </footer>
        </section>
      )}
      {filtering ? (
        <Popup title="Filters" onClose={() => setFiltering(false)} footer={<><button type="button" className="pm-btn" onClick={() => go(clear)}>Clear</button><button type="button" className="pm-btn pm-btn-main" onClick={() => setFiltering(false)}>Show {words(found.length)}</button></>}>
          <div className="pm-filterstack">{picks}</div>
        </Popup>
      ) : null}
    </div>
  );
}
