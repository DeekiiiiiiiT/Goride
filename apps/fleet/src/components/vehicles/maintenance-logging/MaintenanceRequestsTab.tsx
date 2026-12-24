/**
 * Maintenance → Requests (Stitch screens 135/143 desktop, 102/106 phone): work a driver asked for.
 * Approve moves it into Work orders; Decline needs a reason the driver sees.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ClipboardList, Image as ImageIcon, MoreHorizontal, XCircle } from "lucide-react";
import { api } from "../../../services/api";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { useIsMobile } from "../../ui/use-mobile";
import { cn } from "../../ui/utils";
import { btn, headingFont, MCard, MChip, PlateBox, StateEmpty, StateError, StateLoading, sheetOnPhone } from "./maintLook";
import { PhoneActionSheet } from "../../drivers/look/PhoneActionSheet";

/** Step 11: said instead of "No linked work order". A request without one was sent before work orders existed. */
const NO_WORK_ORDER =
  "This request was sent before work orders were added, so it can't be approved here. Use Log service on the car to record the work.";

type RequestRow = {
  id: string;
  vehicle_id: string;
  service_type: string | null;
  notes: string | null;
  performed_at_date: string;
  payload_json?: Record<string, unknown> | null;
};

const DANGER =
  "inline-flex h-12 items-center justify-center gap-2 rounded-[14px] bg-[#e11d48] px-5 text-[15px] font-semibold text-white hover:bg-[#be123c] disabled:opacity-50";

export function MaintenanceRequestsTab({
  vehicles,
  onApproved,
  canEdit = true,
  onOpenWorkOrder,
}: {
  vehicles: Array<{ vehicleId: string; licensePlate?: string; make?: string; model?: string; year?: string }>;
  onApproved?: () => void;
  /** Only people who can edit maintenance see Approve and Decline. */
  canEdit?: boolean;
  /** Step 11 (MER-15): each request opens the work order it belongs to. */
  onOpenWorkOrder?: (workOrderId: string) => void;
}) {
  const phone = useIsMobile();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [declineId, setDeclineId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [moreFor, setMoreFor] = useState<RequestRow | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await api.getMaintenanceRequests("Requested");
      setRows((res.data || []) as RequestRow[]);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const car = (id: string) => vehicles.find((x) => x.vehicleId === id);

  const workOrderIdFor = (row: RequestRow) => {
    const pj = row.payload_json || {};
    return String(pj.workOrderId ?? pj.work_order_id ?? "").trim();
  };

  const approve = async (row: RequestRow) => {
    const woId = workOrderIdFor(row);
    if (!woId) {
      toast.error(NO_WORK_ORDER);
      return;
    }
    setBusyId(row.id);
    try {
      await api.triageMaintenanceWorkOrder(woId, { action: "approve" });
      toast.success("Request approved");
      await load();
      onApproved?.();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const decline = async () => {
    if (!declineId || !declineReason.trim()) return;
    const row = rows.find((r) => r.id === declineId);
    const woId = row ? workOrderIdFor(row) : "";
    if (!woId) {
      toast.error(NO_WORK_ORDER);
      return;
    }
    setBusyId(declineId);
    try {
      await api.triageMaintenanceWorkOrder(woId, { action: "decline", reason: declineReason.trim() });
      toast.success("Request declined");
      setDeclineId(null);
      setDeclineReason("");
      await load();
      onApproved?.();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const declinePane = (
    <div className="mt-4 space-y-3 rounded-[16px] bg-[#fef3c7] p-4 dark:bg-amber-950/30" data-testid="request-decline-pane">
      <label className="block space-y-1.5">
        <span className="text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Decline reason (required)</span>
        <input
          autoFocus
          value={declineReason}
          maxLength={300}
          onChange={(e) => setDeclineReason(e.target.value)}
          placeholder="Why are you declining?"
          className="h-12 w-full rounded-[14px] bg-white px-3 text-[15px] text-[#0b1026] dark:bg-slate-900 dark:text-slate-100"
        />
      </label>
      <p className="text-[13px] text-[#92400e] dark:text-amber-200">The driver sees this.</p>
      <div className={cn("flex gap-3", phone && "flex-col")}>
        <button
          type="button"
          className={cn(DANGER, phone && "h-[52px] w-full")}
          disabled={!declineReason.trim() || busyId === declineId}
          onClick={() => void decline()}
        >
          Confirm decline
        </button>
        <button
          type="button"
          className={cn(btn.secondary, phone && "h-[52px] w-full")}
          onClick={() => {
            setDeclineId(null);
            setDeclineReason("");
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const header = (
    <div className="space-y-1 max-md:hidden">
      <div className="flex items-center gap-3">
        <h2 className="text-[24px] font-extrabold text-[#0b1026] dark:text-slate-50 md:text-[28px]" style={headingFont}>
          Driver requests
        </h2>
        {rows.length ? <MChip tone="neutral">{rows.length}</MChip> : null}
      </div>
      <p className="text-[15px] text-[#475569] dark:text-slate-400">
        {phone
          ? "Work a driver asked for. Approve it or decline it with a reason."
          : "Work a driver asked for. Approve it to move it into Work orders, or decline it with a reason."}
      </p>
    </div>
  );

  return (
    <div className="space-y-5" data-testid="maintenance-requests">
      {header}
      {loading ? (
        <StateLoading label="Loading driver requests…" />
      ) : error ? (
        <StateError title="Couldn't load driver requests" message="Check your connection and try again." onRetry={() => void load()} />
      ) : rows.length === 0 ? (
        <StateEmpty icon="fact_check" title="No open requests" message="When a driver asks for work on their car, it shows here." />
      ) : (
        <ul className="space-y-4 max-md:space-y-2.5">
          {rows.map((row) => {
            const pj = row.payload_json || {};
            const priority = String(pj.priority ?? "Medium");
            const photoUrl = String(pj.photoUrl ?? pj.photo_url ?? "").trim();
            const driver = String(pj.driverName ?? pj.driver_name ?? "").trim();
            const v = car(row.vehicle_id);
            const name = v ? [v.make, v.model, v.year].filter(Boolean).join(" ") : "Car";
            const woId = workOrderIdFor(row);
            const busy = busyId === row.id;
            const openBtn =
              onOpenWorkOrder && woId ? (
                <button type="button" className={cn(btn.secondary, phone && "h-[52px] flex-1")} onClick={() => onOpenWorkOrder(woId)}>
                  Open work order
                </button>
              ) : null;
            const approveBtn = !canEdit ? null : (
              <button type="button" className={cn(btn.primary, phone && "h-12 flex-1")} disabled={busy} onClick={() => void approve(row)}>
                Approve
              </button>
            );
            const declineBtn = !canEdit ? null : (
              <button
                type="button"
                className={cn(btn.secondary, phone && "h-[52px] flex-1")}
                disabled={busy}
                onClick={() => {
                  setDeclineId(row.id);
                  setDeclineReason("");
                }}
              >
                Decline
              </button>
            );
            return (
              <li key={row.id}>
                <MCard className="max-md:rounded-[20px] max-md:p-4">
                  <div className={cn("flex gap-4 max-md:gap-3", phone ? "flex-col" : "items-start justify-between")}>
                    <div className="min-w-0 flex-1 space-y-2 max-md:space-y-1">
                      <div className="flex flex-wrap items-center gap-3">
                        <PlateBox plate={v?.licensePlate} />
                        <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">
                          {[name, driver].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#475569] dark:text-slate-300">
                        <span>{row.service_type || "Service"}{/priority/i.test(priority) ? "" : " · Priority"}</span>
                        <MChip tone={/high|urgent/i.test(priority) ? "amber" : "neutral"}>{priority}</MChip>
                      </div>
                      {pj.heldReason === "VEHICLE_NOT_YOURS_AT_CAPTURE" ? (
                        <span
                          className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
                          data-testid="request-needs-check"
                        >
                          Check this: saved on the driver's phone for a car that wasn't theirs then
                        </span>
                      ) : null}
                      {/^priority: \w+$/i.test(String(row.notes ?? "").trim()) ? null : (
                        <p className="text-[15px] text-[#0b1026] dark:text-slate-200">{row.notes || "No note from the driver."}</p>
                      )}
                      {photoUrl ? (
                        <button type="button" className={cn(btn.secondary, "h-11")} onClick={() => setPhoto(photoUrl)}>
                          <ImageIcon className="h-4 w-4" aria-hidden />
                          View photo
                        </button>
                      ) : null}
                    </div>
                    {phone ? (
                      <div className="flex gap-2">
                        {canEdit ? approveBtn : openBtn}
                        {canEdit ? (
                          <button
                            type="button"
                            aria-label={`More for ${name}`}
                            aria-haspopup="dialog"
                            className={cn(btn.secondary, "!h-12 !px-4")}
                            disabled={busy}
                            onClick={() => setMoreFor(row)}
                          >
                            <MoreHorizontal className="h-5 w-5" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex shrink-0 gap-3">
                        {openBtn}
                        {approveBtn}
                        {declineBtn}
                      </div>
                    )}
                  </div>
                  {declineId === row.id ? declinePane : null}
                </MCard>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && !error && rows.length ? (
        <p className="max-md:hidden text-[13px] text-[#64748b]">Requests leave this list when you approve or decline them.</p>
      ) : null}

      <PhoneActionSheet
        open={moreFor !== null}
        onOpenChange={(o) => { if (!o) setMoreFor(null); }}
        title={moreFor?.service_type || "Driver request"}
        actions={moreFor ? [
          ...(onOpenWorkOrder && workOrderIdFor(moreFor)
            ? [{ key: "open", label: "Open work order", icon: <ClipboardList className="h-5 w-5" />, tint: "bg-indigo-100 text-indigo-600", onSelect: () => onOpenWorkOrder(workOrderIdFor(moreFor)) }]
            : []),
          { key: "decline", label: "Decline", icon: <XCircle className="h-5 w-5" />, danger: true, onSelect: () => { setDeclineId(moreFor.id); setDeclineReason(""); } },
        ] : []}
      />

      <Dialog open={!!photo} onOpenChange={(o) => !o && setPhoto(null)}>
        <DialogContent className={cn("p-5 sm:max-w-[640px]", sheetOnPhone)}>
          <DialogTitle className="text-[20px] font-bold">Photo from the driver</DialogTitle>
          <DialogDescription className="sr-only">The photo the driver sent with this request.</DialogDescription>
          {photo ? <img src={photo} alt="Photo from the driver" className="max-h-[70vh] w-full rounded-[16px] object-contain" /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
