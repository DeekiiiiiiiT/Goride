// Stitch: Add parts screens 18 + 24 (Bulk upload: checking, could not read, no access, undo blocked, no imports yet).
import { Btn, PIcon } from "../kit/pdbKit";

const CARD = "flex flex-col gap-4 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-5 shadow-[var(--pdb-shadow)] md:p-6";

export function ImportStates({
  mode,
  areaName,
  partTypes,
  fileName,
  fileErrorDetail,
  checkProgress,
  undoBlocked,
  onRequestAccess,
  onViewJobs,
  onCancelCheck,
  onRetry,
  onChooseAnother,
  onStartImport,
  onConflictLink,
}: {
  mode: "empty" | "checking" | "no-access" | "file-failed" | "undo-blocked";
  areaName?: string;
  areaCode?: string;
  partTypes?: string[];
  fileName?: string;
  fileErrorDetail?: string;
  checkProgress?: { checked: number; total: number };
  undoBlocked?: {
    batchCode: string;
    conflictCount: number;
    reasons: Array<{ line?: number | null; reason?: string }>;
  };
  detail?: string;
  actorInitials?: string;
  actorRole?: string;
  onRequestAccess?: () => void;
  onViewJobs?: () => void;
  onCancelCheck?: () => void;
  onRetry?: () => void;
  onChooseAnother?: () => void;
  onStartImport?: () => void;
  onConflictLink?: (line: number) => void;
}) {
  const examples = partTypes?.length ? partTypes.slice(0, 3).join(", ") : "parts";

  if (mode === "no-access") {
    return (
      <div className={`${CARD} max-w-lg`}>
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]">
          <PIcon name="lock" className="text-[28px]" />
        </span>
        <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">You don&apos;t have import access</h2>
        <p className="text-[15px] text-[var(--pdb-muted)]">
          Only people with the Catalog editor role can import parts. Ask the owner to give it to you.
        </p>
        {onRequestAccess ? (
          <Btn kind="primary" onClick={onRequestAccess}>
            Ask the owner for access
          </Btn>
        ) : null}
      </div>
    );
  }

  if (mode === "checking") {
    const checked = checkProgress?.checked ?? 0;
    const total = checkProgress?.total ?? 0;
    const pct = total ? Math.min(100, Math.round((100 * checked) / total)) : 0;
    const label = fileName || "your file";
    return (
      <div className={CARD} aria-busy="true">
        <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">Checking {label}</h2>
        <p className="text-[15px] text-[var(--pdb-muted)]">
          {total
            ? `Checked ${checked.toLocaleString()} of ${total.toLocaleString()} rows (${pct}%)`
            : "Starting the check…"}
        </p>
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--pdb-raised)]"
          role="progressbar"
          aria-label="Check progress"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full rounded-full bg-[var(--pdb-primary)] transition-all" style={{ width: `${pct || 8}%` }} />
        </div>
        <p className="flex items-start gap-2 text-[14px] text-[var(--pdb-muted)]">
          <PIcon name="info" className="shrink-0 text-[18px] text-[var(--pdb-accent)]" />
          You can leave this page. The check keeps going.
        </p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          {onViewJobs ? <Btn onClick={onViewJobs}>See background jobs</Btn> : null}
          {onCancelCheck ? (
            <Btn kind="danger" onClick={onCancelCheck}>
              Cancel check
            </Btn>
          ) : null}
        </div>
      </div>
    );
  }

  if (mode === "file-failed") {
    return (
      <div role="alert" className={`${CARD} border-[var(--pdb-danger-border)]`}>
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]">
          <PIcon name="error" className="text-[28px]" />
        </span>
        <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">Couldn&apos;t read this file</h2>
        {fileName ? <p className="text-[14px] text-[var(--pdb-muted)]">File: {fileName}</p> : null}
        <div className="whitespace-pre-wrap rounded-[16px] bg-[var(--pdb-danger-bg)] p-4 text-[14px] text-[var(--pdb-text)]">
          {fileErrorDetail ?? "This isn't a CSV file (it looks like an Excel file). Save it as CSV and try again."}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          {onRetry ? <Btn onClick={onRetry}>Try again</Btn> : null}
          {onChooseAnother ? (
            <Btn kind="primary" onClick={onChooseAnother}>
              Choose another file
            </Btn>
          ) : null}
        </div>
      </div>
    );
  }

  if (mode === "undo-blocked" && undoBlocked) {
    const n = undoBlocked.conflictCount;
    return (
      <div role="alert" className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] p-5 text-[var(--pdb-text)]">
        <PIcon name="lock" className="text-[28px] text-[var(--pdb-danger)]" />
        <h2 className="pdb-head text-[18px] font-bold">Can&apos;t undo this import</h2>
        <p className="text-[14px] text-[var(--pdb-muted)]">
          {n} car match{n === 1 ? " was" : "es were"} changed after import {undoBlocked.batchCode}. Undo those changes first.
        </p>
        <ul className="flex flex-col gap-2 text-[14px]">
          {undoBlocked.reasons.map((r, i) => (
            <li key={`${r.line}-${i}`}>
              {onConflictLink && r.line != null ? (
                <Btn onClick={() => onConflictLink(r.line as number)}>
                  Row {r.line}: {r.reason ?? "Changed after import"}
                </Btn>
              ) : (
                <span>Row {r.line ?? "?"}: {r.reason ?? "Changed after import"}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 rounded-[24px] border-2 border-dashed border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-6 py-10 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
        <PIcon name="upload_file" className="text-[30px]" />
      </span>
      <h2 className="pdb-head text-[18px] font-bold text-[var(--pdb-text)]">{areaName ? `No ${areaName} imports yet` : "No imports yet"}</h2>
      <p className="text-[14px] text-[var(--pdb-muted)]">When you import {examples}, each upload shows here and can be undone.</p>
      {onStartImport ? (
        <Btn kind="primary" icon="add" onClick={onStartImport}>
          {areaName ? `Start a ${areaName} import` : "Start an import"}
        </Btn>
      ) : null}
    </div>
  );
}
