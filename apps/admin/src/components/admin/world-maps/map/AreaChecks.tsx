import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { CircleCheck, Grip, Layers2, Search, Spline, SquareArrowOutUpRight, Tags, TriangleAlert, Unlink, type LucideIcon } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { fetchQuality } from "../files/importsApi";
import type { MapSummary } from "../jamaica-map/jamaicaMapApi";
import { fetchBoundaries } from "../levels/levelsApi";
import { kindName, plural, sharedNames, whereLine } from "./mapFormat";

const CHECKS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "invalid_shape", label: "Broken shape", icon: Spline },
  { key: "missing_parent", label: "No parent area", icon: Unlink },
  { key: "too_many_vertices", label: "Too many points", icon: Grip },
  { key: "outside_parent", label: "Outside its parent", icon: SquareArrowOutUpRight },
  { key: "sibling_overlap", label: "Overlaps a neighbour", icon: Layers2 },
  { key: "same_name", label: "Shared name", icon: Tags },
];
const PAGE = 10;

export function AreaChecks({ token, summary, picked, onPick, onOpen, onList }: {
  token: string; summary: MapSummary | undefined; picked: string; onPick: (key: string) => void; onOpen: (pcode: string) => void; onList: (name: string, level: number) => void;
}) {
  const quality = useQuery({ queryKey: ["map-quality"], queryFn: () => fetchQuality(token), staleTime: 60_000, retry: 1 });
  const areas = useQueries({ queries: [1, 2, 3].map((level) => ({ queryKey: ["map-areas", level], queryFn: () => fetchBoundaries(token, level), staleTime: 60_000, retry: 1 })) });
  const rows = areas.flatMap((load) => load.data || []);
  const stamp = areas.map((load) => load.dataUpdatedAt).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const names = useMemo(() => sharedNames(rows), [stamp]);
  const [q, setQ] = useState("");
  const [count, setCount] = useState(PAGE);
  if (quality.isError || areas.some((load) => load.isError)) return <div className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h3>Couldn't load the checks</h3><button type="button" className="pm-btn" onClick={() => { void quality.refetch(); areas.forEach((load) => { if (load.isError) void load.refetch(); }); }}>Try again</button></div>;
  if (!quality.data || !summary || areas.some((load) => !load.data)) return <div className="pm-rowskels" role="status" aria-label="Loading"><div className="pm-skel" /><div className="pm-skel" /><div className="pm-skel" /></div>;
  const issues = quality.data;
  const number = (key: string) => (key === "same_name" ? names.length : issues.filter((row) => row.issue === key).length);
  const wrong = new Set(issues.filter((row) => row.issue !== "same_name").map((row) => row.pcode)).size;
  const total = summary.parishes + summary.towns + summary.communities;
  const clean = total ? (wrong ? Math.min(99, Math.floor(((total - wrong) * 100) / total)) : 100) : 0;
  const now = CHECKS.find((check) => check.key === picked) || CHECKS.find((check) => check.key !== "same_name" && number(check.key)) || CHECKS[5];
  const byCode = new Map(rows.map((row) => [row.pcode, row]));
  const text = q.trim().toLowerCase();
  const list = (now.key === "same_name"
    ? names.map((row) => ({ key: row.key, name: row.name, level: row.level, where: row.where, open: () => onList(row.name, row.level) }))
    : issues.filter((row) => row.issue === now.key).map((row) => { const area = byCode.get(row.pcode); return { key: row.pcode, name: row.name, level: row.admin_level, where: `${kindName(row.admin_level)}${area && row.admin_level > 1 ? ` in ${whereLine(area)}` : ""}`, open: () => onOpen(row.pcode) }; })
  ).filter((row) => !text || row.name.toLowerCase().includes(text));
  return (
    <div className="pm-mapchecks">
      <section className="pm-panel pm-cleancard">
        <PlaceIcon name={wrong ? WORK_ICON.attention : WORK_ICON.quality} colour="#fff2cc" size="hero" />
        <div className="pm-grow"><h2>{wrong ? `${plural(wrong, "area", "areas")} to look at` : "Borders are clean"}</h2><p className="pm-quiet">{plural(total, "area", "areas")} checked every night</p></div>
        <div className="pm-ring" style={{ "--pm-part": `${clean}%` } as React.CSSProperties} role="img" aria-label={`${clean}% clean`}><b>{clean}%</b></div>
      </section>
      <div className="pm-checkcards" role="group" aria-label="Checks">
        {CHECKS.map((check) => {
          const n = number(check.key), Icon = check.icon;
          return (
            <button key={check.key} type="button" className="pm-panel pm-checkcard" aria-pressed={now.key === check.key} data-bad={n > 0 || undefined} onClick={() => { onPick(check.key); setCount(PAGE); setQ(""); }}>
              <span className="pm-tile"><Icon size={22} /></span><span className="pm-checkname">{check.label}</span><strong>{n}</strong>{n ? <TriangleAlert size={20} aria-hidden="true" /> : <CircleCheck size={20} className="pm-yes" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <section className="pm-panel pm-checklist" aria-label={now.label}>
        <header><h2>{now.label}</h2>{number(now.key) > PAGE ? <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search this check" placeholder="Search a name" value={q} onChange={(event) => { setQ(event.target.value); setCount(PAGE); }} /></div> : null}</header>
        {list.length ? (
          <ul>{list.slice(0, count).map((row) => <li key={row.key}><PlaceIcon name={AREA_ICON[row.level]} /><span className="pm-itemtext pm-grow"><strong>{row.name}</strong><small>{row.where}</small></span><button type="button" className="pm-btn" aria-label={`Open ${row.name}`} onClick={row.open}>Open</button></li>)}</ul>
        ) : <p className="pm-allgood" role="status">{text ? "No match" : <><CircleCheck size={20} className="pm-yes" />Nothing to fix</>}</p>}
        {list.length > PAGE ? <footer className="pm-pager pm-pagerwide"><span className="pm-quiet">{Math.min(count, list.length)} of {list.length}</span>{count < list.length ? <button type="button" className="pm-btn" onClick={() => setCount(count + PAGE)}>Show more</button> : null}</footer> : null}
      </section>
    </div>
  );
}
