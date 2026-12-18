/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundWorkItem, MaintenanceServiceCategory } from "../../../types/maintenance";
import { MaintenanceSaveError } from "../../../services/maintenanceSaveError";

const apiMock = vi.hoisted(() => ({
  setFoundQuote: vi.fn(),
  createWorkOrder: vi.fn(),
  listMaintenanceCategories: vi.fn(),
  listMaintenanceSystems: vi.fn(),
  getSystemSections: vi.fn(),
  findParts: vi.fn(),
  partsLookup: vi.fn(),
  submitPartFitFeedback: vi.fn(),
  createWarrantyClaim: vi.fn(),
  checkMaintenanceOdometer: vi.fn(),
}));
vi.mock("../../../services/api", () => ({ api: apiMock }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { DoneJobDialog, EditQuoteDialog } from "./FoundJobDialogs";
import { doneMissing, editedQuote, moneyFromQuote, type DoneForm } from "./foundJobForms";

const egr: FoundWorkItem = {
  lineId: "line-egr",
  workOrderId: "wo-1",
  vehicleId: "car-1",
  jobId: "egr",
  jobName: "EGR Valve Cleaning",
  systemName: "Engine",
  note: null,
  foundDate: "2026-08-22",
  daysWaiting: 102,
  garage: "Whol-Hearted Car Service Ltd",
  inspectionJobName: "Inspection / diagnostic fee",
  jobIsPart: false,
  quoteAmount: 8000,
};

const egrCat = {
  id: "egr",
  code: "egr_valve_cleaning",
  name: "EGR Valve Cleaning",
  parent_id: "sys-engine",
  is_part: false,
  default_action: "clean",
  field_schema: { fields: [] },
} as unknown as MaintenanceServiceCategory;
const engine = { id: "sys-engine", code: "sys_engine", name: "Engine" } as unknown as MaintenanceServiceCategory;
const cleaner = {
  linkId: "ji-1",
  kind: "supply",
  itemId: "sup-egr",
  name: "EGR & Carbon Cleaner",
  need: "usually",
  qtyHint: 1,
  note: null,
  sortOrder: 1,
  unitLabelOne: "can",
  unitLabelMany: "cans",
  defaultFitMode: null,
};
const brakeCleaner = { ...cleaner, linkId: "ji-2", itemId: "sup-brake", name: "Brake Cleaner", need: "sometimes", sortOrder: 2 };

beforeEach(() => {
  Object.values(apiMock).forEach((f) => f.mockReset());
  Object.values(toastMock).forEach((f) => f.mockReset());
  apiMock.listMaintenanceCategories.mockResolvedValue({ items: [egrCat] });
  apiMock.listMaintenanceSystems.mockResolvedValue({ items: [engine] });
  apiMock.getSystemSections.mockResolvedValue({
    groups: [],
    otherJobs: [{ id: "egr", items: [cleaner, brakeCleaner] }],
    serviceItemsEnabled: true,
  });
  apiMock.checkMaintenanceOdometer.mockResolvedValue({ expected: null, before: null, after: null, isAnomaly: false, anomalyReason: null });
});

describe("Edit quote overlay", () => {
  it("fills the quote and note, saves the new price and note on that job only", async () => {
    apiMock.setFoundQuote.mockResolvedValue({ lineId: "line-egr", quoteAmount: 9500 });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(<EditQuoteDialog item={{ ...egr, note: "Sticking" }} onClose={onClose} onSaved={onSaved} onConflict={vi.fn()} />);
    const dialog = screen.getByTestId("found-edit-quote-dialog");
    expect(within(dialog).getByTestId("found-job-price")).toHaveValue("8000");
    expect(within(dialog).getByTestId("found-edit-quote-note")).toHaveValue("Sticking");
    fireEvent.change(within(dialog).getByTestId("found-job-price"), { target: { value: "9500" } });
    fireEvent.change(within(dialog).getByTestId("found-edit-quote-note"), { target: { value: "Very dirty" } });
    expect(within(dialog).getByTestId("found-edit-quote-total")).toHaveTextContent("J$9,500.00");
    fireEvent.click(within(dialog).getByTestId("found-edit-quote-save"));
    await waitFor(() => expect(apiMock.setFoundQuote).toHaveBeenCalled());
    expect(apiMock.setFoundQuote).toHaveBeenCalledWith("line-egr", {
      quote: 9500,
      quoteDetail: { values: { cost_mode: "total", service_amount: 9500 } },
      note: "Very dirty",
    });
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("a bad amount is marked and Save stays off", () => {
    render(<EditQuoteDialog item={egr} onClose={vi.fn()} onSaved={vi.fn()} onConflict={vi.fn()} />);
    fireEvent.change(screen.getByTestId("found-job-price"), { target: { value: "abc" } });
    expect(screen.getByText("Enter an amount like 8000")).toBeTruthy();
    expect(screen.getByTestId("found-edit-quote-save")).toBeDisabled();
  });

  it("someone else already closed the job: the overlay closes and the list says so", async () => {
    apiMock.setFoundQuote.mockRejectedValue(new MaintenanceSaveError(409, { code: "found_line_not_open" }, "x"));
    const onConflict = vi.fn();
    render(<EditQuoteDialog item={egr} onClose={vi.fn()} onSaved={vi.fn()} onConflict={onConflict} />);
    fireEvent.click(screen.getByTestId("found-edit-quote-save"));
    await waitFor(() => expect(onConflict).toHaveBeenCalled());
  });
});

describe("Done overlay", () => {
  it("prefills date, garage and the quote; lists what's missing; saves one done job that closes the waiting line", async () => {
    apiMock.createWorkOrder.mockResolvedValue({ item: { id: "wo-9", lines: [{ id: "l1" }] }, ledgerPosted: true });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    apiMock.checkMaintenanceOdometer.mockImplementation(async ({ reading }: { reading: number }) =>
      reading === 84200
        ? {
            expected: 85000,
            before: { reading: 84200, recordedAt: "2026-11-29T10:00:00Z", sourceLabel: "fuel fill log" },
            after: null,
            isAnomaly: true,
            anomalyReason: "low",
          }
        : { expected: 85000, before: null, after: null, isAnomaly: false, anomalyReason: null },
    );
    render(
      <DoneJobDialog item={egr} lastOdometer={84200} onClose={onClose} onSaved={onSaved} onConflict={vi.fn()} carName="Toyota Roomy · 5179KZ" />,
    );
    const dialog = screen.getByTestId("found-done-dialog");
    expect(dialog).toHaveTextContent("Confirm EGR Valve Cleaning is done");
    await waitFor(() => expect(screen.getByTestId("found-done-odo")).toBeTruthy());
    expect(screen.getByTestId("found-done-garage")).toHaveValue("Whol-Hearted Car Service Ltd");
    expect(screen.getByTestId("found-job-price")).toHaveValue("8000");
    expect(screen.getByText("Quote was J$8,000.00")).toBeTruthy();
    // Starts on the last reading (like Log service), which doesn't fit today: the same Check reading box shows.
    expect(screen.getByTestId("found-done-odo")).toHaveValue("84200");
    await waitFor(() => expect(screen.getByTestId("found-done-odo-check")).toBeTruthy());
    expect(apiMock.checkMaintenanceOdometer).toHaveBeenCalledWith({ vehicleId: "car-1", date: expect.any(String), reading: 84200 });
    expect(screen.getByTestId("found-done-odo-expected")).toHaveTextContent("Expected ~85,000 km for this time period");
    // Items used from Dominion: the usual cleaner is suggested, never ticked for you.
    expect(screen.getByText("EGR & Carbon Cleaner")).toBeTruthy();
    const missing = screen.getByTestId("found-done-missing");
    expect(missing).toHaveTextContent("Check the odometer reading");
    expect(missing).toHaveTextContent("Usually needs EGR & Carbon Cleaner. Not ticked.");
    expect(screen.getByTestId("found-done-save")).toBeDisabled();

    // Tap the best guess: the box fills, the check runs again and clears.
    fireEvent.click(screen.getByTestId("odo-pick-expected"));
    expect(screen.getByTestId("found-done-odo")).toHaveValue("85000");
    await waitFor(() => expect(screen.queryByTestId("found-done-odo-check")).toBeNull());
    expect(missing).not.toHaveTextContent("Check the odometer reading");
    // A reminder never stops the save.
    expect(screen.getByTestId("found-done-save")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("found-done-save"));
    await waitFor(() => expect(apiMock.createWorkOrder).toHaveBeenCalled());
    const body = apiMock.createWorkOrder.mock.calls[0][0];
    expect(body).toMatchObject({
      vehicleId: "car-1",
      status: "in_progress",
      odometer: 85000,
      provider: "Whol-Hearted Car Service Ltd",
      completeNow: true,
      logMode: "quick_job",
    });
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]).toMatchObject({
      categoryId: "egr",
      categoryName: "EGR Valve Cleaning",
      systemId: "sys-engine",
      fromFoundLineId: "line-egr",
      labor: 8000,
      values: { cost_mode: "total", service_amount: 8000 },
    });
    expect(typeof body.idempotencyKey).toBe("string");
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("no reading on file: the odometer starts empty and must be filled; Keep it anyway clears the check", async () => {
    apiMock.checkMaintenanceOdometer.mockResolvedValue({
      expected: 90000,
      before: null,
      after: null,
      isAnomaly: true,
      anomalyReason: "high",
    });
    render(<DoneJobDialog item={egr} onClose={vi.fn()} onSaved={vi.fn()} onConflict={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId("found-done-odo")).toBeTruthy());
    expect(screen.getByTestId("found-done-odo")).toHaveValue("");
    expect(screen.getByTestId("found-done-missing")).toHaveTextContent("Add the odometer reading");
    fireEvent.change(screen.getByTestId("found-done-odo"), { target: { value: "120000" } });
    const check = await screen.findByTestId("found-done-odo-check");
    fireEvent.click(within(check).getByRole("button", { name: /Keep 120,000 km anyway/ }));
    expect(screen.queryByTestId("found-done-odo-check")).toBeNull();
    expect(screen.getByTestId("found-done-save")).not.toBeDisabled();
  });

  it("the job can't be loaded: error box with Try again and Open full form", async () => {
    apiMock.listMaintenanceCategories.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ items: [egrCat] });
    const onOpenFullForm = vi.fn();
    render(<DoneJobDialog item={egr} onClose={vi.fn()} onSaved={vi.fn()} onConflict={vi.fn()} onOpenFullForm={onOpenFullForm} />);
    const err = await screen.findByTestId("found-done-error");
    expect(err).toHaveTextContent("Couldn't load this job");
    fireEvent.click(within(err).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("found-done-odo")).toBeTruthy());
    fireEvent.click(screen.getByTestId("found-done-full"));
    expect(onOpenFullForm).toHaveBeenCalledWith(egr);
  });
});

describe("foundJobForms", () => {
  it("a part quote splits into part price and labour (hours × rate)", () => {
    const m = moneyFromQuote({
      jobIsPart: true,
      quoteAmount: 30000,
      quoteDetail: { values: { qty: 1, unit_price: 22000 }, laborHours: 2, laborRate: 4000 },
    });
    expect(m).toEqual({ price: "", partPrice: "22000", labour: "8000" });
  });

  it("editing a part quote keeps its items and makes the labour a plain amount", () => {
    const item = {
      jobName: "Wheel bearing",
      jobIsPart: true,
      quoteAmount: 30000,
      quoteDetail: {
        values: { qty: 2, unit_price: 10000 },
        laborHours: 2,
        laborRate: 4000,
        items: [{ source: "other", itemKind: "other", itemName: "Grease", unitLabelOne: "tub", unitLabelMany: "tubs", brand: "", qty: "1", unitCost: "500" }],
      },
    } as unknown as FoundWorkItem;
    const r = editedQuote(item, { price: "", partPrice: "11000", labour: "6000" });
    expect(r.quoteDetail.values).toMatchObject({ qty: 2, unit_price: 11000, labor: 6000 });
    expect(r.quoteDetail.laborHours).toBeNull();
    expect(r.quoteDetail.items).toHaveLength(1);
    expect(r.quote).toBe(2 * 11000 + 6000 + 500);
  });

  it("missing list: only date, odometer and bad amounts stop the save", () => {
    const form: DoneForm = {
      date: "",
      odo: "",
      garage: "",
      money: { price: "", partPrice: "", labour: "" },
      brand: "",
      partNumber: "",
      partId: null,
      partConfirmedFit: false,
      items: [],
      note: "",
    };
    const rows = doneMissing({ jobIsPart: true, quoteDetail: null }, form, { odoNeedsCheck: false, jobItems: [], line: null });
    expect(rows.filter((r) => r.blocks).map((r) => r.key)).toEqual(["date", "odo"]);
    expect(rows.filter((r) => !r.blocks).map((r) => r.key)).toEqual(["price", "part"]);
  });
});
