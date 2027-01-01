import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ImageUp, Plus, Trash2 } from "lucide-react";
import { LogoTile } from "@roam/roam-shared";
import { Popup } from "@roam/platform-ops-ui";
import { leave, useUnsaved } from "../routes/leave";
import { GROUPS, saveLogo, type Company } from "./logosApi";
import { companyForFile } from "./matchLogo";
import { squareLogo } from "./squareLogo";
import { useFileDrop } from "./useFileDrop";

type Row = { key: string; file: string; state: "opening" | "ready" | "bad"; picture?: string; small?: boolean; error?: string; company: string };
const keyOf = (company: Company) => `${company.group}:${company.id}`;
let made = 0;

/** Many logos at once: each file finds its company by its name, a person checks, then all are saved. */
export function AddLogos({ companies, first, onSaved, onClose }: { companies: Company[]; /** Files already dropped on the page. */ first: File[]; onSaved: () => Promise<unknown>; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState<{ done: number; of: number } | null>(null);
  const [saved, setSaved] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const byKey = new Map(companies.map((company) => [keyOf(company), company]));
  useUnsaved(rows.some((row) => row.state !== "bad"));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const change = (key: string, next: Partial<Row>) => { if (alive.current) setRows((now) => now.map((row) => (row.key === key ? { ...row, ...next } : row))); };
  const add = async (files: File[]) => {
    const fresh = files.map((file) => {
      const company = companyForFile(file.name, companies);
      return { file, row: { key: `f${++made}`, file: file.name, state: "opening", company: company ? keyOf(company) : "" } as Row };
    });
    setRows((now) => [...now, ...fresh.map((one) => one.row)]);
    // One at a time, so fifty big pictures don't fill the computer's memory.
    for (const { file, row } of fresh) {
      try { change(row.key, { state: "ready", ...(await squareLogo(file)) }); }
      catch (error) { change(row.key, { state: "bad", error: (error as Error).message }); }
    }
  };
  /** The dropped files, added once when this opens. */
  const dropped = useRef(() => { if (first.length) void add(first); });
  useEffect(() => { const go = dropped.current; dropped.current = () => {}; go(); }, []);

  const over = useFileDrop(saving ? null : (files) => { setSaved(0); void add(files); });

  const twice = (row: Row) => row.company !== "" && rows.some((other) => other.key !== row.key && other.state !== "bad" && other.company === row.company);
  const good = rows.filter((row) => row.state === "ready" && byKey.has(row.company) && !twice(row));
  const opening = rows.some((row) => row.state === "opening");

  const save = async () => {
    setSaving({ done: 0, of: good.length });
    let kept = 0;
    for (const [at, row] of good.entries()) {
      try {
        await saveLogo(byKey.get(row.company)!, row.picture!);
        kept += 1;
        setRows((now) => now.filter((one) => one.key !== row.key));
      } catch (error) {
        change(row.key, { error: (error as Error).message });
      }
      setSaving({ done: at + 1, of: good.length });
    }
    await onSaved();
    setSaved((now) => now + kept);
    setSaving(null);
  };

  const close = () => leave(onClose);
  const finished = saved > 0 && rows.length === 0;
  const pick = <input ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp,image/svg+xml" className="lg-file" aria-label="Logo files" tabIndex={-1} onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void add(files); }} />;

  return (
    <Popup title="Add logos" icon="artist-palette" full width={760} busy={Boolean(saving)} onClose={close} footer={finished
      ? <><button type="button" className="pm-btn" onClick={() => setSaved(0)}>Add more</button><button type="button" className="pm-btn pm-btn-main" onClick={onClose}>Done</button></>
      : <>
        {rows.length ? <button type="button" className="pm-btn" disabled={Boolean(saving)} onClick={() => input.current?.click()}><Plus size={18} aria-hidden="true" />More files</button> : null}
        <button type="button" className="pm-btn pm-btn-main" disabled={Boolean(saving) || opening || !good.length} onClick={() => void save()}>
          {saving ? `Saving ${saving.done} of ${saving.of}…` : opening ? "Opening…" : good.length ? `Save ${good.length} ${good.length === 1 ? "logo" : "logos"}` : "Save"}
        </button>
      </>}>
      {pick}
      {finished ? <div className="pm-empty" role="status"><CheckCircle2 size={40} className="lg-ok" aria-hidden="true" /><h3>{saved} {saved === 1 ? "logo" : "logos"} saved</h3></div>
        : rows.length === 0 ? (
          <button type="button" className={`lg-drop${over ? " lg-drop-on" : ""}`} onClick={() => input.current?.click()}>
            <ImageUp size={40} aria-hidden="true" />
            <strong>Choose files</strong>
            <span>Name each file after the company, like toyota.png</span>
          </button>
        ) : (
          <ul className={`lg-rows${over ? " lg-rows-on" : ""}`} aria-label="Files">
            {rows.map((row) => {
              const company = byKey.get(row.company);
              const word = row.error ? row.error : twice(row) ? "Two files for this company. Keep one." : row.small ? "Small picture, so it may look soft" : company?.logo ? "Replaces the logo it has" : "";
              return (
                <li key={row.key} className="lg-row" data-testid="logo-file">
                  <LogoTile src={row.picture ?? null} size={64}><span className={`lg-blank${row.state === "opening" ? " lg-busy" : ""}`} aria-hidden="true" /></LogoTile>
                  <div className="lg-rowtext">
                    <small title={row.file}>{row.file}</small>
                    {row.state === "bad" ? null : (
                      <select aria-label={`Company for ${row.file}`} value={row.company} disabled={Boolean(saving)} className={row.company ? "" : "lg-ask"} onChange={(event) => change(row.key, { company: event.target.value, error: undefined })}>
                        <option value="">Choose company</option>
                        {GROUPS.map((group) => { const inside = companies.filter((one) => one.group === group.id); return inside.length ? <optgroup key={group.id} label={group.label}>{inside.map((one) => <option key={keyOf(one)} value={keyOf(one)}>{one.name}</option>)}</optgroup> : null; })}
                      </select>
                    )}
                    {word ? <span className={row.error || twice(row) ? "lg-bad" : "lg-note"} role={row.error ? "alert" : undefined}>{word}</span> : null}
                  </div>
                  <button type="button" className="pm-iconbtn" aria-label={`Leave out ${row.file}`} disabled={Boolean(saving)} onClick={() => setRows((now) => now.filter((one) => one.key !== row.key))}><Trash2 size={20} /></button>
                </li>
              );
            })}
          </ul>
        )}
    </Popup>
  );
}
