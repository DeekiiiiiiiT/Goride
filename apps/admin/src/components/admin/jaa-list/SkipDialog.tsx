// "Skip this station" (Stitch "Skip this station"): a small pop-up on desktop, a bottom sheet on phone.
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { SkipReason } from "./jaaApi";
import { SKIP_WORD } from "./jaaFormat";

export function SkipDialog({ name, onClose, onSkip }: { name: string; onClose: () => void; onSkip: (reason: SkipReason, note: string) => Promise<void> }) {
  const [reason, setReason] = useState<SkipReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [busy, onClose]);

  const save = async () => {
    if (!reason || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSkip(reason, note.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't skip. Nothing was changed.");
      setBusy(false);
    }
  };

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="jl-skip-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <div className="flex-1 min-w-0">
            <h2 id="jl-skip-title" className="text-2xl font-extrabold">
              Skip this station
            </h2>
            <p className="fd-muted truncate">{name}</p>
          </div>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-2">
          <fieldset className="space-y-2">
            <legend className="sr-only">Why</legend>
            {(Object.keys(SKIP_WORD) as SkipReason[]).map((r) => (
              <label key={r} className="fd-choice" data-on={reason === r ? "" : undefined}>
                <input type="radio" className="fd-radio" name="jl-skip" checked={reason === r} onChange={() => setReason(r)} />
                <span className="font-semibold">{SKIP_WORD[r]}</span>
              </label>
            ))}
          </fieldset>
          {reason === "other" ? (
            <label className="block pt-1">
              <span className="fd-label">Why?</span>
              <textarea className="mt-1" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
            </label>
          ) : null}
          {error ? (
            <p className="fx-err" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void save()} disabled={busy || !reason || (reason === "other" && !note.trim())}>
            {busy ? "Saving…" : "Skip station"}
          </button>
        </footer>
      </section>
    </>
  );
}
