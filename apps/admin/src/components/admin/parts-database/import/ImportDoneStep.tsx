// Stitch: Add parts screen 21 (Bulk upload: done).
import { Btn, PIcon } from "../kit/pdbKit";
import type { ImportPromoteResult } from "./partsImportApi";

export { ImportBatchRecordsTable } from "./ImportBatchRecordsTable";

function Line({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-[var(--pdb-border)] py-3 first:border-t-0">
      <span className="flex flex-col">
        <span className="text-[15px] text-[var(--pdb-text)]">{label}</span>
        {hint ? <span className="text-[14px] text-[var(--pdb-muted)]">{hint}</span> : null}
      </span>
      <span className="pdb-num text-[17px] text-[var(--pdb-text)]">{value}</span>
    </li>
  );
}

export function ImportDoneStep({
  areaName,
  batchCode,
  fileName,
  refreshWarning,
  promoteResult,
  batch,
  onRefresh,
  onLedger,
  onDataQuality,
  onImportMore,
  onBackToAreas,
  onUndoIngestion,
  commitTime,
}: {
  areaName: string;
  batchCode: string;
  fileName?: string;
  templateVersion: number;
  refreshWarning: string | null;
  promoteResult?: ImportPromoteResult | null;
  batch?: Record<string, unknown>;
  onRefresh: () => void;
  onLedger: () => void;
  onDataQuality: () => void;
  onImportMore?: () => void;
  onBackToAreas?: () => void;
  onUndoIngestion?: () => void;
  shaPrefix: string;
  signedBy?: string;
  signedRole?: string;
  commitTime?: string;
}) {
  const partsCreated = promoteResult?.partsCreated ?? Number(batch?.parts_created ?? 0);
  const fitsCreated = promoteResult?.fitsCreated ?? Number(batch?.fits_created ?? 0);
  const partsUpdated = promoteResult?.partsUpdated ?? Number(batch?.parts_updated ?? 0);
  const matchesCreated = promoteResult?.matchesCreated;
  const matchesNeedChecking = promoteResult?.matchesNeedChecking;
  const rowsError = Number(batch?.rows_error ?? 0);
  const rowsDuplicate = Number(batch?.rows_duplicate ?? 0);
  const importedRows = Number(batch?.rows_valid ?? 0) + Number(batch?.rows_labelled ?? 0);
  const leftOut = rowsError + rowsDuplicate;
  const whenRaw = batch?.promoted_at ? String(batch.promoted_at) : commitTime;
  const when = whenRaw ? new Date(whenRaw).toLocaleString() : null;

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-5 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-5 shadow-[var(--pdb-shadow)] md:p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]">
            <PIcon name="check_circle" fill className="text-[30px]" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="pdb-head text-[24px] font-bold text-[var(--pdb-text)]">Import done</h1>
            <h2 className="text-[17px] font-semibold text-[var(--pdb-text)]">
              Imported {importedRows || partsCreated + fitsCreated} rows into {areaName}
            </h2>
            <p className="text-[14px] text-[var(--pdb-muted)]">
              {[fileName, batchCode ? `Import ${batchCode}` : null, when ? `saved ${when}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">What changed</h3>
          <ul className="flex flex-col">
            <Line label="Parts created" value={partsCreated} />
            <Line label="Fits added" value={fitsCreated} hint="A fit links a part to a car." />
            {matchesCreated != null ? (
              <Line label="Auto-matches made" value={matchesCreated} hint={`${matchesNeedChecking ?? 0} need checking`} />
            ) : null}
            <Line label="Parts updated" value={partsUpdated} />
            <Line label="Rows left out" value={leftOut} hint={`${rowsError} with problems · ${rowsDuplicate} repeated`} />
          </ul>
        </div>

        <p className="flex items-start gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-3 text-[14px] text-[var(--pdb-muted)]">
          <PIcon name="info" className="shrink-0 text-[18px] text-[var(--pdb-accent)]" />
          New parts show as Needs checking until you confirm them in Data quality.
        </p>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Btn kind="primary" onClick={onDataQuality}>
            Open Data quality
            <PIcon name="arrow_forward" className="text-[18px]" />
          </Btn>
          {onImportMore ? (
            <Btn icon="add" onClick={onImportMore}>
              Import more {areaName} parts
            </Btn>
          ) : null}
          {onBackToAreas ? <Btn onClick={onBackToAreas}>Back to areas</Btn> : null}
        </div>
      </section>

      {refreshWarning ? (
        <div role="status" className="flex flex-col gap-3 rounded-[24px] bg-[var(--pdb-warn-bg)] p-4 md:p-5">
          <p className="pdb-head text-[15px] font-bold text-[var(--pdb-warn)]">Find parts hasn&apos;t updated yet.</p>
          <p className="text-[14px] text-[var(--pdb-text)]">{refreshWarning}</p>
          <div>
            <Btn icon="refresh" onClick={onRefresh}>
              Refresh now
            </Btn>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Btn icon="history" onClick={onLedger}>
          See it in Import history
        </Btn>
        {onUndoIngestion ? (
          <Btn kind="danger" icon="undo" onClick={onUndoIngestion}>
            Undo this import
          </Btn>
        ) : null}
      </div>
    </div>
  );
}
