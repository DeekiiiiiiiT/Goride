import { describe, expect, it } from "vitest";
import { buildKeyPartRows } from "./keyPartsRows";
import {
  areaOpenFindParams,
  findAreaSystem,
  keyPartOpenFindParams,
  keyPartOpenTarget,
  normalizePartName,
  partNamesMatch,
  type PartsBrowseLike,
} from "./partsOpenTarget";

/** Browse shape and real names from the Dominion parts catalogue (a small slice). */
const browse: PartsBrowseLike = {
  systems: [
    {
      id: "sys-engine",
      plainName: "Engine",
      components: [
        { id: "cmp-oil-filter", plainName: "Oil filter", name: "Engine oil & filter", opCode: "ENG-OIL" },
        { id: "cmp-spark", plainName: "Spark plugs", opCode: "ENG-SPARK" },
        { id: "cmp-therm", plainName: "Thermostat", opCode: "ENG-THERM" },
      ],
    },
    {
      id: "sys-filters",
      plainName: "Filters",
      components: [{ id: "cmp-air", plainName: "Air filter", opCode: "FILT-AIR" }],
    },
    {
      id: "sys-brakes",
      plainName: "Brakes",
      components: [
        { id: "cmp-pads", plainName: "Brake pads", opCode: "BRK-PADS" },
        { id: "cmp-rotor", plainName: "Brake rotor", opCode: "BRK-ROTOR" },
      ],
    },
    {
      id: "sys-fluids",
      plainName: "Fluids",
      components: [{ id: "cmp-oil", plainName: "Engine oil", opCode: "FLD-ENG-OIL" }],
    },
    {
      id: "sys-belts",
      plainName: "Belts & hoses",
      components: [{ id: "cmp-belt", plainName: "Drive belt", opCode: "BELT-SERP" }],
    },
    {
      id: "sys-lighting",
      plainName: "Lighting & visibility",
      components: [{ id: "cmp-wiper", plainName: "Wiper blades", opCode: "LGT-WIPER" }],
    },
    {
      id: "sys-susp",
      plainName: "Suspension & steering",
      components: [{ id: "cmp-shock", plainName: "Shock absorber", opCode: "SUS-SHOCK" }],
    },
    {
      id: "sys-hvac",
      plainName: "HVAC",
      components: [{ id: "cmp-cabin", plainName: "Cabin filter", name: "Cabin A/C Filter", opCode: "HVAC-CABIN" }],
    },
    {
      id: "sys-tires",
      plainName: "Tires & wheels",
      components: [{ id: "cmp-tire", plainName: "Tires", opCode: "TIRE-REPL" }],
    },
    {
      id: "sys-trans",
      plainName: "Transmission",
      components: [{ id: "cmp-trans", plainName: "Transmission fluid", opCode: "TRN-FLUID" }],
    },
    {
      id: "sys-old",
      name: "Legacy & old",
      components: [{ id: "cmp-old", name: "Old part", opCode: "OLD-1" }],
    },
    {
      id: "sys-battery",
      plainName: "Battery & electrical",
      components: [{ id: "cmp-battery", plainName: "Battery", opCode: "ELEC-BATT" }],
    },
  ],
};

/** The Find parts address the tab builds today for this car. */
const base = { fp: "car", make: "Toyota", model: "Roomy", car: "car-123" };

describe("part name matching", () => {
  it("reads names trimmed, case-insensitive and with & written as and", () => {
    expect(normalizePartName("  Belts & Hoses  ")).toBe("belts and hoses");
    expect(normalizePartName("Belts&hoses")).toBe("belts and hoses");
    expect(normalizePartName("  BRAKE   PADS ")).toBe("brake pads");
    expect(normalizePartName(null)).toBe("");
  });

  it.each([
    ["Brake pads", "Brake pads", true],
    ["  brake   PADS ", "Brake pads", true],
    ["Belts & hoses", "Belts and hoses", true],
    ["Belts&hoses", "Belts and hoses", true],
    ["Suspension & steering", "Suspension and steering", true],
    ["Shock absorbers", "Shock absorber", true],
    ["Brake pad", "Brake pads", true],
    ["Batteries", "Battery", true],
    ["Boxes", "Box", true],
    ["Brake pads", "Brake shoes", false],
    ["Engine oil", "Engine oil & filter", false],
    ["", "Brakes", false],
    ["   ", "   ", false],
    [null, "Brakes", false],
  ])("%s and %s match: %s", (left, right, expected) => {
    expect(partNamesMatch(left, right)).toBe(expected);
  });
});

describe("area card Open", () => {
  it.each([
    ["Brakes", "sys-brakes"],
    ["  brakes  ", "sys-brakes"],
    ["Belt and hose", "sys-belts"],
    ["Suspension and steering", "sys-susp"],
    ["Tires & wheels", "sys-tires"],
    ["Battery and electrical", "sys-battery"],
    ["Legacy and old", "sys-old"],
    ["HVAC", "sys-hvac"],
  ])("area %s lands on system %s", (areaName, systemId) => {
    expect(findAreaSystem(browse, areaName)?.id).toBe(systemId);
  });

  it("a matched area adds only the system id to this car's page", () => {
    const params = areaOpenFindParams(base, browse, "Brakes");
    expect(params).toEqual({ ...base, area: "sys-brakes" });
    expect(params.fp).toBe("car");
    expect(base).not.toHaveProperty("area");
  });

  it.each(["Exhaust", "", "   "])("an area with no match (%s) opens this car's page with no area", (areaName) => {
    expect(findAreaSystem(browse, areaName)).toBeUndefined();
    expect(areaOpenFindParams(base, browse, areaName)).toEqual(base);
  });

  it("browse still loading, failed or empty falls back to this car's page with no area", () => {
    expect(areaOpenFindParams(base, undefined, "Brakes")).toEqual(base);
    expect(areaOpenFindParams(base, null, "Brakes")).toEqual(base);
    expect(areaOpenFindParams(base, { systems: [] }, "Brakes")).toEqual(base);
    expect(areaOpenFindParams(base, { systems: [{ id: "sys-empty", plainName: "Brakes" }] }, "Brakes")).toEqual({
      ...base,
      area: "sys-empty",
    });
  });
});

describe("key part row Open", () => {
  it("a matched key part opens its component's part page on this car", () => {
    expect(keyPartOpenFindParams(base, browse, "Brake pads", "BRK-PADS")).toEqual({
      ...base,
      fp: "part",
      part: "cmp-pads",
    });
  });

  it("matches case-insensitively, ignores spacing and handles the plural label", () => {
    expect(keyPartOpenFindParams(base, browse, "  THERMOSTAT ", "ENG-THERM")).toEqual({
      ...base,
      fp: "part",
      part: "cmp-therm",
    });
    expect(keyPartOpenFindParams(base, browse, "Shock absorbers", "SUS-SHOCK")).toEqual({
      ...base,
      fp: "part",
      part: "cmp-shock",
    });
    expect(keyPartOpenTarget(browse, "Old part", "OLD-1")).toEqual({ kind: "part", componentId: "cmp-old" });
  });

  it("matches the component name even when the row's op code belongs to another component", () => {
    // Key row "Engine oil" sends op code ENG-OIL, which is the Engine's "Oil filter";
    // the name matches Fluids' "Engine oil" (FLD-ENG-OIL).
    expect(keyPartOpenTarget(browse, "Engine oil", "ENG-OIL")).toEqual({ kind: "part", componentId: "cmp-oil" });
  });

  it("the op code picks the right namesake when two systems have a component with the same name", () => {
    const twoPads: PartsBrowseLike = {
      systems: [
        { id: "sys-front", plainName: "Front", components: [{ id: "cmp-front", plainName: "Brake pads", opCode: "FRONT-PADS" }] },
        { id: "sys-rear", plainName: "Rear", components: [{ id: "cmp-rear", plainName: "Brake pads", opCode: "REAR-PADS" }] },
      ],
    };
    expect(keyPartOpenTarget(twoPads, "Brake pads", "REAR-PADS")).toEqual({ kind: "part", componentId: "cmp-rear" });
    expect(keyPartOpenTarget(twoPads, "Brake pads", "UNKNOWN")).toEqual({ kind: "part", componentId: "cmp-front" });
  });

  it("every key part row (real labels and op codes) resolves to its catalogue component", () => {
    const expected: Record<string, string> = {
      "Engine oil": "cmp-oil",
      "Spark plugs": "cmp-spark",
      Thermostat: "cmp-therm",
      "Air filter": "cmp-air",
      "Cabin filter": "cmp-cabin",
      "Brake pads": "cmp-pads",
      "Drive belt": "cmp-belt",
      "Wiper blades": "cmp-wiper",
      "Brake rotors": "cmp-rotor",
      "Oil filter": "cmp-oil-filter",
      "Shock absorbers": "cmp-shock",
    };
    const rows = buildKeyPartRows([], { powertrain: "ice", fuel: "petrol" });
    expect(rows).toHaveLength(Object.keys(expected).length);
    for (const row of rows) {
      expect(keyPartOpenTarget(browse, row.label, row.opCode), row.label).toEqual({
        kind: "part",
        componentId: expected[row.label],
      });
    }
  });

  it("when the name matches nothing but the op code tells its system, it falls back to that system's area", () => {
    expect(keyPartOpenTarget(browse, "Gearbox oil", "TRN-FLUID")).toEqual({ kind: "area", areaId: "sys-trans" });
    expect(keyPartOpenFindParams(base, browse, "Gearbox oil", "TRN-FLUID")).toEqual({
      ...base,
      area: "sys-trans",
    });
  });

  it.each([
    ["Exhaust gasket", "EXH-1"],
    ["Exhaust gasket", undefined],
    ["Exhaust gasket", ""],
    ["   ", "EXH-1"],
  ])("when nothing matches (%s, op code %s) it opens this car's page with no area or part", (partName, opCode) => {
    expect(keyPartOpenTarget(browse, partName, opCode)).toBeNull();
    expect(keyPartOpenFindParams(base, browse, partName, opCode)).toEqual(base);
  });

  it("browse still loading, failed or empty falls back to this car's page", () => {
    expect(keyPartOpenFindParams(base, undefined, "Brake pads", "BRK-PADS")).toEqual(base);
    expect(keyPartOpenFindParams(base, null, "Brake pads", "BRK-PADS")).toEqual(base);
    expect(keyPartOpenFindParams(base, { systems: [] }, "Brake pads", "BRK-PADS")).toEqual(base);
    expect(keyPartOpenFindParams(base, { systems: [{ id: "sys-empty", plainName: "Brakes" }] }, "Brake pads", "BRK-PADS")).toEqual(base);
  });
});
