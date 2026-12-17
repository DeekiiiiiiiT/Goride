import React, { useEffect, useState } from "react";
import { HighVoltageChip, NotUsualChip } from "./log-service/JobFitUi";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "../../ui/responsive-dialog";
import type { MaintenanceLogLine, MaintenanceWorkOrder } from "../../../types/maintenance";
import { formatMaintenanceServiceDateLabel } from "../../../utils/maintenanceDisplayFormat";
import { ListSkeleton } from "../../ui/LoadingSkeletons";
import { itemsUsedText } from "./serviceHistoryItems";
import { FoundHistorySection } from "./FoundByInspection";
import { ADD_TO_INSPECTION_COPY } from "./log-service/addToInspection";
import type { AddToInspectionRequest } from "./FoundByInspection";
import { FromInspectionChip } from "./log-service/FoundWorkSection";
import { isFoundToday } from "./log-service/foundWork";
import { linePositionsText } from "./log-service/positionChips";
import { SourcingLine } from "./log-service/unknownParts";
import { partPickFromValues, shownItems } from "./log-service/partPick";
import { PartPickLines } from "./log-service/PartPickLines";
import { localToday, warrantyFromValues } from "./log-service/warrantyPeriod";
import { JobWarrantyLines } from "./log-service/JobWarrantyLines";

type ApiLine = MaintenanceLogLine;

export function formatServiceMoney(currency: string | null | undefined, amount: unknown): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  const cur = currency?.trim() || "JMD";
  return (cur === "JMD" ? `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
}

/** Loads one saved service (all its jobs). The API returns { item }. */
function useWorkOrder(workOrderId: string | null) {
  const [wo, setWo] = useState<MaintenanceWorkOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!workOrderId) {
      setWo(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getWorkOrder(workOrderId)
      .then((res) => {
        if (cancelled) return;
        const item = (res as unknown as { item?: MaintenanceWorkOrder }).item ?? res;
        setWo(item);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load this service");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workOrderId]);
  return { wo, loading, error };
}

/** Read-only view of the service a row belongs to (date, mileage, provider, every job still on it). */
export function ServiceHistoryViewDialog({
  workOrderId,
  vehicleLabel,
  onClose,
  onAddToInspection,
}: {
  workOrderId: string | null;
  vehicleLabel: string;
  onClose: () => void;
  /** LC-14: "Add a job to this inspection" opens Log service in add mode (the host owns that window). */
  onAddToInspection?: (target: AddToInspectionRequest) => void;
}) {
  // "Open that service" (inspection findings) shows the service that did a found job in this same window.
  const [shownId, setShownId] = useState<string | null>(workOrderId);
  useEffect(() => setShownId(workOrderId), [workOrderId]);
  const { wo, loading, error } = useWorkOrder(shownId);
  const canAddFound = (wo as { canAddFoundJobs?: boolean } | null)?.canAddFoundJobs === true;
  const lines = ((wo?.lines || []) as ApiLine[]).filter((l) => !l.recommended && !l.voidedAt);
  /** Deleted jobs keep their items, read-only (plan rule 6). */
  const voided = ((wo?.lines || []) as ApiLine[]).filter((l) => !l.recommended && l.voidedAt);
  const total = lines.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0);

  return (
    <ResponsiveDialog open={Boolean(workOrderId)} onOpenChange={(o) => !o && onClose()}>
      <ResponsiveDialogContent className="rvd sm:max-w-lg rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]">
        <ResponsiveDialogHeader className="gap-3 text-left">
          <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <span className="material-symbols-outlined text-[24px]">build</span>
          </span>
          <ResponsiveDialogTitle>Service details</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-[14px] text-[#64748b]">{vehicleLabel}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {loading ? (
          <ListSkeleton rows={4} itemClassName="h-10" />
        ) : error ? (
          <p role="alert" className="rounded-2xl bg-[#fff1f2] p-4 text-[14px] text-[#be123c]">Couldn&apos;t load this service. Close and try again.</p>
        ) : wo ? (
          <div className="space-y-5 text-[14px]">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60">
              <div>
                <dt className="text-[13px] text-[#64748b]">Date</dt>
                <dd className="font-semibold text-[#0b1026] dark:text-slate-100">
                  {formatMaintenanceServiceDateLabel(String(wo.performedAtDate ?? "").slice(0, 10) || null, false)}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#64748b]">Odometer</dt>
                <dd className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{wo.odometer != null ? `${Number(wo.odometer).toLocaleString("en-US")} km` : "—"}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#64748b]">Provider</dt>
                <dd className="font-semibold text-[#0b1026] dark:text-slate-100">{wo.provider || "—"}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#64748b]">Log number</dt>
                <dd className="font-semibold text-[#0b1026] dark:text-slate-100">{(wo as { logNumber?: string }).logNumber || "—"}</dd>
              </div>
            </dl>

            <div>
              <p className="mb-2 text-[15px] font-bold text-[#0b1026] dark:text-slate-50">
                Jobs done on this visit ({lines.length})
              </p>
              <ul className="divide-y divide-[#eef0f6] rounded-2xl border border-[#eef0f6] dark:divide-slate-800 dark:border-slate-800">
                {lines.map((l, i) => (
                  <li key={l.id ?? i} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {/* Stitch F8: "Oxygen sensor · Front (Air fuel ratio sensor)" (LS-07). */}
                      <p className="font-semibold text-[#0b1026] dark:text-slate-100" data-testid="service-details-job">
                        {l.categoryName || "—"}
                        {linePositionsText(l) ? ` · ${linePositionsText(l)}` : ""}
                      </p>
                      {/* Stitch powertrain 08: the chips sit on their own line under the job name. */}
                      {l.fitAtLog === "no" || l.isHighVoltage || isFoundToday(l) ? (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {l.fitAtLog === "no" ? <NotUsualChip /> : null}
                          {l.isHighVoltage ? <HighVoltageChip /> : null}
                          {isFoundToday(l) ? <FromInspectionChip /> : null}
                        </span>
                      ) : null}
                      <p className="text-[13px] text-[#64748b]">
                        {(partPickFromValues(l.values, l) ? [l.systemName] : [l.systemName, l.brand, l.partNumber])
                          .filter(Boolean)
                          .join(" · ") || " "}
                      </p>
                    </div>
                    <span className="whitespace-nowrap font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">
                      {l.complimentary && !l.itemsAmount ? "Free" : formatServiceMoney(wo.currency, l.lineTotal)}
                    </span>
                  </div>
                  {partPickFromValues(l.values, l) ? (
                    <PartPickLines pick={partPickFromValues(l.values, l)!} className="mt-1" />
                  ) : null}
                  {l.warranty && warrantyFromValues(l.values) ? (
                    <div className="mt-1" data-testid="service-details-warranty">
                      <JobWarrantyLines values={l.values} today={localToday()} />
                    </div>
                  ) : null}
                  {itemsUsedText(shownItems(l.items, partPickFromValues(l.values, l)), wo.currency) ? (
                    <p className="mt-1 text-xs text-on-surface-variant" data-testid="service-details-items-used">
                      <span className="font-semibold text-on-surface">Items used:</span>{" "}
                      {itemsUsedText(shownItems(l.items, partPickFromValues(l.values, l)), wo.currency)}
                    </p>
                  ) : null}
                  {/* LS-16 / Stitch F8: what happened to each part Roam didn't have (an added part's carrier: never). */}
                  {shownItems(l.items, partPickFromValues(l.values, l))
                    .filter((it) => it.sourcingState)
                    .map((it, k) => (
                      <div key={it.id ?? k} className="mt-1 flex flex-col gap-0.5" data-testid="service-details-unknown-part">
                        <span className="text-xs text-on-surface">
                          {it.partNumber ? `${it.itemName} · ${it.partNumber}` : it.itemName}
                        </span>
                        <SourcingLine item={it} />
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </div>

            <FoundHistorySection lines={(wo.lines || []) as ApiLine[]} onOpenService={(id) => setShownId(id)} />
            {canAddFound && onAddToInspection && shownId ? (
              <Button
                type="button"
                variant="outline"
                className="h-12 w-full gap-1.5 bg-white max-md:h-[52px]"
                data-testid="service-details-add-found"
                onClick={() =>
                  onAddToInspection({
                    workOrderId: shownId,
                    vehicleId: String(wo.vehicleId ?? ""),
                    inspectionLine: [
                      (wo as { inspectionJobName?: string | null }).inspectionJobName || "Inspection",
                      formatMaintenanceServiceDateLabel(String(wo.performedAtDate ?? "").slice(0, 10) || null, false),
                      wo.provider,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  })
                }
              >
                <Plus className="w-4 h-4" />
                {ADD_TO_INSPECTION_COPY.buttonLong}
              </Button>
            ) : null}

            {voided.length ? (
              <div className="space-y-2" data-testid="service-details-voided">
                {voided.map((l, i) => (
                  <div key={l.id ?? i} className="rounded-xl bg-surface-container-low/40 p-3 space-y-1.5 opacity-75">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-on-surface-variant">{l.categoryName || "—"}</span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container-highest text-on-surface-variant">
                        Voided
                      </span>
                    </div>
                    <p className="flex items-center gap-1 text-[11px] text-outline">
                      <span className="material-symbols-outlined text-[14px]">lock</span>
                      Voided jobs can&apos;t be changed.
                    </p>
                    {(l.items ?? []).map((it, j) => (
                      <div
                        key={it.id ?? j}
                        className="p-2 bg-surface-container rounded-lg flex items-center justify-between text-xs text-outline"
                      >
                        <span className="font-medium">
                          {it.itemName} · {it.qty} {it.unitLabel ?? ""}
                        </span>
                        <span className="font-mono line-through">
                          {it.unitCost == null ? "cost not recorded" : formatServiceMoney(wo.currency, it.amount ?? 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex items-center justify-between rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
              <span className="font-semibold text-[#475569] dark:text-slate-300">Total</span>
              <span className="text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{formatServiceMoney(wo.currency, total)}</span>
            </div>

            {wo.notes ? (
              <div>
                <p className="mb-1 text-[15px] font-bold text-[#0b1026] dark:text-slate-50">Notes</p>
                <p className="whitespace-pre-wrap">{wo.notes}</p>
              </div>
            ) : null}

            {wo.invoiceUrl ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-[#64748b]">Invoice attached</span>
                <Button asChild variant="outline" className="h-11 bg-white">
                  <a href={wo.invoiceUrl} target="_blank" rel="noreferrer">
                    Open invoice
                  </a>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <ResponsiveDialogFooter>
          <Button type="button" variant="outline" className="h-12 w-full bg-white sm:w-auto max-md:h-[52px]" onClick={onClose}>
            Close
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

const DELETE_REASONS = ["Duplicate entry", "Entered by mistake", "Other"] as const;

export type DeleteJobTarget = {
  lineId: string;
  jobName: string;
  /** e.g. "J$ 3,000" */
  costLabel: string;
  /** e.g. "22 Aug 2026 · Toyota Roomy 5179KZ" */
  summary: string;
};

/** Deletes ONLY the job (row) the user clicked. Other jobs on the same visit stay. */
export function ServiceHistoryDeleteDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: DeleteJobTarget | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [reason, setReason] = useState<(typeof DELETE_REASONS)[number]>("Duplicate entry");
  const [otherText, setOtherText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setReason("Duplicate entry");
      setOtherText("");
    }
  }, [target]);

  const finalReason = reason === "Other" ? otherText.trim() : reason;

  const doDelete = async () => {
    if (!target || !finalReason) return;
    setBusy(true);
    try {
      const res = await api.voidWorkOrderLine(target.lineId, finalReason);
      if (res.ledgerWarning) toast.warning(res.ledgerWarning);
      else toast.success(`${target.jobName} deleted`);
      onDeleted();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to delete job");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ResponsiveDialog open={Boolean(target)} onOpenChange={(o) => !o && !busy && onClose()}>
      <ResponsiveDialogContent className="rvd sm:max-w-md rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]">
        <ResponsiveDialogHeader className="gap-3 text-left">
          <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-[#ffe4e6] text-[#e11d48]">
            <span className="material-symbols-outlined text-[24px]">delete</span>
          </span>
          <ResponsiveDialogTitle>Delete {target?.jobName ?? "this job"}?</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{target?.summary}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="space-y-4 text-[15px] text-[#334155] dark:text-slate-300">
          <p>
            Only <strong>{target?.jobName}</strong> ({target?.costLabel}) is deleted. Anything else done on the same
            visit stays. Its cost is taken out of your books and due dates are worked out again. A record of the
            deletion is kept.
          </p>

          <div className="space-y-2">
            <Label className="text-[14px] font-semibold">Why?</Label>
            <div className="flex flex-wrap gap-2">
              {DELETE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                  className={`inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] font-semibold transition-colors ${
                    reason === r
                      ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white"
                      : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            {reason === "Other" ? (
              <Input
                autoFocus
                className="h-12"
                placeholder="Type the reason"
                value={otherText}
                onChange={(e) => setOtherText(e.target.value)}
              />
            ) : null}
          </div>
        </div>

        <ResponsiveDialogFooter className="grid grid-cols-2 gap-3 sm:flex">
          <Button type="button" variant="outline" className="h-12 bg-white max-md:h-[52px]" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-12 max-md:h-[52px]"
            disabled={busy || !finalReason}
            onClick={() => void doDelete()}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Delete {target?.jobName ?? "job"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
