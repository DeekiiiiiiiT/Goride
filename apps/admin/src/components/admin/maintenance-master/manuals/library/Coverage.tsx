import type { BuildPeriod } from "../manualsApi";
import { monthIndex, periodLabel, type CoverSegment } from "./libraryModel";
import { SOFT, STATE_COLOUR } from "./libraryUi";

function nowIndex(): number {
  const d = new Date();
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function months(p: BuildPeriod): number {
  const start = monthIndex(p.from_year ?? 0, p.from_month, false);
  const end = p.to_year ? monthIndex(p.to_year, p.to_month, true) : nowIndex();
  return Math.max(1, end - start + 1);
}

function shortYears(p: BuildPeriod): string {
  if (!p.from_year) return "";
  const a = String(p.from_year);
  if (!p.to_year) return `${a}–now`;
  if (p.to_year === p.from_year) return a;
  return `${a}–${String(p.to_year).slice(2)}`;
}

const STATE_WORD: Record<string, string> = { checked: "Checked", waiting: "Waiting for you", reading: "Reading", none: "No document yet" };

function segStyle(state: string) {
  const c = STATE_COLOUR[state] ?? STATE_COLOUR.none;
  return state === "none"
    ? { backgroundImage: `repeating-linear-gradient(135deg, ${c}66 0 6px, transparent 6px 12px)`, border: `1px dashed ${c}` }
    : { backgroundColor: c };
}

export type StatusPick = "all" | "checked" | "reading" | "waiting" | "none";

/**
 * The colour key for the document states, shown on the model page. Given `onPick`, each state is a tab (with its
 * count) that shows only the documents in that state; "No document yet" shows only the build years with no book.
 */
export function CoverageLegend({ pick, counts, onPick }: { pick?: StatusPick; counts?: Record<StatusPick, number>; onPick?: (p: StatusPick) => void } = {}) {
  if (onPick) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Status" data-testid="mlib-status-tabs">
        {(["all", "checked", "reading", "waiting", "none"] as const).map((k) => {
          const on = k === (pick ?? "all");
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={on}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold ${
                on ? "border-[#6d4aff] bg-[#6d4aff] text-[#ffffff]" : "border-[#e4e1ee] bg-[#ffffff] text-[#484556] hover:border-[#c4b5fd]"
              }`}
              onClick={() => onPick(k)}
            >
              {k === "all" ? null : <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STATE_COLOUR[k] }} />}
              {k === "all" ? "All" : STATE_WORD[k]}
              <span className={`text-[12px] font-bold ${on ? "text-[#ffffff]/90" : "text-[#7a7689]"}`}>{counts?.[k] ?? 0}</span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap items-center justify-end gap-4 text-[12px] font-semibold ${SOFT}`} data-testid="mlib-coverage-legend">
      {(["checked", "reading", "waiting", "none"] as const).map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STATE_COLOUR[k] }} />
          {STATE_WORD[k]}
        </span>
      ))}
    </div>
  );
}

/** The thin ribbon on a model card: one part per build period piece, coloured by what covers it. */
export function CoverageBar({ segments }: { segments: CoverSegment[] }) {
  if (!segments.length) return null;
  return (
    <div className="w-full" aria-label="Which build years have a document">
      <div className="flex h-2 w-full gap-1 overflow-hidden">
        {segments.map((s, i) => (
          <span
            key={i}
            className={`h-full rounded-full ${s.state === "reading" ? "animate-pulse" : ""}`}
            style={{ flexGrow: months(s.period), ...segStyle(s.state) }}
            title={`${periodLabel(s.period, true)} · ${STATE_WORD[s.state]}`}
          />
        ))}
      </div>
      <div className="mt-1 flex w-full gap-1">
        {segments.map((s, i) => (
          <span key={i} className={`truncate text-[11px] font-semibold ${SOFT}`} style={{ flexGrow: months(s.period), flexBasis: 0 }}>
            {shortYears(s.period)}
          </span>
        ))}
      </div>
    </div>
  );
}
