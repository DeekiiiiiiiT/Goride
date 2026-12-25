import { useState } from "react";
import { Check, FileSpreadsheet, Upload } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import type { Desk } from "./PinPicker";
import { checkImport, type ImportCheck } from "./registerApi";
import { parsePlacesCsv } from "./registerFormat";

export function ImportPlaces({ desk, onClose, onSaved, onShow }: { desk: Desk; onClose: () => void; onSaved: () => void; onShow: () => void }) {
  const [file, setFile] = useState<{ name: string; rows: ReturnType<typeof parsePlacesCsv> } | null>(null);
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const step = saved != null ? 3 : file ? 2 : 1;
  const here = check?.rows.filter((row) => !row.errors.length && row.duplicates.length).length || 0;
  const wrong = check?.errorCount || 0;
  const ready = (check?.rows.length || 0) - here - wrong;
  const many = (n: number) => `${n} ${n === 1 ? "place" : "places"}`;

  async function choose(next: File) {
    setBusy(true);
    setError("");
    setCheck(null);
    setFile(null);
    try {
      const rows = parsePlacesCsv(await next.text());
      if (!rows.length) throw new Error("There are no rows in that file");
      setFile({ name: next.name, rows });
      setCheck(await checkImport(desk.apiBase, desk.getToken, rows, next.name, true));
    } catch (err) {
      setFile(null);
      setError((err as Error).message);
    }
    setBusy(false);
  }
  async function save() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const result = await checkImport(desk.apiBase, desk.getToken, file.rows, file.name, false);
      if (result.errorCount) setCheck(result); else setSaved(result.saved);
    } catch (err) {
      setError((err as Error).message);
    }
    onSaved();
    setBusy(false);
  }
  const picker = (label: string, main?: boolean) => (
    <label className={`pm-btn${main ? " pm-btn-main" : ""} pm-filebtn`}><Upload size={18} aria-hidden="true" />{label}
      <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => { const next = event.target.files?.[0]; event.target.value = ""; if (next) void choose(next); }} /></label>
  );
  return (
    <Popup title="Import places" width={900} full busy={busy} onClose={onClose} footer={step === 3 ? <><button type="button" className="pm-btn" onClick={onClose}>Close</button><button type="button" className="pm-btn pm-btn-main" onClick={onShow}>Show waiting places</button></> : <>
      <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !check || wrong > 0 || ready === 0} onClick={() => void save()}>{busy && check ? "Saving…" : ready > 0 && !wrong ? `Save ${many(ready)}` : "Save places"}</button>
    </>}>
      <ol className="pm-stepline" aria-label="Steps">{["Choose file", "Check", "Done"].map((label, index) => <li key={label} data-state={index + 1 < step ? "done" : index + 1 === step ? "now" : "next"} aria-current={index + 1 === step ? "step" : undefined}><span>{index + 1 < step ? <Check size={16} /> : index + 1}</span>{label}</li>)}</ol>
      {step === 1 ? (
        <div className="pm-empty"><PlaceIcon name={WORK_ICON.mapFile} size="hero" /><h3>{busy ? "Reading the file…" : "Choose a CSV file"}</h3><p>Columns: place type, name, lat, lng, address, phone, facilities</p>{picker("Choose file", true)}</div>
      ) : step === 3 ? (
        <div className="pm-empty" role="status"><PlaceIcon name={WORK_ICON.allDone} colour="#d5e8d4" size="hero" /><h3>{many(saved || 0)} saved</h3><p>They wait to be verified{here ? ` · ${here} already here` : ""}</p></div>
      ) : (
        <>
          <div className="pm-inset pm-filecard"><FileSpreadsheet size={24} aria-hidden="true" /><span><strong>{file?.name}</strong><small className="pm-quiet pm-block-line">{file?.rows.length} rows</small></span>{picker("Choose another file")}</div>
          {check ? <>
            <div className="pm-chipset"><span className="pm-chip pm-chip-used">{ready} ready</span>{here ? <span className="pm-chip pm-chip-wait">{here} already here</span> : null}{wrong ? <span className="pm-chip pm-chip-fix">{wrong} to fix</span> : null}</div>
            <ul className="pm-importrows">{[...check.rows].sort((a, b) => Number(b.errors.length > 0) - Number(a.errors.length > 0)).map((row) => (
              <li key={row.row}><PlaceIcon name={iconFor("place_type", row.placeType)} colour={typeTint(row.placeType)} /><span className="pm-itemtext"><strong>{row.name || `Row ${row.row}`}</strong><small className="pm-quiet">{row.parish || "—"}</small></span>
                <span className={`pm-chip pm-chip-wrap ${row.errors.length ? "pm-chip-fix" : row.duplicates.length ? "pm-chip-wait" : "pm-chip-used"}`}>{row.errors.length ? row.errors.join(", ") : row.duplicates.length ? "Already here" : "Ready"}</span></li>
            ))}</ul>
            {wrong ? <div className="pm-warn"><span>Fix {wrong} {wrong === 1 ? "row" : "rows"} in the file, then choose it again.</span></div> : null}
          </> : <div className="pm-skel" role="status" aria-label="Checking" style={{ height: 260 }} />}
        </>
      )}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
