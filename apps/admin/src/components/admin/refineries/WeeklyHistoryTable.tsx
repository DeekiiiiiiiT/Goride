// Refineries › Weekly history (plan §5.6): year, Export CSV, and each price's versions.
// Desktop/tablet: a table (tap a price for its versions). Phone: one row per week (tap for the week's prices).
import { forwardRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { refineriesApi, type History, type HistoryRow } from "./refineriesApi";
import { formatWeek } from "./refineryFormat";
import { VersionsSheet, WeekSheet } from "./RefinerySheets";

const PAGE = 52;

function csvCell(v: string) {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export const WeeklyHistoryTable = forwardRef<HTMLElement, {
  slug: string;
  history: History;
  year: number | null;
  onYear: (year: number | null) => void;
  onPage: (page: number) => void;
  onToast: (text: string) => void;
}>(function WeeklyHistoryTable({ slug, history, year, onYear, onPage, onToast }, ref) {
  const [week, setWeek] = useState<HistoryRow | null>(null);
  const [cell, setCell] = useState<{ week: string; code: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const pages = Math.max(1, Math.ceil((history.total || 0) / PAGE));
  const labelOf = (code: string) => history.products.find((p) => p.code === code)?.label ?? code;
  const cols = history.products;

  async function exportCsv() {
    setExporting(true);
    try {
      const all = await refineriesApi.history(slug, year, 0);
      const header = ["Week", ...all.products.map((p) => p.label), "Source"];
      const units = ["", ...all.products.map((p) => p.unit || "unit not set"), ""];
      const lines = [header.map(csvCell).join(","), units.map(csvCell).join(",")];
      for (const row of all.rows) {
        lines.push([row.week.slice(0, 10), ...all.products.map((p) => (row.cells[p.code] ? Number(row.cells[p.code].price).toFixed(4) : "")), row.source].map(csvCell).join(","));
      }
      const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}-prices${year ? `-${year}` : ""}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      onToast("Couldn't export. Try again.");
    } finally {
      setExporting(false);
    }
  }

  const from = history.total === 0 ? 0 : (history.page - 1) * PAGE + 1;
  const to = Math.min(history.page * PAGE, history.total);

  return (
    <section ref={ref} tabIndex={-1} className="fd-card fd-panel outline-none" aria-label="Weekly history">
      <div className="rf-head">
        <h2>Weekly history</h2>
        <div className="flex items-center gap-2">
          <label className="fd-pillselect" data-on={year ? true : undefined}>
            <span>{year ?? "All years"}</span>
            <select aria-label="Year" value={year ?? ""} onChange={(e) => onYear(e.target.value ? Number(e.target.value) : null)}>
              <option value="">All years</option>
              {history.years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="fd-btn fd-btn-ghost !min-h-[44px] max-md:hidden" onClick={() => void exportCsv()} disabled={exporting || history.total === 0}>
            <Download size={18} aria-hidden /> {exporting ? "Exporting…" : "Export CSV"}
          </button>
        </div>
      </div>

      {history.rows.length === 0 ? (
        <p className="fd-muted">No weeks on file{year ? ` for ${year}` : ""}.</p>
      ) : (
        <>
          <div className="overflow-x-auto max-md:hidden">
            <table className="rf-table">
              <thead>
                <tr>
                  <th scope="col">Week</th>
                  {cols.map((p) => (
                    <th key={p.code} scope="col">
                      {p.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.rows.map((row) => (
                  <tr key={row.week}>
                    <td>{formatWeek(row.week, false)}</td>
                    {cols.map((p) => {
                      const c = row.cells[p.code];
                      return (
                        <td key={p.code}>
                          {c ? (
                            <button type="button" aria-label={`${p.label}, week of ${formatWeek(row.week)}: J$${Number(c.price).toFixed(2)}${c.revised ? ", revised" : ""}. Show versions`} onClick={() => setCell({ week: row.week.slice(0, 10), code: p.code })}>
                              J${Number(c.price).toFixed(2)}
                              {c.revised ? <span className="rf-rev-dot" aria-hidden /> : null}
                            </button>
                          ) : (
                            <span className="fd-muted px-2">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="rf-list md:hidden">
            {history.rows.map((row) => (
              <li key={row.week}>
                <button type="button" className="rf-row-btn" onClick={() => setWeek(row)}>
                  <span className="flex-1 font-semibold">{formatWeek(row.week, false)}</span>
                  {Object.values(row.cells).some((c) => c.revised) ? <span className="rf-revised">Revised</span> : null}
                  <ChevronRight size={18} className="fd-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm fd-muted">
            <span>
              {from}–{to} of {history.total.toLocaleString("en-US")} weeks
            </span>
            {pages > 1 ? (
              <div className="rf-pager">
                <button type="button" aria-label="Newer weeks" disabled={history.page <= 1} onClick={() => onPage(history.page - 1)}>
                  <ChevronLeft size={18} />
                </button>
                <span className="px-2 font-semibold text-[var(--fd-text)]">
                  Page {history.page} of {pages}
                </span>
                <button type="button" aria-label="Older weeks" disabled={history.page >= pages} onClick={() => onPage(history.page + 1)}>
                  <ChevronRight size={18} />
                </button>
              </div>
            ) : null}
          </div>
          <button type="button" className="fd-btn fd-btn-ghost w-full mt-3 md:hidden" onClick={() => void exportCsv()} disabled={exporting}>
            <Download size={18} aria-hidden /> {exporting ? "Exporting…" : "Export CSV"}
          </button>
        </>
      )}

      {week ? (
        <WeekSheet
          week={week.week}
          cells={week.cells}
          products={cols}
          onClose={() => setWeek(null)}
          onVersions={(code) => {
            setCell({ week: week.week.slice(0, 10), code });
            setWeek(null);
          }}
        />
      ) : null}
      {cell ? <VersionsSheet slug={slug} code={cell.code} label={labelOf(cell.code)} week={cell.week} onClose={() => setCell(null)} /> : null}
    </section>
  );
});
