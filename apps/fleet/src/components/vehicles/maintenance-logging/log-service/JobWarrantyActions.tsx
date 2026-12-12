/**
 * Owner 12 Dec: "Warranty" (add / change / remove) and "Log a claim" on a saved job, from Service history.
 * Only the job's warranty (or its claim) changes: never the money, never a void + re-post like Edit service.
 */
import React, { useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { WarrantyDialog } from "./WarrantyDialog";
import { WarrantyClaimDialog } from "./WarrantyClaimDialog";
import { warrantyExtrasFromValues, warrantyFromValues, type WarrantyClaimInfo } from "./warrantyPeriod";

type Values = Record<string, string | number | boolean | null | undefined>;

const BTN =
  "min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold border border-[#e2e8f0] dark:border-[#32333e] bg-surface-container-lowest text-on-surface hover:bg-surface-container shadow-sm transition-colors";

export function JobWarrantyActions({
  lineId,
  jobName,
  serviceDate,
  provider,
  values,
  claim,
  onChanged,
}: {
  lineId: string;
  jobName: string;
  /** YYYY-MM-DD: the warranty runs from it. */
  serviceDate: string | null;
  /** The service's workshop: the default "Warranty from". */
  provider: string | null;
  values: Values | null | undefined;
  claim: WarrantyClaimInfo | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const warranty = warrantyFromValues(values);
  const extras = warrantyExtrasFromValues(values);
  const part = (jobName || "part").toLowerCase();

  const close = () => {
    setEditing(false);
    setClaiming(false);
    setError(null);
  };

  const saveWarranty = async (months: number | null, from: string | null, terms: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.setLineWarranty(lineId, { months, from, terms });
      toast.success(months ? "Warranty saved" : "Warranty removed");
      close();
      onChanged();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save the warranty");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2" data-testid="job-warranty-actions">
        <button type="button" className={BTN} onClick={() => setEditing(true)} data-testid="job-warranty-edit">
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            verified_user
          </span>
          {warranty ? "Warranty" : "Add warranty"}
        </button>
        {warranty || claim ? (
          <button type="button" className={BTN} onClick={() => setClaiming(true)} data-testid="job-warranty-claim">
            <span className="material-symbols-outlined text-[18px]" aria-hidden>
              assignment_return
            </span>
            {claim ? "Edit claim" : "Log a claim"}
          </button>
        ) : null}
      </div>

      <WarrantyDialog
        open={editing}
        partName={part}
        serviceDate={serviceDate}
        initial={warranty}
        extras={{ from: extras.from ?? provider ?? null, terms: extras.terms }}
        busy={busy}
        error={error}
        onCancel={close}
        onRemove={() => void saveWarranty(null, null, null)}
        onSave={(w, x) => void saveWarranty(w.months, x.from, x.terms)}
      />

      <WarrantyClaimDialog
        open={claiming}
        partName={part}
        initial={claim}
        busy={busy}
        error={error}
        onCancel={close}
        onSave={async (c) => {
          setBusy(true);
          setError(null);
          try {
            await api.logLineWarrantyClaim(lineId, { ...c, replacementLineId: claim?.replacementLineId ?? null });
            toast.success("Claim saved");
            close();
            onChanged();
          } catch (e: unknown) {
            setError(e instanceof Error ? e.message : "Could not save the claim");
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
