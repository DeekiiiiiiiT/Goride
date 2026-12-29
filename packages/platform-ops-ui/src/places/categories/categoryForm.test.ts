import { describe, expect, it } from "vitest";
import type { AdminTaxonomy } from "./categoriesFormat";
import { formProblem, nextCode, saveBody, slugOf, startForm, turnOnPlug } from "./categoryForm";

const tree = {
  groups: [{ code: "1", slug: "road_auto", label: "Road", colour: "#ffe6cc", active: true }, { code: "2", slug: "food_drink", label: "Food", colour: "#d5e8d4", active: false }],
  categories: [{ code: "1.1", slug: "fuel_energy", group_code: "1", label: "Fuel", active: true }, { code: "1.10", slug: "old", group_code: "1", label: "Old", active: false }],
  placeTypes: [{ slug: "gas_station", label: "Gas station", category_code: "1.1", active: true, default_geofence_m: 150, default_facilities: ["air"], in_plug: true, plug_chip: "fuel", plug_label: "Fuel prices", plug_map_label: "Fuel station", grid_icon: "local_gas_station", grid_sort: 3, empty_hint: "None" }],
  facilityTypes: [], brands: [],
} as unknown as AdminTaxonomy;

describe("category form", () => {
  it("makes the code words itself", () => {
    expect([slugOf("Café & Grill"), slugOf("  Joe's  "), slugOf("!!")]).toEqual(["cafe_and_grill", "joes", ""]);
    expect([nextCode(tree, "category_group"), nextCode(tree, "category", "1"), nextCode(tree, "category", "2")]).toEqual(["3", "1.11", "2.1"]);
  });
  it("sends only what changed, and can empty a list", () => {
    const first = startForm(tree, "place_type", "gas_station");
    expect(saveBody(tree, "place_type", "gas_station", first, first)).toEqual({});
    expect(saveBody(tree, "place_type", "gas_station", first, { ...first, circle: "160", facilities: [] })).toEqual({ default_geofence_m: 160, default_facilities: [] });
  });
  it("turning a filter off and on keeps the code Roam Plug knows", () => {
    const first = startForm(tree, "place_type", "gas_station");
    expect(saveBody(tree, "place_type", "gas_station", first, { ...first, onPlug: false })).toEqual({ plug_chip: "" });
    const off = { ...tree, placeTypes: [{ ...tree.placeTypes[0], plug_chip: null, in_plug: false }] };
    const start = startForm(off, "place_type", "gas_station");
    expect(saveBody(off, "place_type", "gas_station", start, turnOnPlug(off, start))).toEqual({ plug_chip: "fuel" });
  });
  it("extra details: what was there is kept, a new one gets its own name", () => {
    const was = { ...tree, placeTypes: [{ ...tree.placeTypes[0], attribute_schema: { properties: { pumps: { type: "integer", title: "Pumps", minimum: 1 } } } }] } as unknown as AdminTaxonomy;
    const first = startForm(was, "place_type", "gas_station");
    expect(saveBody(was, "place_type", "gas_station", first, first)).toEqual({});
    const next = { ...first, needsBrand: true, brandWord: "Company", extras: [...first.extras, { key: "", title: "Pumps", type: "boolean" as const }] };
    expect(saveBody(was, "place_type", "gas_station", first, next)).toEqual({ needs_brand: true, brand_label: "Company", attribute_schema: { properties: { pumps: { type: "integer", title: "Pumps", minimum: 1 }, pumps_2: { type: "boolean", title: "Pumps" } } } });
    expect(formProblem(was, "place_type", "gas_station", { ...first, extras: [{ key: "", title: " ", type: "string" }] })).toBe("Name every extra detail");
  });
  it("a new type keeps its Roam Plug details, and says what is missing", () => {
    const blank = startForm(tree, "place_type", null);
    const named = { ...blank, name: "Coffee shop" };
    expect([formProblem(tree, "place_type", null, blank), formProblem(tree, "place_type", null, named)]).toEqual(["Type a name", "Choose where it sits"]);
    const on = turnOnPlug(tree, { ...named, parent: "1.1" });
    expect(formProblem(tree, "place_type", null, on)).toBe("Choose the Roam Plug icon");
    expect(formProblem(tree, "place_type", null, { ...named, name: "Gas Station" })).toBe("That name is already on the list");
    expect(formProblem(tree, "category", null, { ...named, name: "Old" })).toBe("That name is in Retired. Restore it there");
    expect(saveBody(tree, "place_type", null, blank, { ...on, plugIcon: "local_cafe" })).toMatchObject({ slug: "coffee_shop", category_code: "1.1", plug_chip: "coffee_shop", plug_label: "Coffee shop", grid_sort: "4", empty_hint: "No coffee shop mapped near you yet" });
  });
});
