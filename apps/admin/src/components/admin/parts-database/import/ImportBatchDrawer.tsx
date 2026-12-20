// Stitch: Add parts screen 23 (Bulk upload: import detail sheet).
import { useState } from "react";
import { Btn, Chip, CloseX, CouldNotLoad, PIcon, Sheet } from "../kit/pdbKit";
import { materialIconForArea } from "./importAreaIcons";
import { ImportStates } from "./ImportStates";

type ChangesPayload = {
  parts: Array<Record<string, unknown>>;
  fits: Array<Record<string, unknown>>;
  leftOut: Array<Record<string, unknown>>;
};

function statusChip(status: string) {
  const s = status.toLowerCase();
  if (s === "imported") return <Chip tone="ok" icon="check">Imported</Chip>;
  if (s === "undone") return <Chip>Undone</Chip>;
  if (s === "failed") return <Chip tone="warn">Failed</Chip>;
  if (s === "checked") return <Chip tone="violet">Checked</Chip>;
  return status ? <Chip>{status}</Chip> : null;
}

export function ImportBatchDrawer({
  batch,
  areaName,
  iconKey,
  changes,
  changesError,
  onRetryChanges,
  undoBlocked,
  onClose,
  onDownloadFailed,
  onUndo,
  onConflictLink,
}: {
  batch: Record<string, unknown> | null;
  areaName?: string;
  iconKey?: string | null;
  changes?: ChangesPayload | null;
  changesError?: boolean;
  onRetryChanges?: () => void;
  undoBlocked?: { batchCode: string; conflictCount: number; reasons: Array<{ line?: number | null; reason?: string }> };
  onClose: () => void;
  onDownloadFailed?: () => void;
  onUndo?: () => void;
  onConflictLink?: (line: number) => void;
}) {
  const [fitsCollapsed, setFitsCollapsed] = useState(false);
  if (!batch) return null;
  const name = areaName ?? String(batch.area_name ?? "Area");
  const file = String(batch.file_name ?? "Import file");
  const code = String(batch.code ?? "");
  const promotedAt = batch.promoted_at ? new Date(String(batch.promoted_at)).toLocaleString() : null;
  const by = String(batch.promoted_by_name ?? batch.imported_by ?? "Staff");
  const status = String(batch.status ?? "");
  const leftOut = changes?.leftOut ?? [];
  const parts = changes?.parts ?? [];
  const fits = changes?.fits ?? [];
  const canUndo = batch.undo_open === true || batch.can_undo === true;

  const tiles: Array<[string, unknown]> = [
    ["Rows", batch.rows_total],
    ["Ready", batch.rows_valid],
    ["Ready, needs a label", batch.rows_labelled],
    ["Problems", batch.rows_error],
    ["Repeated rows", batch.rows_duplicate],
  ];

  return (
    <Sheet label="Import details" onClose={onClose} width={560} testId="import-batch-sheet">
      <div className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
              <PIcon name={materialIconForArea(iconKey, name)} className="text-[22px]" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="pdb-head break-words text-[20px] font-bold text-[var(--pdb-text)]">
                {name} · {file}
              </h2>
              <div>{statusChip(status)}</div>
            </div>
          </div>
          <CloseX onClick={onClose} />
        </div>
        <p className="text-[14px] text-[var(--pdb-muted)]">
          {[promotedAt ? `Imported ${promotedAt}` : null, `by ${by}`, code ? `Import ${code}` : null].filter(Boolean).join(" · ")}
        </p>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tiles.map(([label, val]) => (
            <div key={label} className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-solid)] p-3">
              <span className="text-[14px] text-[var(--pdb-muted)]">{label}</span>
              <span className="pdb-num text-[17px] text-[var(--pdb-text)]">{String(val ?? 0)}</span>
            </div>
          ))}
        </div>

        <section className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4">
          <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">What changed</h3>
          {changesError && onRetryChanges ? (
            <CouldNotLoad onRetry={onRetryChanges} />
          ) : !changes ? (
            <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-2">
              <div className="pdb-skel h-6 rounded-[12px]" />
              <div className="pdb-skel h-6 rounded-[12px]" />
              <div className="pdb-skel h-6 w-2/3 rounded-[12px]" />
            </div>
          ) : parts.length === 0 && fits.length === 0 && leftOut.length === 0 ? (
            <p className="text-[14px] text-[var(--pdb-muted)]">Nothing was added by this import.</p>
          ) : (
            <>
              {parts.length ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[15px] font-semibold text-[var(--pdb-text)]">{parts.length} parts created</p>
                  <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-[14px] text-[var(--pdb-muted)]">
                    {parts.map((p, i) => (
                      <li key={`${String(p.line_no)}-${i}`}>
                        {[`${String(p.brand ?? "")} ${String(p.part_number ?? "")}`.trim(), String(p.part_type ?? ""), String(p.vehicle ?? ""), p.position ? String(p.position) : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {fits.length ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[15px] font-semibold text-[var(--pdb-text)]">{fits.length} fits added</p>
                    <Btn kind="quiet" aria-expanded={!fitsCollapsed} onClick={() => setFitsCollapsed((v) => !v)}>
                      {fitsCollapsed ? "Show" : "Hide"}
                    </Btn>
                  </div>
                  {!fitsCollapsed ? (
                    <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-[14px] text-[var(--pdb-muted)]">
                      {fits.map((f, i) => (
                        <li key={`${String(f.vehicle)}-${i}`}>
                          {String(f.vehicle ?? "")} · {String(f.positions ?? "—")} ({String(f.count ?? 1)})
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {leftOut.length ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[15px] font-semibold text-[var(--pdb-warn)]">Left out ({leftOut.length} rows)</p>
                  <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-[14px] text-[var(--pdb-muted)]">
                    {leftOut.map((row, i) => (
                      <li key={`${String(row.line_no)}-${i}`}>
                        Row {String(row.line_no)} · {[String(row.part_number ?? ""), String(row.message ?? "")].filter(Boolean).join(" · ")}
                      </li>
                    ))}
                  </ul>
                  {onDownloadFailed ? (
                    <div>
                      <Btn icon="download" onClick={onDownloadFailed}>
                        Download problem rows ({leftOut.length})
                      </Btn>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </section>

        {undoBlocked ? (
          <ImportStates mode="undo-blocked" undoBlocked={undoBlocked} onConflictLink={onConflictLink} />
        ) : canUndo && onUndo ? (
          <section className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] p-4">
            <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-danger)]">Undo this import</h3>
            <p className="text-[14px] text-[var(--pdb-text)]">
              Removes the {String(batch.parts_created ?? 0)} parts and {String(batch.fits_created ?? 0)} fits this import added. Nothing older is touched.
            </p>
            <Btn kind="dangerSolid" icon="undo" onClick={onUndo}>
              Undo this import
            </Btn>
          </section>
        ) : null}
      </div>
    </Sheet>
  );
}
