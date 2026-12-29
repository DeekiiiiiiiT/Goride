import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, CircleCheck, Eraser, Info, LoaderCircle, Pencil, RotateCcw, Trash2, TriangleAlert, Undo2, Upload } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import { dayMonth, dayName } from "../../places-home/placesHomeFormat";
import { isOldTemplate, sortBoundaryVersions } from "../boundaryVersions";
import { fetchArea, fetchShapes, type MapShape } from "../jamaica-map/jamaicaMapApi";
import { discardDraft, fetchShape, fetchVersions, removeBorder, saveDraft } from "../levels/levelsApi";
import { SMALL, simplifyRing, uploadRefusal, type VersionRow } from "../levels/levelsFormat";
import { Switch } from "./AreaMap";
import { BorderMap, type Drawing, type Neighbour } from "./BorderMap";
import { box, checkLines, circleRound, isLive, kindName, partsFromRings, partsToGeoJson, sourceName, versionName, wholeParts, type Part, type Ring } from "./mapFormat";
import { PublishBorder } from "./PublishBorder";

type Detail = "full" | "medium" | "light";
const DETAILS = [["full", "Full"], ["medium", "Medium"], ["light", "Light"]] as const;
const NONE: Part[] = [];
type Ask = { title: string; text?: string; yes: string; stop?: boolean; run: () => void | Promise<void> };

function useParts(token: string, pcode: string, id: string | null | undefined) {
  return useQuery({
    queryKey: ["map-shape", pcode, id], enabled: Boolean(id), staleTime: Infinity, retry: 1,
    queryFn: async () => { const shape = (await fetchShape(token, pcode, id!)).shape as { parts?: unknown; rings?: Ring[] } | undefined; const whole = wholeParts(shape?.parts); return whole.length ? whole : partsFromRings(shape?.rings); },
  });
}

export function BorderEditor({ token, pcode, canWrite, drawNow, onBack, onNote }: { token: string; pcode: string; canWrite: boolean; /** Opened with "Draw the border". */ drawNow?: boolean; onBack: () => void; onNote: (text: string) => void }) {
  const phone = usePhone();
  const cache = useQueryClient();
  const area = useQuery({ queryKey: ["map-area", pcode], queryFn: () => fetchArea(token, pcode), staleTime: 30_000, retry: 1 });
  const versions = useQuery({ queryKey: ["map-versions", pcode], queryFn: () => fetchVersions(token, pcode), staleTime: 30_000, retry: 1 });
  const rows = useMemo(() => sortBoundaryVersions((versions.data || []).filter((row) => row.status !== "discarded")).sort((a, b) => b.version - a.version), [versions.data]);
  const liveId = area.data?.place.current_version_id ?? null;
  const [chosenId, setChosenId] = useState("");
  const chosen = rows.find((row) => row.id === chosenId) || rows.find((row) => row.status === "draft") || rows.find((row) => isLive(row, liveId)) || rows[0];
  const liveRow = rows.find((row) => isLive(row, liveId));
  const chosenLive = Boolean(chosen && isLive(chosen, liveId));
  const liveShape = useParts(token, pcode, liveId);
  const chosenShape = useParts(token, pcode, chosen?.id);
  const live = liveShape.data || NONE;
  const other = chosenLive ? NONE : chosenShape.data || NONE;
  const name = area.data?.place.name || "";
  const level = area.data?.place.admin_level ?? 2;
  const parent = area.data?.path[(area.data?.path.length ?? 0) - 2];

  const small = level === SMALL;
  const lat = area.data?.place.center_lat, lng = area.data?.place.center_lng;
  // What Roam Plug shows until a small community has a border.
  const circle = useMemo(() => (small && !liveId && lat != null && lng != null ? circleRound({ lat, lng }) : NONE), [small, liveId, lat, lng]);

  const frame = useMemo(() => box([...live, ...other, ...circle]), [live, other, circle]);
  const around = useQuery({
    queryKey: ["map-around", pcode, frame && Object.values(frame).map((n) => n.toFixed(3)).join()], enabled: Boolean(frame) && level > 0, staleTime: 300_000, retry: 1,
    queryFn: async () => {
      const bbox = [frame!.west, frame!.south, frame!.east, frame!.north].join(",");
      const [same, up] = await Promise.all([fetchShapes(token, { levels: String(level), tolerance: "0.0002", bbox }), level > 1 ? fetchShapes(token, { levels: String(level - 1), tolerance: "0.0002", bbox }) : Promise.resolve([] as MapShape[])]);
      const item = (shape: MapShape, isParent: boolean): Neighbour => ({ pcode: shape.pcode, name: shape.name, parts: partsFromRings(shape.rings), parent: isParent, at: shape.center_lat != null && shape.center_lng != null ? { lat: shape.center_lat, lng: shape.center_lng } : null });
      return [...up.filter((shape) => shape.pcode === parent?.pcode).map((shape) => item(shape, true)), ...same.filter((shape) => shape.pcode !== pcode).map((shape) => item(shape, false))];
    },
  });

  const [view, setView] = useState<"live" | "draft" | "both">("both");
  const [picked, setDetail] = useState<Detail>("medium");
  // Thinning is made for towns. On a few streets it would change the shape.
  const detail: Detail = small ? "full" : picked;
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [past, setPast] = useState<Drawing[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** Counts saves: the sheet under the map grows after one, so the border is fitted again. */
  const [saves, setSaves] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const base = useMemo(() => (other.length ? other : live), [other, live]);
  const thin = (parts: Part[], how: Detail) => parts.map((part) => ({ ...part, outer: simplifyRing(part.outer, how) }));
  const draw = (next: Drawing, changed: boolean) => { if (changed && drawing) setPast((all) => [...all.slice(-99), drawing]); setDrawing(next); };
  const start = () => { setSheet(false); setError(""); setPast([]); setDrawing({ parts: base.length ? thin(base, detail) : [{ outer: [], holes: [] }], piece: 0, corner: null, fresh: !base.length }); };
  const began = useRef(false);
  useEffect(() => {
    if (!drawNow || began.current || !canWrite || !area.data || !versions.data) return;
    began.current = true;
    if (!rows.length) start();
  }, [drawNow, canWrite, area.data, versions.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = () => { setDrawing(null); setPast([]); };
  const undo = () => setPast((all) => { const last = all[all.length - 1]; if (last) setDrawing(last); return all.slice(0, -1); });
  const drop = () => { if (drawing && drawing.corner != null && drawing.parts[drawing.piece].outer.length > 3) draw({ ...drawing, corner: null, parts: drawing.parts.map((part, i) => (i === drawing.piece ? { ...part, outer: part.outer.filter((_, k) => k !== drawing.corner) } : part)) }, true); };
  const pickDetail = (how: Detail) => { setDetail(how); if (drawing && !drawing.fresh) { if (past.length) draw({ ...drawing, corner: null, parts: thin(drawing.parts, how) }, true); else setDrawing({ ...drawing, corner: null, parts: thin(base, how) }); } };
  const leave = (go: () => void) => { if (drawing && past.length) setAsk({ title: "Leave without saving?", text: "Your drawing will be lost.", yes: "Leave", stop: true, run: go }); else go(); };
  const keys = useRef({ undo, drop, on: false });
  keys.current = { undo, drop, on: Boolean(drawing) && !ask };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!keys.current.on || (event.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      if (event.key === "Backspace" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z")) { event.preventDefault(); keys.current.undo(); }
      if (event.key === "Delete") { event.preventDefault(); keys.current.drop(); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  // A drawing that isn't saved: the browser asks before the tab is closed or refreshed.
  useEffect(() => { if (!drawing || !past.length) return; const hold = (event: BeforeUnloadEvent) => event.preventDefault(); window.addEventListener("beforeunload", hold); return () => window.removeEventListener("beforeunload", hold); }, [drawing, past.length]);

  const refresh = () => Promise.all([["map-versions", pcode], ["map-area", pcode], ["map-summary"], ["map-areas"], ["map-shapes"], ["map-quality"], ["map-around"], ["places-overview"]].map((queryKey) => cache.invalidateQueries({ queryKey })));
  async function save(geojson: unknown, notes: string, what: string) {
    setBusy(what);
    setError("");
    try {
      const body = await saveDraft(token, pcode, geojson, notes);
      await refresh();
      setChosenId(String(body.version_id || ""));
      setView("both");
      setSaves((n) => n + 1);
      stop();
      setSheet(false);
      onNote("Saved as a draft. Nothing is live yet.");
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : "";
      setError(/invalid_shape/.test(text) ? "That shape doesn't work. Check that its lines don't cross." : text || "Couldn't save the drawing. Try again.");
    } finally { setBusy(""); }
  }
  async function upload(picked: File) {
    setError("");
    let parsed: { type?: string; features?: Array<{ geometry?: { type?: string } }>; geometry?: { type?: string } };
    try { parsed = JSON.parse(await picked.text()); } catch { setError("That isn't a map file"); return; }
    const features = parsed?.type === "FeatureCollection" ? parsed.features ?? [] : [parsed];
    const geometry = features[0]?.geometry || (parsed?.type === "Polygon" || parsed?.type === "MultiPolygon" ? parsed : null);
    const refusal = uploadRefusal(features.length, geometry?.type ?? null);
    if (refusal || !geometry) { setError(refusal || "This file has no area shape."); return; }
    await save(geometry, `Uploaded ${picked.name}. Detail: ${detail}`, "upload");
  }
  const discard = (row: VersionRow) => setAsk({ title: `Discard draft ${row.version}?`, text: small && !liveId ? "Roam Plug keeps showing the circle." : "The live border stays as it is.", yes: "Discard", stop: true, run: async () => { await discardDraft(token, pcode, row.id); setChosenId(""); await refresh(); onNote("Draft discarded"); } });
  const remove = (row: VersionRow) => setAsk({ title: `Remove the border of ${name}?`, text: "Roam Plug goes back to the circle. The border is kept, so you can use it again.", yes: "Remove", stop: true, run: async () => { try { await removeBorder(token, pcode, row.id); } catch (reason) { void refresh(); throw reason; } setChosenId(row.id); await refresh(); onNote("Border removed. Roam Plug shows the circle."); } });
  const publish = () => { if (!chosen) return; if (isOldTemplate(chosen.notes)) setAsk({ title: "Use the old border?", text: liveRow ? `It was replaced on ${dayMonth(liveRow.created_at)}.` : undefined, yes: "Continue", run: () => setPublishing(true) }); else setPublishing(true); };

  if (area.isError || versions.isError) return <div className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h3>Couldn't load this border</h3><div className="pm-chipset"><button type="button" className="pm-btn" onClick={onBack}>Back</button><button type="button" className="pm-btn pm-btn-main" onClick={() => { void area.refetch(); void versions.refetch(); }}>Try again</button></div></div>;
  const ready = Boolean(area.data && versions.data);
  const draftHere = chosen?.status === "draft";
  const otherWord = draftHere ? "Draft" : chosen?.status === "removed" ? "Removed" : "Old";
  const checks = checkLines(chosen?.checks);
  const points = drawing?.parts[drawing.piece]?.outer.length ?? 0;
  const shapeFailed = liveShape.isError || chosenShape.isError;
  // Drawing starts from what is on screen, so it waits until both borders are here.
  const shapesIn = (!liveId || Boolean(liveShape.data)) && (!chosen || Boolean(chosenShape.data));

  const versionList = (
    <ul className="pm-versions">{rows.map((row) => {
      const state = isLive(row, liveId) ? "live" : row.status === "draft" ? "draft" : "old";
      return (
        <li key={row.id} data-on={row.id === chosen?.id || undefined}>
          <button type="button" className="pm-version" aria-pressed={row.id === chosen?.id} disabled={Boolean(drawing)} onClick={() => { setChosenId(row.id); setSheet(false); }}>
            <i data-state={state} aria-hidden="true" /><span className="pm-itemtext"><strong>{versionName(row, liveId)}</strong><small>{sourceName(row)} · {dayName(row.created_at)}</small></span>
          </button>
          {state === "draft" && canWrite ? <button type="button" className="pm-btn pm-btn-stop" aria-label={`Discard draft ${row.version}`} disabled={Boolean(drawing)} onClick={() => discard(row)}>Discard</button> : null}
        </li>
      );
    })}</ul>
  );
  const newShape = canWrite ? (
    <div className="pm-newshape">
      {rows.length ? <button type="button" className="pm-btn" disabled={Boolean(busy) || !shapesIn} onClick={start}><Pencil size={18} />Draw again</button> : null}
      <button type="button" className="pm-btn" disabled={Boolean(busy)} onClick={() => file.current?.click()}>{busy === "upload" ? <LoaderCircle size={18} className="pm-turn" /> : <Upload size={18} />}Upload a shape</button>
    </div>
  ) : null;
  const checkList = checks.length ? (
    <ul className="pm-bordercheck">{checks.map((line) => <li key={line.key} data-state={line.state}>{line.state === "ok" ? <CircleCheck size={20} /> : line.state === "warn" ? <TriangleAlert size={20} /> : <Info size={20} />}{line.text}</li>)}</ul>
  ) : null;
  const views = other.length && live.length && !drawing ? <Switch label="Show" value={view} options={[["live", "Live"], ["draft", otherWord], ["both", "Both"]]} onChange={setView} /> : null;
  const removeButton = small && canWrite && chosen && chosenLive ? <button type="button" className="pm-btn pm-btn-stop" disabled={Boolean(busy)} onClick={() => remove(chosen)}><Trash2 size={18} />Remove border</button> : null;
  const failNote = error ? <p className="pm-error" role="alert">{error}</p> : null;

  return (
    <div className="pm-editor">
      <header className="pm-editorhead">
        <button type="button" className="pm-iconbtn pm-round" aria-label="Back" onClick={() => leave(onBack)}><ArrowLeft size={20} /></button>
        <div className="pm-editorname"><PlaceIcon name={AREA_ICON[level]} size={phone ? "peek" : "row"} /><div><h1>{name || "Loading"}</h1>{phone ? null : <p className="pm-path">{kindName(level)}{parent ? ` in ${parent.name}` : ""}</p>}</div></div>
        {phone ? null : <>{draftHere ? <span className="pm-chip pm-chip-wait">Draft {chosen.version} not live</span> : null}{canWrite ? null : <span className="pm-chip">View only</span>}</>}
      </header>
      <BorderMap circle={circle} live={live} draft={other} view={view} neighbours={around.data || []} drawing={drawing} phone={phone} fitKey={`${chosen?.id}${liveId}${phone}${saves}`} other={otherWord} onDraw={draw} onNote={onNote}>
        <div className="pm-bordertop">{views}{drawing && !phone && !small ? <Switch label="Detail" value={detail} options={DETAILS} onChange={pickDetail} /> : null}</div>
        {!drawing && (liveShape.isFetching || chosenShape.isFetching) ? <span className="pm-maptip" role="status">Loading the border</span> : shapeFailed ? <div className="pm-maperror" role="alert"><span>Couldn't load the border</span><button type="button" className="pm-btn" onClick={() => { void liveShape.refetch(); void chosenShape.refetch(); }}>Try again</button></div> : null}
      </BorderMap>
      <aside className="pm-panel pm-editorside" aria-label={drawing ? "Drawing" : "Border"}>
        {!ready ? <div className="pm-rowskels" role="status" aria-label="Loading"><div className="pm-skel" /><div className="pm-skel" /></div> : drawing ? (
          <>
            <div className="pm-editorscroll">
              <h2>{points ? `${points.toLocaleString("en-US")} corners` : "New border"}</h2>
              {drawing.parts.length > 1 ? <p className="pm-quiet">This area has {drawing.parts.length} pieces. Tap a piece to change it.</p> : null}
              {phone && !small ? <Switch label="Detail" wide value={detail} options={DETAILS} onChange={pickDetail} /> : null}
              <div className="pm-drawtools">
                <button type="button" className="pm-btn" disabled={!past.length} onClick={undo}><Undo2 size={18} />Undo</button>
                <button type="button" className="pm-btn" disabled={drawing.corner == null || points < 4} onClick={drop}><Trash2 size={18} />Delete corner</button>
                <button type="button" className="pm-btn" disabled={!points} onClick={() => draw({ ...drawing, corner: null, fresh: true, parts: drawing.parts.map((part, i) => (i === drawing.piece ? { outer: [], holes: [] } : part)) }, true)}><Eraser size={18} />Start over</button>
              </div>
              {failNote}
            </div>
            <footer className="pm-actions"><button type="button" className="pm-btn" disabled={Boolean(busy)} onClick={() => leave(stop)}>Cancel</button><button type="button" className="pm-btn pm-btn-main" disabled={Boolean(busy) || points < 3} onClick={() => void save(partsToGeoJson(drawing.parts), `Drawn in Dominion. Detail: ${detail}`, "save")}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Saving</> : "Save draft"}</button></footer>
          </>
        ) : (
          <>
            <div className="pm-editorscroll">
              {phone ? (
                <div className="pm-editornow">
                  {chosen ? <><div className="pm-chipset"><h2>{versionName(chosen, liveId)}</h2>{draftHere ? <span className="pm-chip pm-chip-wait">Not live</span> : null}{canWrite ? null : <span className="pm-chip">View only</span>}</div><p className="pm-quiet">{sourceName(chosen)} · {dayName(chosen.created_at)}</p></> : <h2>No border yet</h2>}
                  {checkList}
                  {removeButton}
                  {!rows.length ? newShape : <button type="button" className="pm-row pm-versionsrow" onClick={() => setSheet(true)}><span className="pm-name">{canWrite ? "Versions and new shape" : "Versions"}</span><span className="pm-count">{rows.length}</span><ChevronRight size={18} className="pm-chev" /></button>}
                </div>
              ) : (
                <><section><h2>Versions</h2>{rows.length ? versionList : <p className="pm-quiet">No border yet</p>}</section>{checkList ? <section><h2>Checks</h2>{checkList}</section> : null}{newShape}{removeButton}</>
              )}
              {failNote}
            </div>
            {canWrite && !chosen ? <footer className="pm-actions"><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={Boolean(busy)} onClick={start}><Pencil size={18} />Draw the border</button></footer> : null}
            {canWrite && chosen && !chosenLive ? <footer className="pm-actions"><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={!other.length || Boolean(busy)} onClick={publish}>{draftHere ? "Publish" : <><RotateCcw size={18} />Use this border again</>}</button></footer> : null}
          </>
        )}
      </aside>
      <input ref={file} type="file" hidden aria-label="Shape file" accept=".geojson,.json,application/geo+json" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) { setSheet(false); void upload(picked); } }} />
      {sheet ? <Popup title="Versions" onClose={() => setSheet(false)}>{rows.length ? versionList : null}{canWrite ? <section><h3>New shape</h3>{newShape}</section> : null}</Popup> : null}
      {publishing && chosen ? <PublishBorder token={token} pcode={pcode} name={name} level={level} row={chosen} liveId={liveId} liveRow={liveRow} live={live} parts={other} phone={phone} onClose={() => setPublishing(false)} onDone={() => { setPublishing(false); setChosenId(chosen.id); void refresh(); onNote(small ? `Roam Plug shows the border of ${name}` : `${name} is live`); }} /> : null}
      {ask ? <AskFirst ask={ask} onClose={() => setAsk(null)} /> : null}
    </div>
  );
}

/** A yes or no question inside the app, never the browser's own box. */
export function AskFirst({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function yes() {
    setBusy(true);
    setError("");
    try { await ask.run(); onClose(); } catch (reason) { setError(reason instanceof Error ? reason.message : "That didn't work. Try again."); setBusy(false); }
  }
  return (
    <Popup title={ask.title} busy={busy} onClose={onClose} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={`pm-btn ${ask.stop ? "pm-btn-stopmain" : "pm-btn-main"}`} disabled={busy} onClick={() => void yes()}>{ask.yes}</button></>}>
      {ask.text ? <p>{ask.text}</p> : null}{error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
