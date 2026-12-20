// "Decide all open" (Stitch screen 30; phone: bottom sheet). Same rules as before: one decision + a note for every open
// match of the chosen type.
import { useState } from "react";
import { conflictTypeLabel } from "@roam/types/partMatchConflictCopy";
import { buildConflictBatchResolveItems, openConflictsForBatch } from "@roam/types/conflictBatchResolve";
import type { MatchConflictRow } from "../../../../services/partsAutoMatchApi";
import { Btn, Dialog, FIELD, Pill } from "../../parts-database/kit/pdbKit";

export function BatchResolveRulesModal({
  open,
  conflictType,
  rows,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  conflictType: string;
  rows: MatchConflictRow[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (action: "keep" | "remove", note: string) => void;
}) {
  const [action, setAction] = useState<"keep" | "remove">("keep");
  const [note, setNote] = useState("");
  if (!open) return null;

  const openRows = openConflictsForBatch(rows, conflictType);
  const typeLabel = conflictTypeLabel(conflictType);
  const preview = buildConflictBatchResolveItems(rows, conflictType, action, note);
  const canSubmit = preview.ok && !busy;

  return (
    <Dialog
      title="Decide all open"
      onClose={onClose}
      busy={busy}
      width={560}
      testId="decide-all-open"
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn kind="primary" busy={busy} disabled={!canSubmit} onClick={() => { if (preview.ok) onSubmit(action, note.trim()); }}>
            Apply to {openRows.length}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-[15px] text-[var(--pdb-muted)]">
          One decision for all <strong className="pdb-num text-[var(--pdb-text)]">{openRows.length}</strong> open “{typeLabel}” matches.
        </p>
        <div className="flex flex-wrap gap-2">
          <Pill on={action === "keep"} onClick={() => setAction("keep")} testId="batch-keep">
            Keep all
          </Pill>
          <Pill on={action === "remove"} onClick={() => setAction("remove")} testId="batch-remove">
            Remove all
          </Pill>
        </div>
        <label className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-text)]">Note (needed)</span>
          <textarea
            className={`${FIELD} resize-none py-3`}
            rows={3}
            placeholder="Why, for every match in this batch"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {!preview.ok && note.trim() ? <p className="text-[13px] text-[var(--pdb-danger)]">{preview.error}</p> : null}
      </div>
    </Dialog>
  );
}
