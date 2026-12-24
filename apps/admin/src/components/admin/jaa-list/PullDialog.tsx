// "Get prices" with the saved JAA login (plan §17). Only opens for longer than the wait when a person has to decide.
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { answerHeld, type JaaPulled, type JaaUpload } from "./jaaApi";
import { plural } from "./jaaFormat";
import { Found } from "./UploadDialog";

export function PullDialog({
  busy,
  answer,
  refused,
  canSet,
  onClose,
  onAgain,
  onUpload,
  onSettings,
  onAnswered,
}: {
  busy: boolean;
  answer: JaaPulled | null;
  refused: boolean;
  canSet: boolean;
  onClose: () => void;
  onAgain: () => void;
  onUpload: () => void;
  onSettings: () => void;
  /** null: the person chose not to save. */
  onAnswered: (r: JaaUpload | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [saving, onClose]);

  const held = !busy && answer?.outcome === "held";
  const decide = async (save: boolean) => {
    setSaving(true);
    setError("");
    try {
      const r = await answerHeld(answer?.run ?? "", save);
      onAnswered(save ? r : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setSaving(false);
    }
  };

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={saving ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="jl-pull-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 id="jl-pull-title" className="flex-1 text-2xl font-extrabold">
            {busy ? "Getting prices" : held ? "Check these prices" : "Couldn't get prices"}
          </h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={saving}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-3">
          {busy ? (
            <p className="jl-note" role="status">
              Roam is signing in to JAA. This takes about 20 seconds, and carries on if you close this.
            </p>
          ) : (
            <p className="jl-note" role={held ? "status" : "alert"}>
              {answer?.message ?? "Couldn't get the prices. Nothing was changed."}
            </p>
          )}
          {held && answer?.result ? <Found r={answer.result} /> : null}
          {error ? (
            <p className="fx-err" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer className="fd-sheet-foot">
          {busy ? (
            <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose}>
              Close
            </button>
          ) : held ? (
            <>
              <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void decide(false)} disabled={saving}>
                Don't save
              </button>
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => void decide(true)} disabled={saving}>
                {saving ? "Saving…" : `Save ${plural(answer?.result?.prices ?? 0, "price")}`}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="fd-btn fd-btn-secondary" onClick={onUpload}>
                Upload a file
              </button>
              {refused ? (
                canSet ? (
                  <button type="button" className="fd-btn fd-btn-primary" onClick={onSettings}>
                    JAA settings
                  </button>
                ) : null
              ) : (
                <button type="button" className="fd-btn fd-btn-primary" onClick={onAgain}>
                  Try again
                </button>
              )}
            </>
          )}
        </footer>
      </section>
    </>
  );
}
