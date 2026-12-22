// Refineries › Sync health (plan §5.6): is every week on file, how many were revised, and the recent runs.
import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Runs } from "./refineriesApi";
import { formatDuration, formatSynced, formatWeek } from "./refineryFormat";

const TRIGGER: Record<string, string> = { schedule: "Automatic", manual_entry: "Entered by hand", owner: "Sync now" };

export function SyncHealthCard({ runs, spanFrom, onRevisions }: { runs: Runs; spanFrom: string | null; onRevisions: () => void }) {
  const [showGaps, setShowGaps] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const since = spanFrom ? new Date(`${spanFrom.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : null;
  const ok = runs.gaps === 0;
  const shownRuns = showRuns ? runs.runs : runs.runs.slice(0, 3);

  return (
    <section className="fd-card fd-panel flex flex-col gap-4" aria-label="Sync health">
      <div className="rf-head !mb-0">
        <h2>Sync health</h2>
        {runs.syncedAt ? <span className="text-sm fd-muted">Last sync {formatSynced(runs.syncedAt)}</span> : null}
      </div>
      <div className="rf-health" data-tone={ok ? undefined : "warning"}>
        {ok ? <CheckCircle2 size={24} aria-hidden /> : <AlertTriangle size={24} aria-hidden />}
        <div className="flex-1 min-w-0">
          <p className="font-semibold">
            {ok ? (since ? `Every week since ${since} is on file` : "Every week is on file") : `${runs.gaps} ${runs.gaps === 1 ? "week is" : "weeks are"} missing`}
          </p>
          {runs.nextExpected ? <p className="text-sm opacity-80">Next week expected {formatWeek(runs.nextExpected)}</p> : null}
        </div>
        {runs.revisedWeeks > 0 ? (
          <button type="button" className="fd-btn fd-btn-ghost !min-h-[44px] !px-4 shrink-0" onClick={onRevisions}>
            {runs.revisedWeeks} {runs.revisedWeeks === 1 ? "revision" : "revisions"}
          </button>
        ) : null}
      </div>
      {!ok && runs.gapWeeks.length ? (
        <div>
          <button type="button" className="fd-btn fd-btn-secondary !min-h-[44px]" aria-expanded={showGaps} onClick={() => setShowGaps((v) => !v)}>
            {showGaps ? "Hide missing weeks" : "Show missing weeks"}
          </button>
          {showGaps ? <p className="mt-2 text-sm fd-muted">{runs.gapWeeks.map((w) => formatWeek(w)).join(" · ")}</p> : null}
        </div>
      ) : null}
      <div>
        <p className="fd-label mb-1">Recent runs</p>
        {runs.runs.length === 0 ? (
          <p className="fd-muted">No runs yet.</p>
        ) : (
          <ul className="rf-list">
            {shownRuns.map((run) => (
              <li key={run.at} className="text-sm">
                <span className="rf-run-dot" data-tone={run.error || run.result.includes("revised") ? "warning" : run.result === "No new week" ? "muted" : undefined} aria-hidden />
                <span className="flex-1 min-w-0">
                  <span className="font-semibold">{formatSynced(run.at)}</span>
                  <span className="fd-muted"> · {TRIGGER[run.trigger] ?? run.trigger}</span>
                </span>
                <span className={run.error ? "font-semibold text-[var(--fd-danger)]" : ""}>{run.error ? "Failed" : run.result}</span>
                <span className="fd-muted tabular-nums w-12 text-right">{formatDuration(run.seconds)}</span>
              </li>
            ))}
          </ul>
        )}
        {runs.runs.length > 3 ? (
          <button type="button" className="fd-btn fd-btn-secondary !min-h-[44px] mt-2" aria-expanded={showRuns} onClick={() => setShowRuns((v) => !v)}>
            {showRuns ? "Show fewer runs" : `Show all ${runs.runs.length} runs`}
          </button>
        ) : null}
      </div>
    </section>
  );
}
