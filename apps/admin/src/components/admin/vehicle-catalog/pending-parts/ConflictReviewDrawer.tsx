// Match review panel (Stitch screen 29 right panel; phone screen 39 = the same panel inside a bottom sheet).
// Keep / Remove / Same part — merge / Undo merge and the note rule are unchanged.
import {
  conflictDetailSummary,
  conflictDrawerSubtitle,
  conflictKeepImpact,
  conflictManualWinsBanner,
  conflictMergeSamePartImpact,
  conflictRemoveImpact,
  conflictTypeLabel,
} from "@roam/types/partMatchConflictCopy";
import {
  conflictInvolvedGroups,
  conflictNumbersInvolved,
  conflictResolvedFooter,
  conflictVehicleSpecLine,
} from "@roam/types/conflictDrawerExtras";
import type { MatchConflictRow } from "../../../../services/partsAutoMatchApi";
import { Btn, FIELD, IconBtn, PIcon } from "../../parts-database/kit/pdbKit";

function go(href: string) {
  window.location.assign(href);
}

export function ConflictReviewDrawer({
  row,
  note,
  busy,
  onNote,
  onClose,
  onKeep,
  onRemove,
  onMerge,
  onUnmerge,
  canMergeSamePart,
  inSheet,
}: {
  row: MatchConflictRow;
  note: string;
  busy: boolean;
  onNote: (v: string) => void;
  onClose: () => void;
  onKeep: () => void;
  onRemove: () => void;
  onMerge?: () => void;
  onUnmerge?: () => void;
  canMergeSamePart?: boolean;
  /** Phone: drawn inside a bottom sheet (no card, no close cross). */
  inSheet?: boolean;
}) {
  const manual = conflictManualWinsBanner(row);
  const open = String(row.status || "") === "open";
  const kept = String(row.status || "") === "kept";
  const typeLabel = conflictTypeLabel(String(row.conflict_type || ""));
  const isOeAmbiguous = String(row.conflict_type || "") === "oe_ambiguous";
  const canUnmergeSamePart = Boolean(canMergeSamePart && kept && isOeAmbiguous && onUnmerge);
  const groups = conflictInvolvedGroups(row);
  const numbers = conflictNumbersInvolved(row);
  const vehicleSpec = conflictVehicleSpecLine(row);
  const resolvedLine = conflictResolvedFooter(row);

  return (
    <div
      className={inSheet ? "flex flex-col gap-5" : "pdb-glass flex flex-col gap-5 rounded-[24px] p-5 md:p-6"}
      data-testid="match-review"
    >
      {manual ? (
        <div className="flex items-start gap-3 rounded-[16px] bg-[var(--pdb-tint)] p-4">
          <PIcon name="lock" className="mt-0.5 shrink-0 text-[20px] text-[var(--pdb-accent)]" />
          <div>
            <h2 className="text-[14px] font-bold text-[var(--pdb-text)]">{manual.title}</h2>
            <p className="mt-1 text-[13px] text-[var(--pdb-muted)]">{manual.referenceLine}</p>
          </div>
        </div>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {row.code ? (
              <span className="pdb-num rounded-full bg-[var(--pdb-tint)] px-3 py-0.5 text-[12px] font-bold text-[var(--pdb-accent)]">{String(row.code)}</span>
            ) : null}
            <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">{typeLabel}</h2>
          </div>
          <p className="mt-1 text-[14px] text-[var(--pdb-muted)]">{conflictDrawerSubtitle(row)}</p>
        </div>
        {inSheet ? null : <IconBtn icon="close" label="Close" onClick={onClose} />}
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="pdb-head text-[13px] font-bold text-[var(--pdb-text)]">Car and parts involved</h3>
        {row.vehicle_label ? (
          <InvolvedRow
            icon="directions_car"
            title={String(row.vehicle_label)}
            line={vehicleSpec}
            action={
              row.vehicle_catalog_id ? (
                <Btn onClick={() => go(`/?page=motor-vehicles&vehicle=${encodeURIComponent(String(row.vehicle_catalog_id))}`)}>Open car</Btn>
              ) : null
            }
          />
        ) : null}
        {groups.map((g, idx) => (
          <InvolvedRow
            key={`${g.group_code}-${idx}`}
            icon="category"
            title={`Group ${g.group_code}`}
            line={g.subtitle}
            action={g.group_id ? <Btn onClick={() => go(`/?page=parts-catalog&group=${encodeURIComponent(g.group_id!)}`)}>Open group</Btn> : null}
          />
        ))}
        <p className="text-[14px] text-[var(--pdb-muted)]">{conflictDetailSummary(row)}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="pdb-head text-[13px] font-bold text-[var(--pdb-text)]">Numbers involved</h3>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-3">
          <span className="pdb-num text-[15px] font-semibold text-[var(--pdb-text)]">{numbers.label}</span>
          {numbers.source_url && numbers.source_host ? (
            <Btn icon="open_in_new" onClick={() => window.open(numbers.source_url!, "_blank", "noopener,noreferrer")}>
              Open source · {numbers.source_host}
            </Btn>
          ) : null}
        </div>
      </section>

      {open ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-ok-bg)] p-4">
              <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--pdb-ok)]">
                <PIcon name="check_circle" className="text-[16px]" />
                What Keep does
              </div>
              <p className="text-[13px] text-[var(--pdb-text)]">{conflictKeepImpact(row)}</p>
            </div>
            <div className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-danger-bg)] p-4">
              <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--pdb-danger)]">
                <PIcon name="cancel" className="text-[16px]" />
                What Remove does
              </div>
              <p className="text-[13px] text-[var(--pdb-text)]">{conflictRemoveImpact(row)}</p>
            </div>
          </div>
          {isOeAmbiguous ? (
            <div className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-4">
              <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--pdb-text)]">
                <PIcon name="merge" className="text-[16px]" />
                Same part — merge
              </div>
              <p className="text-[13px] text-[var(--pdb-muted)]">{conflictMergeSamePartImpact(row)}</p>
              {!canMergeSamePart ? <p className="text-[12px] text-[var(--pdb-muted)]">Owner only.</p> : null}
            </div>
          ) : null}
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[var(--pdb-text)]">Note (needed)</span>
            <textarea
              className={`${FIELD} resize-none py-3`}
              rows={2}
              placeholder="Why you decided this"
              value={note}
              onChange={(e) => onNote(e.target.value)}
              data-testid="match-note"
            />
          </label>
          <div className="flex flex-col-reverse gap-3 border-t border-[var(--pdb-border)] pt-4 sm:flex-row sm:flex-wrap sm:justify-end">
            <Btn kind="danger" disabled={busy} onClick={onRemove}>
              Remove
            </Btn>
            {isOeAmbiguous && onMerge ? (
              <Btn disabled={busy || !canMergeSamePart} title={canMergeSamePart ? undefined : "Owner only"} onClick={onMerge}>
                Same part — merge
              </Btn>
            ) : null}
            <Btn kind="primary" disabled={busy} onClick={onKeep} data-testid="match-keep">
              Keep
            </Btn>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3 border-t border-[var(--pdb-border)] pt-4">
          {resolvedLine ? <p className="text-[14px] text-[var(--pdb-muted)]">{resolvedLine}</p> : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            {canUnmergeSamePart ? (
              <Btn disabled={busy} onClick={onUnmerge}>
                Undo merge
              </Btn>
            ) : null}
            <Btn onClick={onClose}>Close</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function InvolvedRow({ icon, title, line, action }: { icon: string; title: string; line?: string | null; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--pdb-solid)] p-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
          <PIcon name={icon} className="text-[20px]" />
        </span>
        <div className="min-w-0">
          <div className="pdb-num truncate text-[15px] font-semibold text-[var(--pdb-text)]">{title}</div>
          {line ? <div className="text-[13px] text-[var(--pdb-muted)]">{line}</div> : null}
        </div>
      </div>
      {action}
    </div>
  );
}
