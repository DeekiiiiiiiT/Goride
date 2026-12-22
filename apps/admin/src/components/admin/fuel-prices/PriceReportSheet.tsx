// Prices → one price report (plan §5.5). Desktop screen 19 "Price report split view", phone "Price report full screen".
// Pump photo, fix the grade or the price per litre, Approve / Reject. No amount and no litres, ever.
import { useEffect, useState } from "react";
import { ArrowLeft, Camera, Info, X } from "lucide-react";
import { gradeLabel } from "../fuel-kit/FuelKit";
import { REAL_GRADES, REASON_TIPS, dayTime, decide, fixPrice, jmd, reasonWord, reporterName, setGrade, type ReviewRow } from "./pricesApi";

export function PriceReportSheet({
  row,
  canCheck,
  onClose,
  onDone,
  onOpenStation,
}: {
  row: ReviewRow;
  canCheck: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  onOpenStation: (placeId: string) => void;
}) {
  const [grade, setGradeDraft] = useState(row.grade === "unknown" ? "" : row.grade);
  const [price, setPrice] = useState(Number(row.price_per_litre).toFixed(2));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const [photoOk, setPhotoOk] = useState(true);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, busy]);

  const gradeChanged = grade !== "" && grade !== row.grade;
  const typed = Number(price);
  const priceValid = price.trim() !== "" && Number.isFinite(typed) && typed > 0 && typed < 1000;
  const priceChanged = priceValid && Math.abs(typed - Number(row.price_per_litre)) >= 0.005;
  const needsGrade = row.grade === "unknown" || gradeChanged;
  const name = row.place_name ?? "No station";

  async function run(what: "approve" | "reject" | "fix" | "grade") {
    setBusy(what);
    setError(null);
    try {
      if (what === "grade") {
        await setGrade(row, grade);
        onDone("Grade set. The report was checked again.");
      } else if (what === "fix") {
        await fixPrice(row, Math.round(typed * 100) / 100);
        onDone("Price fixed and approved.");
      } else {
        await decide(row, what);
        onDone(what === "approve" ? "Approved." : "Rejected.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setBusy(null);
    }
  }

  const stats = [
    { label: "Price per litre", value: jmd(row.price_per_litre) },
    { label: "Benchmark", value: jmd(row.benchmark) },
    { label: "Last published", value: jmd(row.last_published) },
  ];

  return (
    <>
      <div className="fd-overlay" onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-full pr-sheet" role="dialog" aria-modal="true" aria-labelledby="pr-report-title">
        <div className="fd-sheet-head md:hidden">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg" aria-label="Back" onClick={onClose} disabled={!!busy}>
            <ArrowLeft size={22} />
          </button>
          <p className="fd-heading flex-1 text-center text-xl font-bold">Price report</p>
          <span className="w-12" aria-hidden />
        </div>

        <div className="pr-sheet-body">
          <div className="pr-sheet-top">
            <div className="flex-1 min-w-0">
              <h2 id="pr-report-title" className="pr-title">
                {name}
              </h2>
              <p className="mt-1 fd-muted">
                {gradeLabel(row.grade)} · {dayTime(row.reported_at)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 md:hidden">
                {row.reasons.map((c) => (
                  <ReasonChip key={c} code={c} row={row} open={tip === c} onTip={() => setTip(tip === c ? null : c)} />
                ))}
              </div>
            </div>
            <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Close" onClick={onClose} disabled={!!busy}>
              <X size={20} />
            </button>
          </div>

          <div className="pr-photo">
            {row.photo && photoOk ? (
              <img src={row.photo} alt={`Pump photo at ${name}`} onError={() => setPhotoOk(false)} />
            ) : (
              <span className="flex flex-col items-center gap-2 fd-muted">
                <Camera size={40} aria-hidden />
                <span className="text-sm font-semibold">No pump photo</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            {stats.map((s) => (
              <div key={s.label} className="pr-stat">
                <span className="block text-sm fd-muted">{s.label}</span>
                <span className="block fd-num text-[19px] md:text-[24px] font-bold tabular-nums">{s.value}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 max-md:hidden">
            {row.reasons.map((c) => (
              <ReasonChip key={c} code={c} row={row} open={tip === c} onTip={() => setTip(tip === c ? null : c)} />
            ))}
          </div>
          {tip && REASON_TIPS[tip === "MAD_OUTLIER" ? "UNUSUAL_FOR_STATION" : tip === "UNKNOWN_GRADE" ? "GRADE_UNKNOWN" : tip] ? (
            <p className="fd-note" data-tone="info" role="note">
              {REASON_TIPS[tip === "MAD_OUTLIER" ? "UNUSUAL_FOR_STATION" : tip === "UNKNOWN_GRADE" ? "GRADE_UNKNOWN" : tip]}
            </p>
          ) : null}

          <div className="pr-fields">
            <label className="block">
              <span className="pr-label">Grade</span>
              <select value={grade} onChange={(e) => setGradeDraft(e.target.value)} disabled={!canCheck || !!busy} className="pr-input">
                {row.grade === "unknown" ? <option value="">Pick a grade</option> : null}
                {REAL_GRADES.map((g) => (
                  <option key={g.v} value={g.v}>
                    {g.l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="pr-label">Price per litre</span>
              <span className="pr-money">
                <span aria-hidden>J$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  disabled={!canCheck || !!busy || needsGrade}
                  aria-invalid={!priceValid || undefined}
                  aria-describedby={!priceValid ? "pr-price-error" : undefined}
                  className="pr-input"
                />
              </span>
              {!priceValid ? (
                <span id="pr-price-error" className="mt-1 block text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
                  Enter a price per litre.
                </span>
              ) : null}
            </label>
            <div className="pr-reporter md:col-span-2">
              <div className="flex-1 min-w-0">
                <span className="pr-label max-md:hidden">Reporter</span>
                <span className="block text-[18px] font-semibold">{reporterName(row.source, row.reporter_code)}</span>
              </div>
              <span className="text-sm fd-muted tabular-nums">
                {row.trust != null ? `trust ${Number(row.trust).toFixed(2)}` : "trust —"}
                {row.reporter_reports != null ? ` · ${row.reporter_reports} reports` : ""}
              </span>
            </div>
          </div>

          {needsGrade && canCheck ? <p className="fd-note" data-tone="warning">Set the grade first. The report is then checked again.</p> : null}
          {error ? (
            <p role="alert" className="fd-note" data-tone="danger">
              {error}
            </p>
          ) : null}
          {row.place_id ? (
            <button type="button" className="fd-btn fd-btn-ghost w-full" onClick={() => onOpenStation(row.place_id!)} disabled={!!busy}>
              Open station
            </button>
          ) : null}
        </div>

        {canCheck ? (
          <footer className="pr-foot">
            {needsGrade ? (
              <button type="button" className="fd-btn fd-btn-primary pr-main" onClick={() => void run("grade")} disabled={!grade || !!busy}>
                {busy === "grade" ? "Saving…" : "Set grade"}
              </button>
            ) : (
              <>
                <button type="button" className="fd-btn fd-btn-primary pr-main" onClick={() => void run("approve")} disabled={!!busy || priceChanged}>
                  {busy === "approve" ? "Saving…" : "Approve"}
                </button>
                <button type="button" className="fd-btn fd-btn-ghost pr-fix" onClick={() => void run("fix")} disabled={!!busy || !priceChanged}>
                  {busy === "fix" ? "Saving…" : "Fix and approve"}
                </button>
              </>
            )}
            <button type="button" className="fd-btn fd-btn-danger pr-reject" onClick={() => void run("reject")} disabled={!!busy}>
              {busy === "reject" ? "Saving…" : "Reject"}
            </button>
          </footer>
        ) : null}
      </section>
    </>
  );
}

function ReasonChip({ code, row, open, onTip }: { code: string; row: ReviewRow; open: boolean; onTip: () => void }) {
  return (
    <button type="button" className="pr-reason pr-reason-btn" data-reason={code} aria-expanded={open} onClick={onTip}>
      {reasonWord(code, row)} <Info size={15} aria-hidden />
    </button>
  );
}
