// Upload JAA's Fuel Prices file: pick it, see what's in it, then save. Nothing is saved before the last tap.
import { useEffect, useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import { uploadReport, type JaaUpload } from "./jaaApi";
import { day, plural } from "./jaaFormat";

export function UploadDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (r: JaaUpload) => void }) {
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [found, setFound] = useState<JaaUpload | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const saving = busy === "save";
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [saving, onClose]);

  const read = async (f: File) => {
    setFound(null);
    setError("");
    setFile(null);
    setBusy("check");
    try {
      if (f.size > 2_000_000) throw new Error("This file is too big to be JAA's Fuel Prices file.");
      const next = { name: f.name, csv: await f.text() };
      setFile(next);
      setFound(await uploadReport(next.name, next.csv, false));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the file. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    if (!file || busy) return;
    setBusy("save");
    setError("");
    try {
      onSaved(await uploadReport(file.name, file.csv, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the file. Try again.");
      setBusy(null);
    }
  };

  const ready = found?.outcome === "ready";
  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="jl-upload-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 id="jl-upload-title" className="flex-1 min-w-0 text-2xl font-extrabold">
            Upload JAA prices
          </h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={saving}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-3">
          {file ? null : <p className="fd-muted">Sign in to JAA, download the Fuel Prices report as a CSV, then choose it here.</p>}
          <button type="button" className={`fd-btn ${ready ? "fd-btn-secondary" : "fd-btn-primary"} w-full`} disabled={Boolean(busy)} onClick={() => input.current?.click()}>
            <FileUp size={18} aria-hidden />
            <span className="min-w-0 truncate">{busy === "check" ? "Checking the file…" : file ? "Choose another file" : "Choose the file"}</span>
          </button>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="JAA Fuel Prices file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              // The same file can be picked again after a problem.
              e.target.value = "";
              if (f) void read(f);
            }}
          />
          {file ? <p className="text-sm fd-muted break-words">{file.name}</p> : null}
          {error ? (
            <p className="fx-err" role="alert">
              {error}
            </p>
          ) : null}
          {found && !ready ? (
            <p className="jl-note" role="status">
              {found.outcome === "same" ? "You already have these prices. Nothing to save." : "You uploaded this file before, and a newer one is in. Nothing to save."}
            </p>
          ) : null}
          {found && ready ? <Found r={found} /> : null}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={saving}>
            {found && !ready ? "Close" : "Cancel"}
          </button>
          {ready ? (
            <button type="button" className="fd-btn fd-btn-primary" onClick={() => void save()} disabled={Boolean(busy)}>
              {saving ? "Saving…" : `Save ${plural(found?.prices ?? 0, "price")}`}
            </button>
          ) : null}
        </footer>
      </section>
    </>
  );
}

function Found({ r }: { r: JaaUpload }) {
  const fresh = r.this_week ?? 0;
  return (
    <div className="space-y-3" role="status">
      <dl className="jl-facts">
        <div>
          <dt>Stations</dt>
          <dd>{r.stations}</dd>
        </div>
        <div>
          <dt>Newest price</dt>
          <dd>{day(r.newest_price_date)}</dd>
        </div>
        <div>
          <dt>From this Petrojam week</dt>
          <dd>
            {fresh} of {r.prices}
          </dd>
        </div>
      </dl>
      {fresh === 0 ? <p className="jl-note">None of these prices are from this Petrojam week, so none can fill a gap.</p> : null}
      {r.unknown_fuels?.length ? <p className="jl-note">New fuel names from JAA, kept but not used: {r.unknown_fuels.join(", ")}.</p> : null}
      <Names title="new" names={r.new_stations ?? []} text="They go to To answer." />
      <Names title="no longer in the file" names={r.gone_stations ?? []} text="Answers you gave are kept." />
    </div>
  );
}

function Names({ title, names, text }: { title: string; names: string[]; text: string }) {
  if (!names.length) return null;
  return (
    <details className="jl-names">
      <summary>
        {plural(names.length, "station")} {title}
      </summary>
      <p className="fd-muted text-sm">{text}</p>
      <ul className="text-sm">
        {names.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    </details>
  );
}
