/**
 * Slice C (docs/log-service-parts-gaps-audit.md LC-09): "Added — pick the part" in the Pending parts drawer.
 * Lists the parts now on file for this car model + job + place; the picked one answers every open ask in the group
 * and each company that asked gets a "Part on file" message. Dominion colours are exact hex (dark mode renames names).
 */
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  fetchPendingPartsCandidates,
  resolvePendingPartsGroupAdded,
  type PendingPartsCandidate,
} from "../../../../services/pendingPartsCatalogService";

const FIT_TEXT: Record<PendingPartsCandidate["fitLabel"], string> = {
  made_for_car: "Made for this car",
  also_fits: "Also fits",
  fits_by_size: "Fits by size",
  check_before_buying: "Needs checking",
  // LC-21: what the user typed in a service log; the part really in the car, not on this car's list.
  not_listed: "Not listed for this car",
};
const FIT_CLS: Record<PendingPartsCandidate["fitLabel"], string> = {
  made_for_car: "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]",
  also_fits: "bg-[var(--pdb-raised)] text-[var(--pdb-info)]",
  fits_by_size: "bg-[var(--pdb-raised)] text-[var(--pdb-info)]",
  check_before_buying: "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]",
  not_listed: "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]",
};

type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; items: PendingPartsCandidate[] };

export function AddedPickPartPanel({
  accessToken,
  groupId,
  onDone,
  onCancel,
}: {
  accessToken: string;
  groupId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setLoad({ kind: "loading" });
    setPicked(null);
    fetchPendingPartsCandidates(accessToken, groupId)
      .then((items) => live && setLoad({ kind: "ok", items }))
      .catch((e) => live && setLoad({ kind: "error", message: e instanceof Error ? e.message : "Could not load parts" }));
    return () => {
      live = false;
    };
  }, [accessToken, groupId, tick]);

  const confirm = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const res = await resolvePendingPartsGroupAdded(accessToken, groupId, picked);
      // RE-41: no company count in Dominion.
      toast.success("Added. The fleets that asked were told the part is on file.");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-[20px] bg-[var(--pdb-tint)] p-3" data-testid="added-pick-part">
      <div>
        <p className="text-[14px] font-semibold text-[var(--pdb-text)]">Which part did you add?</p>
        <p className="text-[12px] text-[var(--pdb-muted)]">
          Parts on file for this car and place, and parts matching what they typed. Add it in Add parts first if it isn&apos;t here.
        </p>
      </div>
      {load.kind === "loading" ? (
        <p className="text-[13px] text-[var(--pdb-muted)]">Loading parts…</p>
      ) : load.kind === "error" ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] text-[var(--pdb-danger)]">{load.message}</p>
          <button type="button" className="parts-btn parts-btn--secondary" onClick={() => setTick((t) => t + 1)}>
            Try again
          </button>
        </div>
      ) : load.items.length === 0 ? (
        <div className="flex items-center justify-between gap-2" data-testid="added-pick-part-empty">
          <p className="text-[13px] text-[var(--pdb-muted)]">No part on file for this car and place yet.</p>
          <button type="button" className="parts-btn parts-btn--secondary shrink-0" onClick={() => setTick((t) => t + 1)}>
            Check again
          </button>
        </div>
      ) : (
        <ul className="space-y-2" role="radiogroup" aria-label="Parts on file">
          {load.items.map((p) => {
            const on = picked === p.partId;
            return (
              <li key={p.partId}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-testid="added-pick-part-row"
                  data-part-id={p.partId}
                  onClick={() => setPicked(p.partId)}
                  className={`w-full text-left rounded-[16px] p-3 flex items-center justify-between gap-3 bg-[var(--pdb-solid)] transition-shadow ${
                    on ? "ring-2 ring-[#1b192e]" : "ring-1 ring-[#e3e1ec] hover:shadow-sm"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-[var(--pdb-text)] truncate">{p.name}</span>
                    <span className="block text-[12px] text-[var(--pdb-muted)] truncate">
                      {[p.brand, p.number].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${FIT_CLS[p.fitLabel] ?? FIT_CLS.also_fits}`}>
                    {FIT_TEXT[p.fitLabel] ?? FIT_TEXT.also_fits}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid grid-cols-12 gap-2">
        <button type="button" disabled={busy} className="parts-btn parts-btn--secondary col-span-4" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !picked}
          data-testid="added-pick-part-confirm"
          onClick={() => void confirm()}
          className="parts-btn parts-btn--primary col-span-8"
        >
          {busy ? "Saving…" : "Use this part"}
        </button>
      </div>
    </div>
  );
}
