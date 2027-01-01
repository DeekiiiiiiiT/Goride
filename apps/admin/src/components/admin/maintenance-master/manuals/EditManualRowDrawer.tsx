import { useEffect, useState } from "react";
import type { MaintenanceServiceCategory } from "../../../../types/maintenance";
import { patchManualRow, type ManualRow } from "./manualsApi";
import { PdfPagePreview } from "./PdfPagePreview";
import { BTN_GLASS, BTN_MAIN, HEAD, LIcon, SOFT } from "./library/libraryUi";

/** Edit a number (docs/stitch/manuals-library-check-dominion, screen 7): one interval row, in a side panel. */

const INPUT =
  "h-12 w-full rounded-2xl border border-[#e3dfff] bg-[#ffffff] px-4 text-center text-[18px] font-bold tabular-nums text-[#1a1837] shadow-sm focus:border-[#c9bfff] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/25 disabled:bg-[#f6f2ff] disabled:text-[#797588]";

/** An on/off switch for a yes/no field. */
function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`relative h-8 w-14 shrink-0 rounded-full transition ${on ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf]" : "bg-[#e3dfff]"}`}
      onClick={() => onChange(!on)}
    >
      <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#ffffff] shadow transition-all ${on ? "left-7" : "left-1"}`} />
    </button>
  );
}

function str(n: number | null | undefined): string {
  return n == null ? "" : String(n);
}
function num(s: string): number | null {
  return s.trim() === "" ? null : Number(s);
}

type Props = {
  open: boolean;
  token: string;
  manualId: string;
  manualTitle: string;
  row: ManualRow | null;
  categories: MaintenanceServiceCategory[];
  canApprove: boolean;
  onClose: () => void;
  /** Saved; `approve` = the owner pressed "Save and approve". */
  onSaved: (rowId: string, approve: boolean) => void;
};

export function EditManualRowDrawer({ open, token, manualId, manualTitle, row, categories, canApprove, onClose, onSaved }: Props) {
  const [componentId, setComponentId] = useState("");
  const [km, setKm] = useState("");
  const [months, setMonths] = useState("");
  const [rangeOn, setRangeOn] = useState(false);
  const [kmMax, setKmMax] = useState("");
  const [monthsMax, setMonthsMax] = useState("");
  const [firstOn, setFirstOn] = useState(false);
  const [firstKm, setFirstKm] = useState("");
  const [firstMonths, setFirstMonths] = useState("");
  const [oneFigure, setOneFigure] = useState(false);
  const [sKm, setSKm] = useState("");
  const [sMonths, setSMonths] = useState("");
  const [page, setPage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !row) return;
    setComponentId(row.component_id ?? "");
    setKm(str(row.interval_km));
    setMonths(str(row.interval_months));
    setRangeOn(row.interval_km_max != null || row.interval_months_max != null);
    setKmMax(str(row.interval_km_max));
    setMonthsMax(str(row.interval_months_max));
    setFirstOn(row.first_interval_km != null || row.first_interval_months != null);
    setFirstKm(str(row.first_interval_km));
    setFirstMonths(str(row.first_interval_months));
    setOneFigure(Boolean(row.severe_same_as_normal));
    setSKm(str(row.severe_interval_km));
    setSMonths(str(row.severe_interval_months));
    setPage(str(row.evidence_page));
    setError("");
  }, [open, row]);

  if (!open || !row) return null;

  const save = async (approve: boolean) => {
    if (!componentId) {
      setError("Choose which part this is.");
      return;
    }
    if (km === "" && months === "") {
      setError("Fill in the km or the months.");
      return;
    }
    if (!oneFigure && sKm === "" && sMonths === "") {
      setError("Fill in the harder-driving numbers, or tick 'The manual gives one figure'.");
      return;
    }
    if (rangeOn && ((kmMax !== "" && !(Number(kmMax) > Number(km || Infinity))) || (monthsMax !== "" && !(Number(monthsMax) > Number(months || Infinity))))) {
      setError("The later figure of a range must be bigger than the first one.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await patchManualRow(token, row.id, {
        component_id: componentId,
        interval_km: num(km),
        interval_months: num(months),
        interval_km_max: rangeOn ? num(kmMax) : null,
        interval_months_max: rangeOn ? num(monthsMax) : null,
        first_interval_km: firstOn ? num(firstKm) : null,
        first_interval_months: firstOn ? num(firstMonths) : null,
        severe_same_as_normal: oneFigure,
        severe_interval_km: oneFigure ? null : num(sKm),
        severe_interval_months: oneFigure ? null : num(sMonths),
        evidence_page: num(page),
      });
      onSaved(row.id, approve);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "That row could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const partName = categories.find((c) => c.id === componentId)?.name ?? row.part_name ?? row.task_name ?? "This row";

  return (
    <>
      <button type="button" className="fixed inset-0 z-40 bg-[#1a1837]/40 backdrop-blur-sm" aria-label="Close" onClick={onClose} />
      <aside
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col overflow-hidden rounded-l-[28px] bg-gradient-to-b from-[#ffffff] to-[#faf8ff] text-[#1a1837] shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)]"
        data-testid="mm-edit-manual-row"
      >
        <div className="h-1.5 bg-gradient-to-r from-[#6d4aff] via-[#a855f7] to-[#ff7a59]" />
        <header className="flex items-start justify-between px-7 pb-4 pt-6">
          <div>
            <h2 className={`${HEAD} text-[32px] font-extrabold leading-tight`}>{partName}</h2>
            <p className={`text-[14px] ${SOFT}`}>
              {manualTitle} · page {row.evidence_page ?? "—"}
              {row.task_name && row.task_name !== partName ? ` · As printed: ${row.task_name}` : ""}
            </p>
          </div>
          <button type="button" className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f6f2ff] hover:bg-[#ede9fe]" aria-label="Close" onClick={onClose}>
            <LIcon name="close" className="text-[20px]" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-7 pb-6">
          {error ? (
            <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]" role="alert">
              {error}
            </p>
          ) : null}
          {row.draft_note ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">
              <LIcon name="info" className="text-[18px]" />
              {row.draft_note}
            </p>
          ) : null}

          {row.evidence_page ? (
            <div className="overflow-hidden rounded-2xl bg-[#ffffff] p-3 shadow-[0_12px_24px_-14px_rgba(29,27,58,0.35)]">
              <PdfPagePreview token={token} manualId={manualId} page={row.evidence_page} width={460} zoomable={false} />
            </div>
          ) : null}

          <label className="block">
            <span className="text-[15px] font-bold">Which part is this?</span>
            <select
              className="mt-2 h-12 w-full rounded-2xl border border-[#e3dfff] bg-[#ffffff] px-4 text-[15px] font-semibold shadow-sm focus:border-[#c9bfff] focus:outline-none"
              value={componentId}
              onChange={(e) => setComponentId(e.target.value)}
            >
              <option value="">Choose a part</option>
              {categories
                .filter((c) => c.kind === "component")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>

          <div className="rounded-3xl bg-[#ffffff]/80 p-5 shadow-sm">
            <p className={`${HEAD} text-[17px] font-bold`}>Normal driving</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[15px]">
              Every
              <input className={`${INPUT} w-32`} type="number" value={km} onChange={(e) => setKm(e.target.value)} aria-label="Normal km" />
              km or
              <input className={`${INPUT} w-20`} type="number" value={months} onChange={(e) => setMonths(e.target.value)} aria-label="Normal months" />
              months
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#ede9fe] pt-4">
              <span className="text-[14px] font-semibold">The manual gives a range</span>
              <Switch on={rangeOn} onChange={setRangeOn} label="The manual gives a range" />
            </div>
            {rangeOn ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#f6f2ff] p-3 text-[15px]">
                Up to
                <input className={`${INPUT} w-32`} type="number" value={kmMax} onChange={(e) => setKmMax(e.target.value)} aria-label="Latest km" />
                km or
                <input className={`${INPUT} w-20`} type="number" value={monthsMax} onChange={(e) => setMonthsMax(e.target.value)} aria-label="Latest months" />
                months
              </div>
            ) : null}
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#ede9fe] pt-4">
              <span className="text-[14px] font-semibold">Different first time</span>
              <Switch on={firstOn} onChange={setFirstOn} label="Different first time" />
            </div>
            {firstOn ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#f6f2ff] p-3 text-[15px]">
                First at
                <input className={`${INPUT} w-32`} type="number" value={firstKm} onChange={(e) => setFirstKm(e.target.value)} aria-label="First km" />
                km or
                <input className={`${INPUT} w-20`} type="number" value={firstMonths} onChange={(e) => setFirstMonths(e.target.value)} aria-label="First months" />
                months
              </div>
            ) : null}
          </div>

          <div className="rounded-3xl bg-[#ffffff]/80 p-5 shadow-sm">
            <p className={`${HEAD} text-[17px] font-bold`}>Harder driving (taxis, heavy traffic)</p>
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">The manual gives one figure</span>
              <Switch on={oneFigure} onChange={setOneFigure} label="The manual gives one figure" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[15px]">
              Every
              <input
                className={`${INPUT} w-32`}
                type="number"
                value={oneFigure ? km : sKm}
                disabled={oneFigure}
                onChange={(e) => setSKm(e.target.value)}
                aria-label="Harder driving km"
              />
              km or
              <input
                className={`${INPUT} w-20`}
                type="number"
                value={oneFigure ? months : sMonths}
                disabled={oneFigure}
                onChange={(e) => setSMonths(e.target.value)}
                aria-label="Harder driving months"
              />
              months
            </div>
            {oneFigure ? <p className={`mt-2 text-[13px] ${SOFT}`}>Same as normal.</p> : null}
          </div>

          <label className="block">
            <span className="text-[15px] font-bold">Page</span>
            <input className={`${INPUT} mt-2 w-32`} type="number" min={1} value={page} onChange={(e) => setPage(e.target.value)} aria-label="Page" />
          </label>
          <p className={`flex items-center gap-2 text-[13px] ${SOFT}`}>
            <LIcon name="schedule" className="text-[18px]" />
            Due is whichever comes first.
          </p>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-[#ede9fe] bg-[#ffffff]/90 px-7 py-4">
          <button type="button" className={BTN_GLASS} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <div className="flex gap-2">
            <button type="button" className={BTN_GLASS} onClick={() => void save(false)} disabled={busy}>
              Save
            </button>
            {canApprove ? (
              <button type="button" className={BTN_MAIN} onClick={() => void save(true)} disabled={busy}>
                <LIcon name="check" className="text-[18px]" />
                Save and approve
              </button>
            ) : null}
          </div>
        </footer>
      </aside>
    </>
  );
}
