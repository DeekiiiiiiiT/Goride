import type { BuildPeriod } from "../manualsApi";
import { monthIndex, periodLabel, type CoverSegment } from "./libraryModel";
import { BTN_GLASS, GLASS, HEAD, LIcon, SOFT, STATE_COLOUR } from "./libraryUi";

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

/** The model page's panel: a thick ribbon with each part labelled, and an upload button on the empty parts. */
export function CoveragePanel({
  segments,
  canEdit,
  onAdd,
}: {
  segments: CoverSegment[];
  canEdit: boolean;
  onAdd: () => void;
}) {
  if (!segments.length) return null;
  return (
    <section className={`${GLASS} p-6 lg:p-8`} data-testid="mlib-coverage">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className={`${HEAD} text-[22px] font-bold`}>Which build years have a document</h3>
          <p className={`mt-1 text-[13px] ${SOFT}`}>From your catalogue&apos;s build periods for this model.</p>
        </div>
        <div className={`flex flex-wrap items-center gap-4 text-[12px] font-semibold ${SOFT}`}>
          {(["checked", "reading", "waiting", "none"] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STATE_COLOUR[k] }} />
              {STATE_WORD[k]}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-6 flex w-full gap-2">
        {segments.map((s, i) => {
          const docText = s.docs.length === 1 ? s.docs[0].title : s.docs.length ? `${s.docs.length} documents` : "No document yet";
          const solid = s.state !== "none";
          return (
            <div
              key={i}
              className={`flex min-h-[72px] min-w-0 flex-col justify-center rounded-2xl px-4 py-3 ${solid ? "text-[#ffffff] shadow-[0_10px_20px_-10px_rgba(29,27,58,0.35)]" : "text-[#484556]"}`}
              style={{ flexGrow: months(s.period), flexBasis: 0, ...segStyle(s.state), ...(solid ? {} : { backgroundColor: "#faf5ff" }) }}
            >
              <span className="flex items-center gap-1.5 text-[13px] font-bold">
                {s.state === "reading" ? <LIcon name="sync" className="animate-spin text-[15px] [animation-duration:4s]" /> : null}
                {s.state === "checked" ? <LIcon name="check_circle" className="text-[15px]" fill /> : null}
                {periodLabel(s.period, true)}
              </span>
              <span className="mt-0.5 truncate text-[12px] font-medium opacity-90">
                {docText}
                {s.docs.length ? ` · ${STATE_WORD[s.state].toLowerCase()}` : ""}
              </span>
              {!solid && canEdit ? (
                <button type="button" className={`${BTN_GLASS} mt-2 min-h-[36px] self-start px-3 py-1 text-[12px]`} onClick={onAdd}>
                  <LIcon name="add" className="text-[16px]" />
                  Add for these years
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
