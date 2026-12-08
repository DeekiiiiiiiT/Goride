import { describe, expect, it } from "vitest";
import type { Job, JobsPayload, MayNeedItem, Supply } from "../jobs/jobsApi";
import {
  familyCards,
  familyOf,
  filterSupplies,
  loggedLine,
  needSplit,
  qtyWithUnit,
  supplyStats,
  supplySymbol,
  usedOnCounts,
  usedOnGroups,
} from "./supplyModel";

const link = (itemId: string, need: "usually" | "sometimes", linkId = `${itemId}-l`): MayNeedItem => ({
  linkId,
  kind: "supply",
  itemId,
  name: itemId,
  need,
  qtyHint: 1,
  note: null,
  sortOrder: 10,
  itemRetired: false,
});

const job = (id: string, group: string, items: MayNeedItem[], status: "active" | "retired" = "active"): Job =>
  ({
    id,
    code: id,
    opCode: null,
    name: id,
    description: "d",
    iconKey: "wrench",
    isPart: true,
    defaultAction: "replace",
    homeGroupId: group,
    status,
    used: false,
    alsoDo: [],
    suggestedBy: [],
    items,
  }) as Job;

const supply = (id: string, family: string, extra: Partial<Supply> = {}): Supply => ({
  id,
  code: `SUP-${id}`,
  name: id,
  description: `${id} description`,
  iconKey: "spray_can",
  unitId: "u-can",
  unitCode: "can",
  status: "active",
  family,
  usedOnJobs: 0,
  ...extra,
});

const data = (jobs: Job[], supplies: Supply[]): JobsPayload =>
  ({
    groups: [
      { id: "g-brakes", name: "Brakes" },
      { id: "g-engine", name: "Engine" },
    ],
    sectionGroups: [],
    jobs,
    supplies,
    units: [],
  }) as unknown as JobsPayload;

const supplies = [
  supply("Brake Cleaner", "cleaner", { loggedCount: 0 }),
  supply("Degreaser", "cleaner", { loggedCount: 2 }),
  supply("Starting Fluid", "workshop"),
  supply("Penetrating Oil", "grease_lube", { loggedCount: 1 }),
  supply("Tire Valve Stem", "tire_wheel", { status: "retired" }),
];
const jobs = [
  job("Brake pads", "g-brakes", [link("Brake Cleaner", "usually"), link("Penetrating Oil", "sometimes")]),
  job("Brake hose", "g-brakes", [link("Brake Cleaner", "sometimes")]),
  job("Brake caliper", "g-brakes", [link("Brake Cleaner", "usually"), link("Penetrating Oil", "usually")]),
  job("Head Gasket", "g-engine", [link("Brake Cleaner", "usually"), link("Degreaser", "usually")]),
  // A retired job never counts (S17).
  job("Old job", "g-engine", [link("Starting Fluid", "usually"), link("Brake Cleaner", "usually")], "retired"),
];
const d = data(jobs, supplies);
const used = usedOnCounts(d);

describe("supply families and icons", () => {
  it("reads the family, missing family = workshop", () => {
    expect(familyOf(supplies[0]).label).toBe("Cleaners & solvents");
    expect(familyOf({ family: undefined }).key).toBe("workshop");
    expect(familyOf({ family: "nonsense" }).key).toBe("workshop");
  });
  it("maps supply icon keys, old job keys still draw", () => {
    expect(supplySymbol("spray_can")).toBe("cleaning_services");
    expect(supplySymbol("grease_tub")).toBe("takeout_dining");
    expect(typeof supplySymbol("wind")).toBe("string");
  });
});

describe("used-on counts (S17: active jobs only)", () => {
  it("counts active jobs only", () => {
    expect(used.get("Brake Cleaner")).toBe(4);
    expect(used.get("Starting Fluid") ?? 0).toBe(0);
  });
});

describe("supplyStats", () => {
  it("counts active, retired, on no job, most used, times logged, per family", () => {
    const s = supplyStats(supplies, used);
    expect(s.active).toBe(4);
    expect(s.retired).toBe(1);
    expect(s.onNoJob).toBe(1);
    expect(s.mostUsed).toEqual({ name: "Brake Cleaner", jobs: 4 });
    expect(s.timesLogged).toBe(3);
    expect(s.byFamily.cleaner).toBe(2);
    expect(s.byFamily.tire_wheel).toBe(0);
  });
});

describe("filterSupplies", () => {
  it("All = active only, A–Z", () => {
    expect(filterSupplies(supplies, used, "all", "").map((s) => s.name)).toEqual([
      "Brake Cleaner",
      "Degreaser",
      "Penetrating Oil",
      "Starting Fluid",
    ]);
  });
  it("family pill, On no job, Retired", () => {
    expect(filterSupplies(supplies, used, "cleaner", "").map((s) => s.name)).toEqual(["Brake Cleaner", "Degreaser"]);
    expect(filterSupplies(supplies, used, "no_job", "").map((s) => s.name)).toEqual(["Starting Fluid"]);
    expect(filterSupplies(supplies, used, "retired", "").map((s) => s.name)).toEqual(["Tire Valve Stem"]);
  });
  it("search matches name, code and description", () => {
    expect(filterSupplies(supplies, used, "all", "degre").map((s) => s.name)).toEqual(["Degreaser"]);
    expect(filterSupplies(supplies, used, "all", "SUP-Starting").map((s) => s.name)).toEqual(["Starting Fluid"]);
    expect(filterSupplies(supplies, used, "all", "oil description").map((s) => s.name)).toEqual(["Penetrating Oil"]);
  });
});

describe("familyCards", () => {
  it("keeps family order, drops empty families, most used first", () => {
    const cards = familyCards(filterSupplies(supplies, used, "all", ""), used);
    expect(cards.map((c) => c.family.key)).toEqual(["cleaner", "grease_lube", "workshop"]);
    expect(cards[0].rows.map((s) => s.name)).toEqual(["Brake Cleaner", "Degreaser"]);
  });
});

describe("usedOnGroups", () => {
  it("groups by job group A–Z; Usually first, then name", () => {
    const groups = usedOnGroups(d, "Brake Cleaner");
    expect(groups.map((g) => [g.groupName, g.rows.map((r) => r.job.name)])).toEqual([
      ["Brakes", ["Brake caliper", "Brake pads", "Brake hose"]],
      ["Engine", ["Head Gasket"]],
    ]);
    expect(needSplit(groups)).toEqual({ usually: 3, sometimes: 1 });
  });
});

describe("labels", () => {
  it("qty with unit", () => {
    expect(qtyWithUnit(1, "can", "cans")).toBe("1 can");
    expect(qtyWithUnit(2, "can", "cans")).toBe("2 cans");
    expect(qtyWithUnit(null, "can", "cans")).toBe("1 can");
    expect(qtyWithUnit(1.5, "litre", "litres")).toBe("1.5 litres");
  });
  it("logged line", () => {
    expect(loggedLine({ loggedCount: 0 })).toMatch(/^Not logged by a mechanic yet/);
    expect(loggedLine({ loggedCount: 1, lastLoggedAt: "2026-11-15T00:42:16Z" })).toBe(
      "Logged 1 time by mechanics · last on 14 Nov.",
    );
    expect(loggedLine({ loggedCount: 3, lastLoggedAt: null })).toBe("Logged 3 times by mechanics.");
  });
});
