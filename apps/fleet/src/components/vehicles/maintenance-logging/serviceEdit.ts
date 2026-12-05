/**
 * Edit a finished service (owner 2 Dec). Finished services are locked, so Edit opens the Log service form with
 * everything filled in and Save changes sends the corrected copy to POST .../replace: the server saves it as a new
 * service and voids the old one (kept as a record). This turns the saved service into that prefilled form.
 */
import type { LineItemDraft, MaintenanceLog, MaintenanceLogLine, MaintenanceWorkOrder } from "../../../types/maintenance";

export type ServiceEditTarget = {
  /** The finished service being replaced. */
  workOrderId: string;
  /** Its discount, carried over unless changed. */
  discount: number;
};

/** A saved line as a new line: no ids, nothing about the old save (closing, voiding, totals the server works out). */
function freshLine(line: MaintenanceLogLine): MaintenanceLogLine {
  const out = { ...line } as Record<string, unknown>;
  for (const k of ["id", "closedAt", "closedReason", "closedBy", "voidedAt", "lineTotal", "itemsAmount", "sortOrder"]) {
    delete out[k];
  }
  const items = (line.items ?? []) as LineItemDraft[];
  out.items = items.map((i) => {
    const item = { ...i } as Record<string, unknown>;
    delete item.id;
    return item as LineItemDraft;
  });
  return out as unknown as MaintenanceLogLine;
}

/** Can this saved service be edited? Only finished, not removed ones. */
export function canEditService(wo: Pick<MaintenanceWorkOrder, "status" | "voidedAt">): boolean {
  return wo.status === "completed" && !wo.voidedAt;
}

/**
 * The finished service as the Log service form's starting point. Removed jobs stay out. A "not done yet" job that
 * was already closed (Not needed / done later) stays out too, so it doesn't come back as open.
 */
export function editDraftFromWorkOrder(wo: MaintenanceWorkOrder): {
  initialLog: Partial<MaintenanceLog>;
  target: ServiceEditTarget;
} {
  const lines = (wo.lines ?? [])
    .filter((l) => !l.voidedAt)
    .filter((l) => !(l.recommended && l.closedAt))
    .map(freshLine);
  const discount = Number((wo as { discountAmount?: number }).discountAmount ?? 0) || 0;
  return {
    initialLog: {
      vehicleId: wo.vehicleId,
      date: (wo.performedAtDate ?? "").slice(0, 10) || undefined,
      odo: wo.odometer != null && wo.odometer > 0 ? Number(wo.odometer) : undefined,
      provider: wo.provider ?? "",
      notes: wo.notes ?? "",
      invoiceUrl: wo.invoiceUrl ?? "",
      currency: wo.currency || "JMD",
      ...(wo.templateId ? { templateId: wo.templateId } : {}),
      logMode: wo.logMode ?? (wo.templateId ? "package" : "quick_job"),
      lines,
    },
    target: { workOrderId: wo.id, discount: discount > 0 ? discount : 0 },
  };
}

export const SERVICE_EDIT_COPY = {
  title: "Edit service",
  save: "Save changes",
  saved: "Changes saved",
  editButton: "Edit",
  loadFailed: "Couldn't open this service. Try again.",
  notEditable: "This service can't be edited.",
} as const;
