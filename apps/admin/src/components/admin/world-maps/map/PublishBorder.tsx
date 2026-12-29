import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, LoaderCircle, Ruler, ShoppingBag, TriangleAlert } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { fetchImpact, publishVersion } from "../levels/levelsApi";
import { SMALL, canConfirmPublish, sampleNames, type VersionRow } from "../levels/levelsFormat";
import { box, percent, plural, publishWarnings, versionName, type Part } from "./mapFormat";

/** Two outlines in the same frame, so the change is easy to see. */
function Sketch({ parts, under, frame, label, main }: { parts: Part[]; under?: Part[]; frame: Part[]; label: string; main?: boolean }) {
  const edge = box(frame);
  if (!edge) return <figure className="pm-sketch"><div className="pm-sea" /><figcaption>{label}</figcaption></figure>;
  const squeeze = Math.cos((edge.south + edge.north) * Math.PI / 360);
  const wide = (edge.east - edge.west) * squeeze, high = edge.north - edge.south, size = Math.max(wide, high * 1.5) || 1, pad = 8;
  const scale = 184 / size, left = pad + (184 - wide * scale) / 2, top = pad + (184 / 1.5 - high * scale) / 2;
  const line = (list: Part[]) => list.flatMap((part) => [part.outer, ...part.holes]).map((ring) => `M${ring.map((p) => `${(left + (p.lng - edge.west) * squeeze * scale).toFixed(1)},${(top + (edge.north - p.lat) * scale).toFixed(1)}`).join("L")}Z`).join("");
  return (
    <figure className="pm-sketch" data-main={main || undefined}>
      <svg viewBox="0 0 200 139" role="img" aria-label={label}>{under ? <path className="pm-sketch-under" d={line(under)} /> : null}<path d={line(parts)} fillRule="evenodd" /></svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export function PublishBorder({ token, pcode, name, level, row, liveId, liveRow, live, parts, phone, onDone, onClose }: {
  token: string; pcode: string; name: string; level: number; row: VersionRow; liveId: string | null; liveRow?: VersionRow; live: Part[]; parts: Part[]; phone: boolean; onDone: () => void; onClose: () => void;
}) {
  // A small community's border is only a picture in Roam Plug: nothing moves, so there is nothing to check or type.
  const small = level === SMALL;
  const impact = useQuery({ enabled: !small, queryKey: ["map-impact", pcode, row.id], queryFn: () => fetchImpact(token, pcode, row.id), gcTime: 0, staleTime: 0, retry: 0 });
  const warnings = publishWarnings(row.checks);
  const [ticked, setTicked] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = canConfirmPublish({ impactLoaded: small || impact.isSuccess, warnings, ticked: ticked.length, needsName: !small, typed, expectedName: name });
  const change = impact.data;
  const places = change?.places_moving ?? 0;
  const shops = `${change?.merchants_moving ?? 0} of ${change?.merchants_checked ?? 0}`;
  async function publish() {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try { await publishVersion(token, pcode, row.id, typed.trim(), small && warnings.length > 0); onDone(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Couldn't publish. Nothing changed."); setBusy(false); }
  }
  return (
    <Popup title={`Publish ${name}?`} icon={AREA_ICON[level]} full width={600} busy={busy} onClose={onClose} footer={<>
      {phone ? null : <button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button>}
      <button type="button" className="pm-btn pm-btn-main" disabled={!ready || busy} onClick={() => void publish()}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Publishing</> : "Publish"}</button>
    </>}>
      <p className="pm-quiet">{!small ? "Every app starts using this border" : live.length ? "Roam Plug shows this border instead of the live one" : "Roam Plug shows this border instead of the circle"}</p>
      <div className="pm-sketches">
        {live.length ? <><Sketch parts={live} frame={[...live, ...parts]} label={liveRow ? versionName(liveRow, liveId) : "Live"} /><span className="pm-arrow"><ArrowRight size={20} aria-hidden="true" /></span></> : null}
        <Sketch parts={parts} under={live} frame={[...live, ...parts]} label={versionName(row, liveId)} main />
      </div>
      {small ? null : <section aria-label="What changes">
        <h3>What changes</h3>
        {impact.isError ? <div className="pm-warn" role="alert"><span>Couldn't check what changes</span><button type="button" className="pm-btn" onClick={() => void impact.refetch()}>Try again</button></div>
          : impact.isFetching || !change ? <div className="pm-rowskels" role="status" aria-label="Checking what changes"><div className="pm-skel" /><div className="pm-skel" /></div>
            : <ul className="pm-whatchanges">
              <li><span className="pm-tile"><Ruler size={22} /></span><span className="pm-grow">Border change</span><b>{percent(Math.abs(row.checks?.area_change_pct ?? change.area_change_pct ?? 0))}</b></li>
              <li><PlaceIcon name={WORK_ICON.places} colour="#f8cecc" /><span className="pm-itemtext pm-grow"><span>Places that move</span>{places ? <small>{sampleNames(change.places_sample)}</small> : null}</span><b>{places}</b></li>
              <li><PlaceIcon name={WORK_ICON.rushArea} colour="#ffe6cc" /><span className="pm-grow">Live Rush areas here</span><b>{change.live_markets ?? 0}</b></li>
              <li><span className="pm-tile"><ShoppingBag size={22} /></span><span className="pm-grow">Rush shops that move</span><b>{shops}</b></li>
            </ul>}
      </section>}
      {warnings.length ? (
        <div className="pm-confirmbox" role="group" aria-label={plural(warnings.length, "warning", "warnings")}>
          <TriangleAlert size={22} aria-hidden="true" />
          <div>{warnings.map((line) => <label key={line} className="pm-check"><input type="checkbox" checked={ticked.includes(line)} onChange={() => setTicked((now) => (now.includes(line) ? now.filter((x) => x !== line) : [...now, line]))} />{line}</label>)}</div>
        </div>
      ) : null}
      {small ? null : <label className="pm-field"><span>Type {name} to publish</span><input value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void publish(); }} /></label>}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
