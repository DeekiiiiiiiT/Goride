import { useState } from "react";
import { ArchiveRestore } from "lucide-react";
import { Popup, ReasonField } from "../look/Popup";
import type { TaxonomyTable } from "./categoriesFormat";

export function RestoreDialog({
  label,
  table,
  parentLabel,
  busy,
  error,
  onClose,
  onRestore,
}: {
  label: string;
  table: TaxonomyTable;
  parentLabel: string | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onRestore: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Popup
      title={`Restore ${label}?`}
      kind={table}
      busy={busy}
      onClose={onClose}
      footer={parentLabel ? <button type="button" className="pm-btn pm-btn-main" onClick={onClose}>OK</button> : (
        <>
          <button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="pm-btn pm-btn-main" disabled={busy || reason.trim().length < 10} onClick={() => onRestore(reason.trim())}>
            <ArchiveRestore size={18} aria-hidden="true" />{busy ? "Restoring…" : "Restore"}
          </button>
        </>
      )}
    >
      {parentLabel ? <p>It sits inside “{parentLabel}”, which is retired. Restore that first.</p> : <ReasonField value={reason} onChange={setReason} />}
      {error && <p className="pm-error" role="alert">{error}</p>}
    </Popup>
  );
}
