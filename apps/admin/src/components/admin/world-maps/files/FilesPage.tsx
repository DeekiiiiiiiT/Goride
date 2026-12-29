// Stitch: places_and_maps_files, _file_check, _file_past (web and phone)
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCircle2, ChevronRight, Download, LoaderCircle, TriangleAlert, Upload } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, WORK_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { useAddress } from "@roam/platform-ops-ui/places/look/useAddress.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import "@roam/platform-ops-ui/places/register/places.css";
import "@roam/platform-ops-ui/places/review/review.css";
import { clock, dayName } from "../../places-home/placesHomeFormat";
import { publishVersion } from "../levels/levelsApi";
import { kindName, percent, plural } from "../map/mapFormat";
import { Note, useNote } from "../map/MapPage";
import "../map/map.css";
import { canSaveDrafts, checkFile, fetchRun, fetchRuns, fileHash, fileRows, importChip, publishInOrder, readMapFile, saveDrafts, type FileRow, type ImportRun } from "./importsApi";

const EMPTY: Record<string, string> = { file: "" };
const BOX = "#ffe6cc";
const CHIP = { red: "pm-chip-fix", amber: "pm-chip-wait", green: "pm-chip-used" };
const STATES = [["good", "Good", "check-mark-button"], ["unknown", "Unknown", WORK_ICON.noMatch], ["broken", "Broken", WORK_ICON.attention]] as const;
type State = FileRow["state"];
const wrong = (row: FileRow) => (row.state === "good" ? "Good" : row.small ? "Add it on the map" : row.state === "unknown" ? "Not on our map" : "Shape is broken");
const when = (at: string) => `${dayName(at)}, ${clock(at)}`;

export function FilesPage({ token, canWrite }: { token: string; canWrite: boolean }) {
  const phone = usePhone();
  const cache = useQueryClient();
  const { filters, go, open, close } = useAddress(EMPTY, "file");
  const [note, setNote, hideNote] = useNote();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const runs = useQuery({ queryKey: ["map-files"], queryFn: () => fetchRuns(token), staleTime: 30_000, retry: 1 });
  const run = useQuery({ queryKey: ["map-file", filters.file], queryFn: () => fetchRun(token, filters.file), enabled: Boolean(filters.file), staleTime: 0, retry: 1 });
  const refresh = () => Promise.all([["map-files"], ["map-file"], ["map-summary"], ["map-areas"], ["map-area"], ["map-versions"], ["map-shapes"], ["map-quality"], ["places-overview"]].map((queryKey) => cache.invalidateQueries({ queryKey })));

  async function check(file: File) {
    setBusy(file.name);
    setError("");
    try {
      const text = await file.text();
      const body = await checkFile(token, file.name, await fileHash(text), readMapFile(text));
      void cache.invalidateQueries({ queryKey: ["map-files"] });
      if (filters.file) go({ file: String(body.run_id) }); else open(String(body.run_id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Couldn't check that file. Try again."); }
    finally { setBusy(""); }
  }
  const choose = () => picker.current?.click();
  const chooser = <input ref={picker} type="file" hidden aria-label="Map file" accept=".geojson,.json,application/geo+json" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void check(file); }} />;
  const failed = error ? <p className="pm-error" role="alert">{error}</p> : null;
  const checking = filters.file && run.data?.id === filters.file && canWrite && run.data.dry_run && !run.data.counts.drafts_saved;

  if (checking && run.data) return <>{chooser}<CheckFile key={run.data.id} token={token} run={run.data} phone={phone} busy={busy} failed={failed} onChoose={choose} onBack={close} onSaved={(count) => { void refresh(); setNote(`${plural(count, "draft", "drafts")} saved. Nothing is live yet.`); }} /><Note text={note} onClose={hideNote} /></>;
  return (
    <div className="pm-files">
      {chooser}
      <header className="pm-head"><div className="pm-titlerow"><h1>Map files</h1>{canWrite ? null : <span className="pm-chip">View only</span>}</div></header>
      {canWrite ? (
        <section className="pm-panel pm-upload" aria-label="Upload a map file" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file && !busy) void check(file); }}>
          <PlaceIcon name={WORK_ICON.mapFile} colour={BOX} size="hero" />
          <h2>Upload a map file</h2><p className="pm-quiet">Borders for many areas at once (.geojson)</p>
          {phone ? null : <button type="button" className="pm-btn pm-btn-main" disabled={Boolean(busy)} onClick={choose}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Checking {busy}</> : <><Upload size={18} />Choose file</>}</button>}
        </section>
      ) : null}
      {failed}
      <section aria-label="Past files" className="pm-panel pm-block">
        <h2>Past files</h2>
        {runs.isError && !runs.data ? <div className="pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h3>Couldn't load past files</h3><button type="button" className="pm-btn" onClick={() => void runs.refetch()}>Try again</button></div>
          : !runs.data ? <div className="pm-rowskels" role="status" aria-label="Loading"><div className="pm-skel" /><div className="pm-skel" /></div>
            : !runs.data.length ? <p className="pm-quiet" role="status">No files yet</p>
              : <ul className="pm-borderchanges">{runs.data.map((row) => { const chip = importChip(row.counts?.broken ?? 0, row.counts?.unknown ?? 0); return (
                <li key={row.id}><button type="button" className="pm-row" onClick={() => open(row.id)}>
                  <PlaceIcon name={WORK_ICON.mapFile} colour={BOX} /><span className="pm-itemtext pm-grow"><strong>{row.file_name || "Map file"}</strong><small>{phone ? dayName(row.created_at) : when(row.created_at)}</small></span>
                  <span className={`pm-chip ${CHIP[chip.tone]}`}>{chip.label}</span><ChevronRight size={18} className="pm-chev" />
                </button></li>
              ); })}</ul>}
      </section>
      {canWrite && phone ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" disabled={Boolean(busy)} onClick={choose}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Checking</> : <><Upload size={18} />Choose file</>}</button></div> : null}
      {filters.file ? run.isError ? <Popup title="Couldn't open this file" onClose={close}><button type="button" className="pm-btn" onClick={() => void run.refetch()}>Try again</button></Popup>
        : run.data?.id === filters.file ? <PastFile key={run.data.id} token={token} run={run.data} phone={phone} canWrite={canWrite} onChanged={refresh} onNote={setNote} onClose={close} />
          : <Popup title="Opening" side full width={560} onClose={close}><div className="pm-rowskels" role="status" aria-label="Loading"><div className="pm-skel" /><div className="pm-skel" /></div></Popup> : null}
      <Note text={note} onClose={hideNote} />
    </div>
  );
}

function CheckFile({ token, run, phone, busy, failed, onChoose, onBack, onSaved }: { token: string; run: ImportRun; phone: boolean; busy: string; failed: React.ReactNode; onChoose: () => void; onBack: () => void; onSaved: (count: number) => void }) {
  const rows = fileRows(run.report);
  const [only, setOnly] = useState<State | "">("");
  const [count, setCount] = useState(20);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const list = rows.filter((row) => !only || row.state === only);
  const number = (state: State) => rows.filter((row) => row.state === state).length;
  const ready = canSaveDrafts(run);
  const share = (value: number | null | undefined, none = "–") => (value == null ? none : value === 0 ? "None" : percent(value));
  const chip = (row: FileRow) => <span className={`pm-chip pm-chip-wrap ${row.state === "good" ? "pm-chip-used" : row.state === "unknown" ? "pm-chip-wait" : "pm-chip-fix"}`}>{wrong(row)}</span>;
  const name = (row: FileRow) => row.name || row.pcode || "Unknown area";
  async function save() {
    setSaving(true);
    setError("");
    try { const body = await saveDrafts(token, run.id); onSaved(Array.isArray(body.saved) ? body.saved.length : 0); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Couldn't save the drafts. Try again."); setSaving(false); }
  }
  return (
    <div className="pm-files pm-filecheck">
      <header className="pm-head"><div className="pm-titlerow"><button type="button" className="pm-iconbtn pm-round" aria-label="Back" onClick={onBack}><ArrowLeft size={20} /></button><h1>Check the file</h1></div></header>
      <section className="pm-panel pm-block">
        <ol className="pm-filesteps" aria-label="Steps">
          <li data-state="done"><i><Check size={16} aria-hidden="true" /></i>Choose file</li><li data-state="now" aria-current="step"><i>2</i>Check</li><li><i>3</i>Save drafts</li>
        </ol>
        <div className="pm-filehead"><PlaceIcon name={WORK_ICON.mapFile} colour={BOX} /><span className="pm-itemtext pm-grow"><strong>{run.file_name || "Map file"}</strong><small>{plural(rows.length, "area", "areas")}</small></span>
          <button type="button" className="pm-btn" disabled={Boolean(busy) || saving} onClick={onChoose}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Checking</> : phone ? "Change" : "Choose another file"}</button></div>
        {failed}
        <div className="pm-counts pm-counts3" role="group" aria-label="Result">{STATES.map(([state, label, icon]) => (
          <button key={state} type="button" className="pm-panel pm-countcard" aria-pressed={only === state} onClick={() => { setOnly(only === state ? "" : state); setCount(20); }}><PlaceIcon name={icon} colour={state === "good" ? "#d5e8d4" : state === "unknown" ? "#fff2cc" : "#f8cecc"} /><span><strong>{number(state)}</strong>{label}</span></button>
        ))}</div>
        {!list.length ? <p className="pm-quiet" role="status">None in this file</p> : phone ? (
          <ul className="pm-placecards">{list.slice(0, count).map((row, i) => <li key={`${row.pcode}${i}`} className="pm-panel pm-placecard"><PlaceIcon name={row.level ? AREA_ICON[row.level] : WORK_ICON.noMatch} /><span className="pm-itemtext pm-grow"><strong>{name(row)}</strong><small>{[row.level ? kindName(row.level) : "", row.area_change_pct != null ? `${percent(row.area_change_pct)} changed` : ""].filter(Boolean).join(" · ")}</small></span>{chip(row)}</li>)}</ul>
        ) : (
          <table className="pm-table">
            <thead><tr>{["Area", "Kind", "Result", "Changed", "Outside parent", "Overlap"].map((label) => <th key={label} scope="col"><span className="pm-thtext">{label}</span></th>)}</tr></thead>
            <tbody>{list.slice(0, count).map((row, i) => (
              <tr key={`${row.pcode}${i}`}><td><span className="pm-namecell"><PlaceIcon name={row.level ? AREA_ICON[row.level] : WORK_ICON.noMatch} /><strong>{name(row)}</strong></span></td><td>{row.level ? kindName(row.level) : "–"}</td><td>{chip(row)}</td><td>{share(row.area_change_pct)}</td><td>{share(row.outside_parent_pct)}</td><td>{share(row.overlap_pct, row.state === "good" ? "None" : "–")}</td></tr>
            ))}</tbody>
          </table>
        )}
        {list.length > count ? <button type="button" className="pm-btn pm-wide" onClick={() => setCount(count + 50)}>Show more</button> : null}
      </section>
      <footer className="pm-filesave">
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
        {number("broken") ? <p className="pm-fixline"><TriangleAlert size={20} aria-hidden="true" />Fix the broken {number("broken") === 1 ? "area" : "areas"}, then choose the file again</p> : rows.some((row) => row.small) ? <p className="pm-fixline"><TriangleAlert size={20} aria-hidden="true" />Small communities are left out. Open each one on the map to add its border.</p> : !number("good") ? <p className="pm-fixline"><TriangleAlert size={20} aria-hidden="true" />No area in this file is on our map</p> : null}
        <button type="button" className="pm-btn pm-btn-main" disabled={!ready || saving || Boolean(busy)} onClick={() => void save()}>{saving ? <><LoaderCircle size={18} className="pm-turn" />Saving</> : `Save ${plural(number("good"), "draft", "drafts")}`}</button>
      </footer>
    </div>
  );
}

function PastFile({ token, run, phone, canWrite, onChanged, onNote, onClose }: { token: string; run: ImportRun; phone: boolean; canWrite: boolean; onChanged: () => Promise<unknown>; onNote: (text: string) => void; onClose: () => void }) {
  const rows = fileRows(run.report);
  const drafts = run.drafts || [];
  const counts: Record<State, number> = { good: Math.max(0, (run.counts.matched ?? 0) - (run.counts.broken ?? 0)), unknown: run.counts.unknown ?? 0, broken: run.counts.broken ?? 0 };
  const [tab, setTab] = useState<State>(counts.broken ? "broken" : counts.unknown ? "unknown" : "good");
  const [all, setAll] = useState(false);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState("");
  const chip = importChip(counts.broken, counts.unknown);
  const list = rows.filter((row) => row.state === tab);
  const problems = counts.broken + counts.unknown > 0;
  const busy = done !== null;
  async function publish() {
    if (typed.trim() !== "PUBLISH" || busy) return;
    setError("");
    setDone(0);
    let live = 0;
    const result = await publishInOrder(drafts, async (area) => { await publishVersion(token, area.pcode, area.version_id, area.name); live += 1; setDone(live); });
    await onChanged();
    setDone(null);
    if (result.stopped) setError(`${plural(result.live.length, "border", "borders")} went live. Stopped at ${drafts.find((area) => area.pcode === result.stopped)?.name}. ${result.error || ""}`);
    else { setTyped(""); onNote(`${plural(result.live.length, "border", "borders")} went live`); }
  }
  const download = problems ? <button type="button" className={phone ? "pm-iconbtn pm-round" : "pm-btn"} aria-label="Download problems" onClick={() => downloadProblems(run)}><Download size={18} />{phone ? null : "Download problems"}</button> : null;
  const band = (
    <header className="pm-hero pm-filehero"><PlaceIcon name={WORK_ICON.mapFile} colour={BOX} size="hero" /><div className="pm-herotext"><h2>{run.file_name || "Map file"}</h2><p className="pm-path">{when(run.created_at)}</p><div className="pm-chips"><span className={`pm-chip ${CHIP[chip.tone]}`}>{chip.label}</span>{drafts.length ? <span className="pm-chip pm-chip-wait">{plural(drafts.length, "draft", "drafts")} waiting</span> : null}</div></div></header>
  );
  return (
    <Popup title={run.file_name || "Map file"} side width={560} band={band} busy={busy} onClose={onClose} footer={canWrite && drafts.length ? <>{download}<button type="button" className="pm-btn pm-btn-main" disabled={typed.trim() !== "PUBLISH" || busy} onClick={() => void publish()}>{busy ? <><LoaderCircle size={18} className="pm-turn" />{done} of {drafts.length} live</> : `Publish ${plural(drafts.length, "draft", "drafts")}`}</button></> : download || undefined}>
      <div className="pm-tabs" role="tablist" aria-label="Result">{STATES.map(([state, label]) => <button key={state} type="button" role="tab" className="pm-tab" aria-selected={tab === state} onClick={() => { setTab(state); setAll(false); }}>{label}<span className="pm-tabcount">{counts[state]}</span></button>)}</div>
      {!list.length ? <p className="pm-quiet" role="status">{counts[tab] ? "The names were not kept for this file" : "None in this file"}</p> : (
        <ul className="pm-filerows">{list.slice(0, all ? undefined : 6).map((row, i) => <li key={`${row.pcode}${i}`}><PlaceIcon name={row.level ? AREA_ICON[row.level] : WORK_ICON.noMatch} size="small" /><span className="pm-name">{row.name || row.pcode || "Unknown area"}</span>{row.state === "good" ? <CheckCircle2 size={20} className="pm-yes" aria-label="Good" /> : <span className="pm-quiet">{wrong(row)}</span>}</li>)}</ul>
      )}
      {!all && list.length > 6 ? <button type="button" className="pm-btn" onClick={() => setAll(true)}>Show all {list.length}</button> : null}
      {canWrite && drafts.length ? <section className="pm-inset pm-publishbox"><h3>Publish {drafts.length === 1 ? "this draft" : `all ${drafts.length} drafts`}</h3><p className="pm-quiet">Every app starts using {drafts.length === 1 ? "this border" : "these borders"}</p><label className="pm-field"><span>Type PUBLISH</span><input value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} /></label></section> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

function downloadProblems(run: ImportRun) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ errors: run.errors ?? [], rows: fileRows(run.report).filter((row) => row.state !== "good") }, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(run.file_name || "map-file").replace(/\.[^.]*$/, "")}-problems.json`;
  link.click();
  URL.revokeObjectURL(url);
}
