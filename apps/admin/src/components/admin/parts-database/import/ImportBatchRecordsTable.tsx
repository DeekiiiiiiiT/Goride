// Stitch: Add parts screen 21 (Bulk upload: done, sample of rows). Table on desktop, cards on phone.
// The "Import history" and "Undo this import" buttons live once, on the Done card above (were repeated here).
import { Chip } from "../kit/pdbKit";

function resultChip(excluded: boolean) {
  return excluded ? <Chip tone="warn">Left out</Chip> : <Chip tone="ok" icon="check">Added</Chip>;
}

export function ImportBatchRecordsTable({
  rows,
  fileName,
}: {
  rows: Array<Record<string, unknown>>;
  fileName?: string;
  batchCode?: string;
  shaPrefix?: string;
  onLedger?: () => void;
  onUndoIngestion?: () => void;
}) {
  const sample = rows.slice(0, 8).map((row) => {
    const raw = row.raw as Record<string, string> | undefined;
    const status = String(row.status ?? "");
    const issues = row.issues as Array<{ message?: string }> | undefined;
    const excluded = status === "error" || status === "duplicate";
    return {
      key: String(row.line_no),
      line: String(row.line_no),
      part: raw?.part_name ?? raw?.part_number ?? "—",
      vehicle: raw?.vehicle ?? "",
      oem: raw?.replaces_oem_number ?? "—",
      match: raw?.match_type ?? "—",
      type: raw?.part_type ?? "—",
      excluded,
      reason: excluded ? issues?.[0]?.message ?? (status === "duplicate" ? "Repeated row" : "Problem") : "",
    };
  });

  return (
    <section className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] md:p-6">
      <div className="flex flex-col gap-1">
        <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">Rows in this import</h3>
        <p className="text-[14px] text-[var(--pdb-muted)]">
          {fileName ? `The first rows from ${fileName}.` : "The first rows from your file."}
        </p>
      </div>

      {sample.length === 0 ? (
        <p className="rounded-[16px] bg-[var(--pdb-raised)] p-4 text-[14px] text-[var(--pdb-muted)]">No rows to show.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {sample.map((r) => (
              <li key={r.key} className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] text-[var(--pdb-muted)]">Row {r.line}</span>
                  {resultChip(r.excluded)}
                </div>
                <span className="text-[15px] font-semibold text-[var(--pdb-text)]">{r.part}</span>
                <span className="text-[14px] text-[var(--pdb-muted)]">
                  {[r.vehicle, r.type !== "—" ? r.type : null, r.match !== "—" ? r.match : null, r.oem !== "—" ? `Replaces ${r.oem}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {r.reason ? <span className="text-[14px] text-[var(--pdb-warn)]">{r.reason}</span> : null}
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-[16px] border border-[var(--pdb-border)] md:block">
            <table className="w-full text-left text-[14px]">
              <thead className="bg-[var(--pdb-raised)] font-semibold text-[var(--pdb-muted)]">
                <tr>
                  <th className="px-3 py-3">Row</th>
                  <th className="px-3 py-3">Part</th>
                  <th className="px-3 py-3">Replaces maker number</th>
                  <th className="px-3 py-3">Match type</th>
                  <th className="px-3 py-3">Part type</th>
                  <th className="px-3 py-3 text-right">Result</th>
                </tr>
              </thead>
              <tbody>
                {sample.map((r) => (
                  <tr key={r.key} className="border-t border-[var(--pdb-border)] text-[var(--pdb-text)]">
                    <td className="px-3 py-2.5">{r.line}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold">{r.part}</div>
                      {r.vehicle ? <div className="truncate text-[13px] text-[var(--pdb-muted)]">{r.vehicle}</div> : null}
                    </td>
                    <td className="px-3 py-2.5">{r.oem}</td>
                    <td className="px-3 py-2.5">{r.match}</td>
                    <td className="px-3 py-2.5">{r.type}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex flex-col items-end gap-1">
                        {resultChip(r.excluded)}
                        {r.reason ? <span className="text-[13px] text-[var(--pdb-muted)]">{r.reason}</span> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="text-[14px] text-[var(--pdb-muted)]">
        Showing {sample.length} of {rows.length} rows
      </p>
    </section>
  );
}
