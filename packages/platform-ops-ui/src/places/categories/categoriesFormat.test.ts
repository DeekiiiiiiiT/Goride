// Stitch: dominion-redesign/categories_tree_tab_gas_station_selected
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isRetireBlocked,
  retireDialogShowsButton,
  retireTitle,
} from "./categoriesFormat";
import { AREA_ICON, KIND_ICON, PIN_ICON, PLACE_ICONS, WORK_ICON, iconFor, rememberPictures, typeTint } from "../look/placeIcons";
import { PICTURES, findPictures } from "../look/pictureLibrary";

describe("retire dialog", () => {
  it("T10 hides Retire when anything is in use", () => {
    expect(retireDialogShowsButton({ places: 205, plug_chip: true, search_as: 0, children: 0, facilities: 0, default_facilities: 0 })).toBe(false);
    expect(retireDialogShowsButton({ places: 0, plug_chip: true, search_as: 0, children: 0, facilities: 0, default_facilities: 0 })).toBe(false);
    expect(retireDialogShowsButton({ places: 0, plug_chip: false, search_as: 0, children: 2, facilities: 0, default_facilities: 0 })).toBe(false);
    expect(isRetireBlocked({ places: 0, plug_chip: false, search_as: 0, children: 0, facilities: 0, default_facilities: 0 })).toBe(false);
    expect(retireDialogShowsButton({ places: 0, plug_chip: false, search_as: 0, children: 0, facilities: 0, default_facilities: 0 })).toBe(true);
  });

  it("keeps the Stitch titles for the blocked and clear samples", () => {
    expect(retireTitle("Gas station")).toBe("Retire Gas station?");
    expect(retireTitle("Beach")).toBe("Retire Beach?");
  });
});

describe("icons", () => {
  const repo = new URL("../../../../../", import.meta.url);
  const seed = readFileSync(new URL("supabase/migrations/20261028171000_places_phase2_seed.sql", repo), "utf8");
  const picture = (name: string) => existsSync(new URL(`apps/admin/public/icons/places/${name}.svg`, repo));

  it("gives every group, category, place type and facility in the database its own picture", () => {
    const groups = [...seed.matchAll(/^\s*\('\d', '([a-z_]+)'/gm)].map((m) => m[1]);
    const categories = [...seed.matchAll(/^\s*\('\d\.\d', '\d', '([a-z_]+)'/gm)].map((m) => m[1]);
    const rows = [...seed.matchAll(/^\s*\('([a-z_]+)', '\d\.\d', '[^']+', (\d+)?/gm)];
    const types = rows.filter((m) => m[2]).map((m) => m[1]);
    const facilities = rows.filter((m) => !m[2]).map((m) => m[1]);
    expect([groups.length, categories.length, types.length, facilities.length]).toEqual([5, 16, 17, 44]);
    const missing = [
      ...groups.filter((s) => !iconFor("category_group", s)),
      ...categories.filter((s) => !iconFor("category", s)),
      ...types.filter((s) => !iconFor("place_type", s)),
      ...facilities.filter((s) => !iconFor("facility_type", s)),
    ];
    expect(missing).toEqual([]);
  });

  it("never gives two things in one list the same picture, and every picture file is there", () => {
    for (const set of [...Object.values(PLACE_ICONS), KIND_ICON, WORK_ICON, AREA_ICON, PIN_ICON]) {
      const names = Object.values(set);
      expect(new Set(names).size).toBe(names.length);
      expect(names.filter((name) => !picture(name))).toEqual([]);
    }
  });

  it("offers each picture once, and every one is there", () => {
    const names = Object.values(PICTURES).flatMap((tab) => tab.split(" "));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => !picture(name))).toEqual([]);
    expect(findPictures("", "Food")).toHaveLength(26);
    expect(findPictures("hot", "Shops")).toEqual(["hot-dog", "hot-beverage", "hotel"]);
  });

  it("shows the owner's picture and group colour once the lists arrive", () => {
    const lists = { groups: [{ code: "1", slug: "road_auto", colour: "#111111" }], categories: [{ code: "1.1", slug: "fuel_energy", group_code: "1" }], placeTypes: [{ slug: "gas_station", category_code: "1.1", icon: "taxi" }, { slug: "beach", category_code: "1.1", icon: "../bad" }], facilityTypes: [] };
    rememberPictures(lists);
    expect([iconFor("place_type", "gas_station"), iconFor("place_type", "beach"), typeTint("gas_station")]).toEqual(["taxi", "beach-with-umbrella", "#111111"]);
    rememberPictures({ groups: [], categories: [], placeTypes: [], facilityTypes: [] });
    expect([iconFor("place_type", "gas_station"), typeTint("gas_station")]).toEqual(["fuel-pump", "#ffe6cc"]);
  });

  it("ships no unused picture", () => {
    const used = new Set([...Object.values(PICTURES).flatMap((names) => names.split(" ")), ...[...Object.values(PLACE_ICONS), KIND_ICON, WORK_ICON, AREA_ICON, PIN_ICON].flatMap((set): string[] => Object.values(set))]);
    const files = readdirSync(new URL("apps/admin/public/icons/places/", repo)).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4));
    // Dominion's Service schedules, Routes and Countries draw from the same folder.
    const pages = ["maintenance-master/schedules/", "routes/", "countries/"].map((dir) => new URL(`apps/admin/src/components/admin/${dir}`, repo));
    const code = pages.flatMap((dir) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.")).map((f) => readFileSync(new URL(f, dir), "utf8"))).join("\n");
    expect(files.filter((name) => !used.has(name) && !code.includes(`"${name}"`))).toEqual([]);
  });

  it("says so when a new item has no picture, never a stand-in", () => {
    expect(iconFor("place_type", "brand_new_type")).toBeNull();
    expect(iconFor("place_type", "constructor")).toBeNull();
  });
});
