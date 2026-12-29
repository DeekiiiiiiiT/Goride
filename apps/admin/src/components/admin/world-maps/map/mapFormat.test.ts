import { describe, expect, it } from "vitest";
import { mapAddress } from "../mapAddress";
import type { BoundaryRow } from "../levels/levelsFormat";
import { checkLines, circleRound, partsFromRings, partsToGeoJson, publishWarnings, sharedNames, sourceName, versionName, wholeParts } from "./mapFormat";

const square = (x: number) => [{ lat: 18, lng: x }, { lat: 18, lng: x + 1 }, { lat: 19, lng: x + 1 }];
const row = (over: Partial<BoundaryRow>): BoundaryRow => ({ pcode: "x", admin_level: 2, parent_pcode: null, name: "Retreat", parent_name: "Saint Mary", parish_pcode: null, town_pcode: null, area_sqkm: 1, vertex_count: 1, children: 0, version: 1, published_at: null, has_draft: false, same_name_count: 2, ...over });

describe("map format", () => {
  it("keeps every piece of a border, with its holes", () => {
    const parts = partsFromRings([{ kind: "include", polygon: square(-77) }, { kind: "exclude", polygon: square(-77) }, { kind: "include", polygon: square(-75) }]);
    expect(parts.map((p) => p.holes.length)).toEqual([1, 0]);
    const saved = partsToGeoJson(parts);
    expect(saved.coordinates).toHaveLength(2);
    expect(saved.coordinates[0][0]).toHaveLength(4);
    expect(saved.coordinates[0][0][0]).toEqual([-77, 18]);
  });
  it("drops the repeated last corner of a closed ring", () => {
    const ring = square(-77);
    expect(wholeParts([{ outer: [...ring, ring[0]], holes: [] }])[0].outer).toHaveLength(3);
    expect(wholeParts(null)).toEqual([]);
  });
  it("names versions and sources in plain words", () => {
    const version = { id: "a", version: 1, status: "published", created_at: "", source: "cod-ab" };
    expect(versionName(version, "a")).toBe("Live 1");
    expect(versionName(version, "b")).toBe("Old 1");
    expect(versionName({ ...version, status: "draft" }, "b")).toBe("Draft 1");
    expect(sourceName(version)).toBe("Official map file");
    expect(sourceName({ source: "manual", notes: "Uploaded a.geojson. Detail: full" })).toBe("Uploaded file");
    expect(sourceName({ source: "manual", notes: "Draft from import 1" })).toBe("From a map file");
    expect(sourceName({ source: "manual", notes: "Pre-promote snapshot" })).toBe("First template");
  });
  it("warns at the server's limits", () => {
    const checks = { valid: true, overlap_pct: 1.6, overlap_with: "Cross Roads", outside_parent_pct: 0.4, outside_parent_name: "Saint Andrew", area_change_pct: 2.1, vertex_count: 1312 };
    expect(checkLines(checks).map((l) => l.text)).toEqual(["Shape is good", "Overlaps Cross Roads 1.6%", "Outside Saint Andrew 0.4%", "Changed 2.1% from live", "1,312 points"]);
    expect(publishWarnings(checks)).toEqual(["Overlaps Cross Roads by 1.6%"]);
    expect(publishWarnings({ ...checks, overlap_pct: 1, outside_parent_pct: 2.5 })).toEqual(["2.5% is outside Saint Andrew"]);
    expect(checkLines(null)).toEqual([]);
  });
  it("tells a small community's first border and how far it is from its spot", () => {
    const checks = { valid: true, overlap_pct: 0, outside_parent_pct: 0, area_change_pct: null, away_from_point_m: 1240, vertex_count: 5 };
    expect(checkLines(checks).map((l) => l.text)).toEqual(expect.arrayContaining(["1,240 m away from its spot on the map", "New border"]));
    expect(publishWarnings(checks)).toEqual(["1,240 m away from its spot on the map"]);
    expect(publishWarnings({ ...checks, away_from_point_m: 0 })).toEqual([]);
    expect(versionName({ id: "a", version: 2, status: "removed", created_at: "" }, null)).toBe("Removed 2");
  });
  it("draws the circle Roam Plug shows, about 500 metres round the middle", () => {
    const [{ outer }] = circleRound({ lat: 17.97941, lng: -76.98834 });
    for (const p of outer) expect(Math.hypot((p.lat - 17.97941) * 111320, (p.lng + 76.98834) * 111320 * Math.cos((17.97941 * Math.PI) / 180))).toBeCloseTo(500, 0);
    expect(circleRound(null)).toEqual([]);
  });
  it("lists a shared name once with its parishes", () => {
    expect(sharedNames([row({}), row({ parent_name: "Westmoreland" }), row({ admin_level: 3, parent_name: "Papine › Saint Andrew" }), row({ admin_level: 3, parent_name: "Kellits › Saint Andrew" }), row({ name: "Solo", same_name_count: 1 })]).map((n) => n.where))
      .toEqual(["Saint Mary and Westmoreland", "2 times in Saint Andrew"]);
  });
  it("sends old map pages to the one Map page", () => {
    expect(mapAddress("world-towns", { area: "JM0605" })?.params).toEqual({ edit: "JM0605" });
    expect(mapAddress("world-communities", { drafts: "1" })?.params).toEqual({ view: "list", level: "3", draft: "1" });
    expect(mapAddress("world-quality")?.params).toEqual({ view: "checks" });
    expect(mapAddress("world-jamaica")).toBeNull();
  });
});
