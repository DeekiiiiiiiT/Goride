// Stitch: places_and_maps_map, _map_picked, _map_list, _map_checks, _border_editor, _publish (web and phone)
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { List, ListChecks, Map as MapIcon, Search, X } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { useAddress } from "@roam/platform-ops-ui/places/look/useAddress.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import "@roam/platform-ops-ui/places/register/places.css";
import "@roam/platform-ops-ui/places/categories/categories.css";
import "@roam/platform-ops-ui/places/review/review.css";
import { dayName } from "../../places-home/placesHomeFormat";
import { fetchArea, fetchSummary } from "../jamaica-map/jamaicaMapApi";
import { fetchShape, fetchVersions } from "../levels/levelsApi";
import { SMALL } from "../levels/levelsFormat";
import { AreaChecks } from "./AreaChecks";
import { AreaList } from "./AreaList";
import { AreaMap, Switch, type Picked } from "./AreaMap";
import { AreaPanel, CountryPanel } from "./AreaPanel";
import { AreaSearch } from "./AreaSearch";
import { BorderEditor } from "./BorderEditor";
import { circleRound, latestChanges, partsFromRings, type Ring } from "./mapFormat";
import "./map.css";

const EMPTY: Record<string, string> = { view: "map", area: "", edit: "", level: "2", q: "", parish: "", town: "", draft: "", same: "", none: "", sort: "name", dir: "asc", check: "" };
const LIST = { q: "", parish: "", town: "", draft: "", same: "", none: "" };

/** A short message that goes away by itself. */
export function useNote(): [string, (text: string) => void, () => void] {
  const [note, setNote] = useState("");
  useEffect(() => { if (!note) return; const wait = window.setTimeout(() => setNote(""), 6000); return () => window.clearTimeout(wait); }, [note]);
  return [note, setNote, () => setNote("")];
}

export function Note({ text, onClose }: { text: string; onClose: () => void }) {
  return text ? <div className="pm-float pm-float-ok" role="status"><span>{text}</span><button type="button" className="pm-iconbtn" aria-label="Close message" onClick={onClose}><X size={18} /></button></div> : null;
}

export function MapPage({ token, canWrite }: { token: string; canWrite: boolean }) {
  const phone = usePhone();
  const { filters, go, open, close } = useAddress(EMPTY, "edit");
  const [note, setNote, hideNote] = useNote();
  const [hover, setHover] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  /** "Draw the border" was pressed: the editor opens ready to draw. */
  const [drawing, setDrawing] = useState("");
  // Also after the browser's own Back button.
  const editing = Boolean(filters.edit);
  useEffect(() => { if (!editing) setDrawing(""); }, [editing]);
  const code = filters.area;
  const summary = useQuery({ queryKey: ["map-summary"], queryFn: () => fetchSummary(token), staleTime: 30_000, retry: 1 });
  const area = useQuery({ queryKey: ["map-area", code], queryFn: () => fetchArea(token, code), enabled: Boolean(code), staleTime: 30_000, retry: 1 });
  const versions = useQuery({ queryKey: ["map-versions", code], queryFn: () => fetchVersions(token, code), enabled: Boolean(code), staleTime: 30_000, retry: 1 });
  const liveId = area.data?.place.current_version_id;
  const outline = useQuery({ queryKey: ["map-outline", code, liveId], enabled: Boolean(code && liveId), staleTime: Infinity, retry: 1, queryFn: async () => partsFromRings(((await fetchShape(token, code, liveId!)).shape as { rings?: Ring[] } | undefined)?.rings) });
  const picked = useMemo<Picked | null>(() => {
    const place = area.data?.place;
    if (!code || !place || place.pcode !== code) return null;
    const at = place.center_lat != null && place.center_lng != null ? { lat: place.center_lat, lng: place.center_lng } : null;
    return { pcode: code, name: place.name, level: place.admin_level, parts: (liveId && outline.data) || [], at, circle: place.admin_level === SMALL && !liveId ? circleRound(at) : undefined };
  }, [code, area.data, outline.data, liveId]);
  const pick = (pcode: string | null) => { setFinding(false); setHover(null); go({ view: "map", area: pcode || "" }, true); };
  const back = () => { const parent = area.data?.place.parent_pcode; pick(area.data && area.data.place.admin_level > 1 ? parent ?? null : null); };

  if (filters.edit) return <><BorderEditor key={filters.edit} token={token} pcode={filters.edit} canWrite={canWrite} drawNow={drawing === filters.edit} onBack={() => { setDrawing(""); close(); }} onNote={setNote} /><Note text={note} onClose={hideNote} /></>;
  const failed = summary.isError && !summary.data;
  const changes = summary.data ? latestChanges(summary.data) : [];
  return (
    <>
      <header className="pm-head pm-maphead">
        <div className="pm-titlerow"><h1>Jamaica map</h1>{canWrite ? null : <span className="pm-chip">View only</span>}{phone && filters.view === "map" ? <button type="button" className="pm-iconbtn pm-round pm-findbtn" aria-label="Search the map" onClick={() => setFinding(true)}><Search size={20} /></button> : null}</div>
        <Switch label="Show as" wide={phone} value={filters.view === "list" || filters.view === "checks" ? filters.view : "map"} onChange={(view) => go({ view }, true)}
          options={[["map", "Map", <MapIcon key="m" size={18} />], ["list", "List", <List key="l" size={18} />], ["checks", "Checks", <ListChecks key="c" size={18} />]]} />
      </header>
      {failed ? (
        <div className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h2>Couldn't load the map</h2><p>Check your connection.</p><button type="button" className="pm-btn pm-btn-main" onClick={() => void summary.refetch()}>Try again</button></div>
      ) : filters.view === "list" ? <AreaList token={token} summary={summary.data} filters={filters} go={go} onOpen={pick} />
        : filters.view === "checks" ? <AreaChecks token={token} summary={summary.data} picked={filters.check} onPick={(check) => go({ check })} onOpen={open} onList={(name, level) => go({ ...LIST, view: "list", level: String(level), q: name, same: "1" }, true)} />
          : (
            <>
              <div className="pm-mapcols">
                <AreaMap token={token} picked={picked} hover={hover} onPick={pick} onNote={setNote} />
                {code ? (
                  area.isError ? <div className="pm-panel pm-empty pm-areapanel" role="alert"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>Couldn't open this area</h3><div className="pm-chipset"><button type="button" className="pm-btn" onClick={() => pick(null)}>Show Jamaica</button><button type="button" className="pm-btn" onClick={() => void area.refetch()}>Try again</button></div></div>
                    : area.data ? <AreaPanel key={code} area={area.data} versions={versions.data || []} canWrite={canWrite} onPick={pick} onBack={back} onEdit={(draw) => { open(code); setDrawing(draw ? code : ""); }} onNote={setNote} />
                      : <div className="pm-skel pm-areapanel" role="status" aria-label="Loading" />
                ) : summary.data ? <CountryPanel summary={summary.data} onPick={pick} onHover={setHover} /> : <div className="pm-skel pm-areapanel" role="status" aria-label="Loading" />}
              </div>
              {code || !changes.length ? null : (
                <section className="pm-panel pm-block" aria-label="Latest border changes">
                  <h2>Latest border changes</h2>
                  <ul className="pm-borderchanges">{changes.map((row) => (
                    <li key={`${row.pcode}${row.version}${row.at}`}><button type="button" className="pm-row" onClick={() => (row.state === "Draft" ? open(row.pcode) : pick(row.pcode))}>
                      <PlaceIcon name={AREA_ICON[row.level]} size="small" /><span className="pm-name">{row.name}</span>
                      <span className={`pm-chip ${row.state === "Draft" ? "pm-chip-wait" : row.state === "Live" ? "pm-chip-used" : ""}`}>{row.state} {row.version ?? ""}</span><time className="pm-quiet" dateTime={row.at}>{dayName(row.at)}</time>
                    </button></li>
                  ))}</ul>
                </section>
              )}
            </>
          )}
      {finding ? <Popup title="Search the map" full onClose={() => setFinding(false)}><AreaSearch token={token} focus onPick={pick} /></Popup> : null}
      <Note text={note} onClose={hideNote} />
    </>
  );
}
