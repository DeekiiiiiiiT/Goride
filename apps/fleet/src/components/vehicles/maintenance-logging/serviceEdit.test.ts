import { describe, expect, it } from "vitest";
import type { MaintenanceLogLine, MaintenanceWorkOrder } from "../../../types/maintenance";
import { canEditService, editDraftFromWorkOrder } from "./serviceEdit";

const egr = {
  id: "line-egr",
  categoryId: "job-egr",
  categoryName: "EGR valve cleaning",
  action: "Clean",
  labor: 8000,
  fromFoundLineId: "found-egr",
  lineTotal: 8650,
  itemsAmount: 650,
  sortOrder: 0,
  values: { cost_mode: "total", service_amount: 8000 },
  items: [{ id: "item-1", source: "suggested", jobItemId: "ji-1", itemKind: "supply", itemName: "Throttle cleaner", qty: 1, unitCost: 650 }],
} as unknown as MaintenanceLogLine;

const wo = (over: Partial<MaintenanceWorkOrder> = {}): MaintenanceWorkOrder =>
  ({
    id: "wo-old",
    vehicleId: "car-1",
    status: "completed",
    openedAt: "2026-11-30T10:00:00Z",
    performedAtDate: "2026-11-30",
    odometer: 195432,
    provider: "Whol-Hearted",
    currency: "JMD",
    templateId: null,
    logMode: "quick_job",
    notes: "note",
    invoiceUrl: null,
    discountAmount: 500,
    lines: [egr],
    ...over,
  }) as MaintenanceWorkOrder;

describe("editDraftFromWorkOrder", () => {
  it("fills the form from the saved service", () => {
    const { initialLog, target } = editDraftFromWorkOrder(wo());
    expect(initialLog.id).toBeUndefined();
    expect(initialLog).toMatchObject({
      vehicleId: "car-1",
      date: "2026-11-30",
      odo: 195432,
      provider: "Whol-Hearted",
      notes: "note",
      currency: "JMD",
      logMode: "quick_job",
    });
    expect(target).toEqual({ workOrderId: "wo-old", discount: 500 });
  });

  it("strips line and item ids but keeps the Not done yet link and amounts", () => {
    const line = editDraftFromWorkOrder(wo()).initialLog.lines![0] as unknown as Record<string, unknown>;
    expect(line.id).toBeUndefined();
    expect(line.lineTotal).toBeUndefined();
    expect(line.sortOrder).toBeUndefined();
    expect(line.fromFoundLineId).toBe("found-egr");
    expect(line.labor).toBe(8000);
    const items = line.items as Array<Record<string, unknown>>;
    expect(items[0].id).toBeUndefined();
    expect(items[0].itemName).toBe("Throttle cleaner");
    // the saved service itself is untouched
    expect(egr.id).toBe("line-egr");
  });

  it("leaves out removed jobs and Not done yet jobs that were already closed", () => {
    const lines = [
      egr,
      { ...egr, id: "gone", voidedAt: "2026-12-01T00:00:00Z" },
      { categoryName: "Brake pads", recommended: true, id: "f-open" },
      { categoryName: "Wipers", recommended: true, id: "f-closed", closedAt: "2026-12-01T00:00:00Z" },
    ] as unknown as MaintenanceLogLine[];
    const names = editDraftFromWorkOrder(wo({ lines })).initialLog.lines!.map((l) => l.categoryName);
    expect(names).toEqual(["EGR valve cleaning", "Brake pads"]);
  });

  it("no discount and no odometer stay empty", () => {
    const { initialLog, target } = editDraftFromWorkOrder(
      wo({ odometer: null, ...({ discountAmount: 0 } as object) }),
    );
    expect(initialLog.odo).toBeUndefined();
    expect(target.discount).toBe(0);
  });
});

describe("canEditService", () => {
  it("only finished, not removed services", () => {
    expect(canEditService({ status: "completed", voidedAt: null })).toBe(true);
    expect(canEditService({ status: "completed", voidedAt: "2026-12-01" })).toBe(false);
    expect(canEditService({ status: "in_progress", voidedAt: null })).toBe(false);
  });
});
