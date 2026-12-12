/**
 * Log service fixes found while logging a real invoice (12 Dec 2026):
 * Items used repeating jobs already in the service, same-day repeats, part money in Review,
 * and job search showing description-only hits next to a name match.
 */
import { describe, expect, it } from "vitest";
import { hideItemsLoggedAsJobs, type JobItem } from "./itemsUsed";
import { sameDayRepeats } from "./logServiceDialogModel";
import { searchLogServiceJobs } from "./LogServiceWhatWasDoneStep";
import { linePartsAmount, sumMaintenanceLogLines, type MaintenanceLogLine, type MaintenanceServiceCategory } from "../../../../types/maintenance";

const item = (p: Partial<JobItem> & Pick<JobItem, "linkId" | "kind" | "itemId" | "name">): JobItem => ({
  need: "usually",
  qtyHint: 1,
  note: null,
  sortOrder: 1,
  unitLabelOne: "each",
  unitLabelMany: "each",
  defaultFitMode: null,
  ...p,
});

const OIL_FILTER_JOB = "job-oil-filter";
const oilFilterPart = item({ linkId: "l1", kind: "part_type", itemId: OIL_FILTER_JOB, name: "Oil filter" });
const engineOilSupply = item({ linkId: "l2", kind: "supply", itemId: "sup-oil", name: "Engine Oil" });
const sealant = item({ linkId: "l3", kind: "supply", itemId: "sup-rtv", name: "RTV Gasket Sealant", need: "sometimes" });

describe("Items used never repeats a job already in this service", () => {
  it("hides a part that is its own job, and a supply named like a job in the service", () => {
    const jobs = [
      { id: OIL_FILTER_JOB, name: "Oil filter" },
      { id: "job-engine-oil", name: "Engine oil" },
    ];
    expect(hideItemsLoggedAsJobs([oilFilterPart, engineOilSupply, sealant], jobs).map((i) => i.name)).toEqual([
      "RTV Gasket Sealant",
    ]);
  });

  it("keeps everything when those jobs are not in the service", () => {
    const jobs = [{ id: "job-strainer", name: "Oil Pickup Strainer" }];
    expect(hideItemsLoggedAsJobs([oilFilterPart, engineOilSupply, sealant], jobs)).toHaveLength(3);
  });

  it("keeps an item already ticked on this line, so an edit never loses it", () => {
    const jobs = [{ id: OIL_FILTER_JOB, name: "Oil filter" }];
    expect(hideItemsLoggedAsJobs([oilFilterPart], jobs, new Set(["l1"]))).toEqual([oilFilterPart]);
  });
});

describe("Same job, same car, same day", () => {
  const rows = [
    { performed_at_date: "2026-11-30", vehicle_id: "car-1", category_id: "job-egr", category_name: "EGR Valve Cleaning" },
    { performed_at_date: "2026-12-01", vehicle_id: "car-1", category_id: "job-oil", category_name: "Engine oil" },
    { performed_at_date: "2026-11-30", vehicle_id: "car-2", category_id: "job-oil", category_name: "Engine oil" },
  ];
  const jobs = [
    { id: "job-egr", name: "EGR Valve Cleaning" },
    { id: "job-oil", name: "Engine oil" },
  ];

  it("names only jobs logged for this car on this day", () => {
    expect(sameDayRepeats(rows, "2026-11-30", "car-1", jobs)).toEqual(["EGR Valve Cleaning"]);
  });

  it("is empty when nothing matches", () => {
    expect(sameDayRepeats(rows, "2026-11-29", "car-1", jobs)).toEqual([]);
  });
});

describe("Review: part prices count as Items & parts", () => {
  const oil: MaintenanceLogLine = { categoryName: "Engine oil", qty: 1, unitPrice: 8000 } as MaintenanceLogLine;
  const strainer: MaintenanceLogLine = { categoryName: "Oil Pickup Strainer", labor: 28000 } as MaintenanceLogLine;
  const found: MaintenanceLogLine = { categoryName: "Brakes", qty: 1, unitPrice: 5000, recommended: true } as MaintenanceLogLine;

  it("is qty × unit price, never labour, never a found (not done yet) job", () => {
    expect(linePartsAmount(oil)).toBe(8000);
    expect(linePartsAmount(strainer)).toBe(0);
    expect(linePartsAmount(found)).toBe(0);
  });

  it("parts + labour still add up to the subtotal (6 lines of the 30 Nov invoice)", () => {
    const lines = [
      { categoryName: "Engine service labor", labor: 8000 },
      { categoryName: "Oil Pickup Strainer", labor: 28000 },
      { categoryName: "Engine oil", qty: 1, unitPrice: 8000 },
      { categoryName: "Oil filter", qty: 1, unitPrice: 600 },
      { categoryName: "Engine Air Filter", qty: 1, unitPrice: 1500 },
      { categoryName: "Cabin A/C Filter", qty: 1, unitPrice: 1200 },
    ] as MaintenanceLogLine[];
    const parts = lines.reduce((s, l) => s + linePartsAmount(l), 0);
    expect(parts).toBe(11300);
    expect(sumMaintenanceLogLines(lines) - parts).toBe(36000);
  });
});

describe("Job search: a name match hides description-only hits", () => {
  const cat = (p: Partial<MaintenanceServiceCategory> & { id: string; name: string }) =>
    ({ code: p.id, icon_key: "wrench", kind: "component", ...p }) as MaintenanceServiceCategory;
  const hvac = cat({ id: "sys_hvac", name: "HVAC", kind: "system" });
  const brakes = cat({ id: "sys_brakes", name: "Brakes", kind: "system" });
  const base = {
    systems: [hvac, brakes],
    pickableGroups: [hvac, brakes],
    packages: [],
    dueOps: [],
    jobs: [
      cat({ id: "cabin_filter", name: "Cabin A/C Filter", parent_id: "sys_hvac" }),
      cat({ id: "handbrake", name: "Handbrake lever", parent_id: "sys_brakes", description: "The lever inside the cabin" }),
    ],
  };

  it("'Cabin' finds Cabin A/C Filter, not the handbrake", () => {
    expect(searchLogServiceJobs({ ...base, query: "cabin" }).map((h) => h.categoryId)).toEqual(["cabin_filter"]);
  });

  it("a description word still finds a job when no name matches", () => {
    expect(searchLogServiceJobs({ ...base, query: "lever inside" }).map((h) => h.categoryId)).toContain("handbrake");
  });
});
