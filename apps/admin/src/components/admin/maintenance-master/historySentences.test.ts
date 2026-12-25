import { describe, expect, it } from "vitest";
import { buildHistoryEntries, initials, type HistoryNames } from "./historySentences";

const names: HistoryNames = {
  job: (id) => ({ j1: "Spark Plugs", j2: "Ignition coil", j3: "Fuel Pressure Test" } as Record<string, string>)[String(id)] ?? "a job",
  group: (id) => ({ eng: "Engine" } as Record<string, string>)[String(id)] ?? "a group",
  section: (id) => ({ s1: "Fuel System", s2: "Ignition System" } as Record<string, string>)[String(id)] ?? "a section",
};
const row = (entity_table: string, old_row: object, new_row: object, created_at = "2026-11-10T14:32:00Z") => ({
  id: `${entity_table}-${created_at}-${JSON.stringify(new_row)}`,
  entity_table,
  old_row,
  new_row,
  created_at,
  actor: "u1",
  actor_label: "Deeki T",
});

describe("History sentences (DM5)", () => {
  it("job added / retired / restored / renamed / edited", () => {
    const e = buildHistoryEntries(
      [
        row("maintenance_service_categories", {}, { kind: "component", name: "Fuel Pressure Test", parent_id: "eng" }),
        row("maintenance_service_categories", { kind: "component", name: "Fuel Pressure Test", status: "active" }, { kind: "component", name: "Fuel Pressure Test", status: "retired" }),
        row("maintenance_service_categories", { kind: "component", name: "A", status: "retired" }, { kind: "component", name: "A", status: "active" }),
        row("maintenance_service_categories", { kind: "component", name: "Old" }, { kind: "component", name: "New" }),
        row("maintenance_service_categories", { kind: "component", name: "Throttle Body Cleaning", description: "x" }, { kind: "component", name: "Throttle Body Cleaning", description: "y" }),
      ],
      names,
    ).map((x) => x.sentence);
    expect(e).toContain("Deeki T added Fuel Pressure Test to Engine.");
    expect(e).toContain("Deeki T retired Fuel Pressure Test.");
    expect(e).toContain("Deeki T restored A.");
    expect(e).toContain("Deeki T renamed Old to New.");
    expect(e).toContain("Deeki T changed Throttle Body Cleaning's description.");
  });

  it("skips group (system) rows and empty updates", () => {
    const e = buildHistoryEntries([row("maintenance_service_categories", { kind: "system", name: "Engine", icon_key: "oil" }, { kind: "system", name: "Engine", icon_key: "gears" })], names);
    expect(e).toEqual([]);
  });

  it("merges a saved section list into one sentence", () => {
    const t = "2026-11-10T14:15:00.100Z";
    const e = buildHistoryEntries(
      [
        row("maintenance_job_section_members", { section_id: "s1", category_id: "j1" }, {}, t),
        row("maintenance_job_section_members", {}, { section_id: "s1", category_id: "j1" }, t),
        row("maintenance_job_section_members", {}, { section_id: "s1", category_id: "j3" }, t),
      ],
      names,
    ).map((x) => x.sentence);
    expect(e).toEqual(["Deeki T put Fuel Pressure Test in Fuel System."]);
  });

  it("a pure reorder says reordered", () => {
    const t = "2026-11-10T09:20:00Z";
    const e = buildHistoryEntries(
      [
        row("maintenance_job_section_members", { section_id: "s2", category_id: "j1" }, {}, t),
        row("maintenance_job_section_members", {}, { section_id: "s2", category_id: "j1" }, t),
      ],
      names,
    );
    expect(e[0].sentence).toBe("Deeki T reordered the jobs in Ignition System.");
  });

  it("also-do links and schedules", () => {
    const e = buildHistoryEntries(
      [
        row("maintenance_job_relations", {}, { from_category_id: "j1", to_category_id: "j2", note: "Same access" }),
        row("maintenance_task_templates", {}, { task_name: "Brake Fluid", interval_km: 40000, interval_months: 24 }),
      ],
      names,
    ).map((x) => x.sentence);
    expect(e).toContain("Deeki T added 'also do': Spark Plugs → Ignition coil ('Same access').");
    expect(e.some((s) => s.startsWith("Deeki T created Brake Fluid schedule: 40,000 km"))).toBe(true);
  });

  it("never mentions Fleet cars", () => {
    const e = buildHistoryEntries([{ ...row("maintenance_task_templates", { task_name: "Oil", interval_km: 5000 }, { task_name: "Oil", interval_km: 7500 }), cars_updated: 2 }], names);
    expect(e[0].sentence).not.toMatch(/car/i);
  });

  it("supplies and May need links (S14)", () => {
    const n: HistoryNames = { ...names, supply: (id) => ({ s1: "Brake Cleaner" } as Record<string, string>)[String(id)] ?? "a supply" };
    const e = buildHistoryEntries(
      [
        row("maintenance_supply", {}, { name: "Brake Cleaner" }, "2026-11-10T14:39:00Z"),
        row("maintenance_supply", { name: "Throttle body cleaner", status: "active" }, { name: "Throttle Body Cleaner", status: "active" }, "2026-11-10T14:38:00Z"),
        row("maintenance_supply", { name: "Brake Cleaner", status: "active" }, { name: "Brake Cleaner", status: "retired" }, "2026-11-10T14:37:00Z"),
        row("maintenance_supply", { name: "Brake Cleaner", family: "workshop" }, { name: "Brake Cleaner", family: "cleaner" }, "2026-11-10T14:36:00Z"),
        row("maintenance_job_item", {}, { job_id: "j1", supply_id: "s1", need: "usually" }, "2026-11-10T14:35:00Z"),
        row("maintenance_job_item", { job_id: "j1", supply_id: "s1", need: "usually", removed_at: null }, { job_id: "j1", supply_id: "s1", need: "usually", removed_at: "2026-11-10T14:34:00Z" }, "2026-11-10T14:34:00Z"),
        row("maintenance_job_item", { job_id: "j1", supply_id: "s1", need: "usually", qty_hint: 1 }, { job_id: "j1", supply_id: "s1", need: "sometimes", qty_hint: 2 }, "2026-11-10T14:33:00Z"),
      ],
      n,
    );
    expect(e.map((x) => x.sentence)).toEqual([
      "Deeki T added supply Brake Cleaner.",
      "Deeki T renamed supply Throttle body cleaner to Throttle Body Cleaner.",
      "Deeki T retired supply Brake Cleaner.",
      "Deeki T changed supply Brake Cleaner's family.",
      "Deeki T put Brake Cleaner on Spark Plugs's May need (Usually).",
      "Deeki T took Brake Cleaner off Spark Plugs's May need.",
      "Deeki T changed Brake Cleaner on Spark Plugs's May need: how often, usual quantity.",
    ]);
    expect(e.map((x) => x.kind)).toEqual(["supply", "supply", "supply", "supply", "may_need", "may_need", "may_need"]);
  });
  it("initials", () => {
    expect(initials("Deeki T")).toBe("DT");
    expect(initials("Roam setup")).toBe("RS");
  });

  it("shows a schedule change in words, and never an id", () => {
    const e = buildHistoryEntries([row("maintenance_task_templates",
      { id: "r1", task_name: "Oil", interval_km: 5000, source_type: "roam_policy", confidence: "uncertain", manual_id: null, severe_interval_km: null },
      { id: "r1", task_name: "Oil", interval_km: 7500, source_type: "maker_manual", confidence: "confirmed", manual_id: "11111111-2222-3333-4444-555555555555", severe_interval_km: 3750 })], names)[0];
    expect(e.sentence).toBe("Deeki T changed Oil from 5,000 km to 7,500 km.");
    expect(e.entityId).toBe("r1");
    expect(e.changes).toEqual([
      { field: "km", before: "5,000 km", after: "7,500 km" },
      { field: "source", before: "Roam", after: "Car maker" },
      { field: "how sure", before: "Not sure", after: "Checked" },
      { field: "hard use km", before: "", after: "3,750 km" },
    ]);
  });
});
