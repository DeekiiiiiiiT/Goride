// Stitch: Add parts screen 24 (Bulk upload: undo import dialog).
import { Btn, Chip, Dialog } from "../kit/pdbKit";

export function ImportUndoDialog({
  open,
  areaName,
  fileName,
  fileDateLabel,
  partsCount,
  fitsCount,
  previousBatchCode,
  errorMessage,
  onCancel,
  onConfirm,
  confirming,
}: {
  open: boolean;
  areaName: string;
  fileName?: string;
  fileDateLabel?: string;
  partsCount?: number;
  fitsCount?: number;
  previousBatchCode?: string | null;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
  confirming?: boolean;
}) {
  if (!open) return null;
  const parts = partsCount ?? 0;
  const fits = fitsCount ?? 0;
  const chipLabel = [fileName ?? "Import file", fileDateLabel].filter(Boolean).join(" · ");

  return (
    <Dialog
      title={`Undo this ${areaName} import?`}
      onClose={onCancel}
      busy={confirming}
      width={480}
      testId="import-undo-dialog"
      footer={
        <>
          <Btn onClick={onCancel} disabled={confirming}>
            Keep it
          </Btn>
          <Btn kind="dangerSolid" icon="undo" busy={confirming} onClick={onConfirm}>
            {confirming ? "Undoing…" : "Undo import"}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[15px] text-[var(--pdb-muted)]">
        {chipLabel ? (
          <div>
            <Chip icon="description">{chipLabel}</Chip>
          </div>
        ) : null}
        <p>
          {parts} parts and {fits} fits will be removed. Parts used in service logs are kept.
        </p>
        {previousBatchCode ? <p>Car matches go back to how they were after import {previousBatchCode}.</p> : null}
        {errorMessage ? (
          <p role="alert" className="rounded-[16px] bg-[var(--pdb-danger-bg)] p-3 font-semibold text-[var(--pdb-danger)]">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
