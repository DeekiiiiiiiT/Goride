import { describe, expect, it } from "vitest";
import type { PlacesOverview } from "./placesHomeApi";
import { parishPaths } from "./parishPaths";
import { changeTitle, dayName, needs, whenLabel, wholePercent } from "./placesHomeFormat";

const empty = {
  generated_at: "2026-12-24T15:40:00Z",
  review: { to_review: 0, review_oldest_at: null, waiting: 0 },
  issues: { pin_unchecked: 0, verified_pin_unchecked: 0, no_brand: 0, area_parish_only: 0 },
  map: { drafts: 0, draft_areas: [], open_checks: 0 },
} as unknown as PlacesOverview;

describe("needs you", () => {
  it("lists nothing when nothing waits", () => expect(needs(empty)).toEqual([]));
  it("puts review first and sends each row to its own list", () => {
    const rows = needs({ ...empty, review: { to_review: 17, review_oldest_at: "2026-12-20T15:00:00Z", waiting: 4 }, issues: { ...empty.issues, no_brand: 21 } });
    expect(rows.map((row) => [row.title, row.count, row.page, row.params])).toEqual([
      ["To review", 17, "places-review", {}],
      ["Waiting to be verified", 4, "places-register", { status: "pending" }],
      ["Gas stations with no brand", 21, "places-register", { issue: "no_brand" }],
    ]);
    expect(rows[0].detail).toBe("Oldest from Sun 20 Dec");
  });
  it("opens the area itself for one border draft, and the drafts list for more", () => {
    const area = { pcode: "JM0601", name: "Half Way Tree", level: 2 };
    expect(needs({ ...empty, map: { ...empty.map, drafts: 1, draft_areas: [area] } })[0]).toMatchObject({ page: "world-jamaica", params: { edit: "JM0601" }, detail: "Half Way Tree" });
    expect(needs({ ...empty, map: { ...empty.map, drafts: 2, draft_areas: [area] } })[0]).toMatchObject({ params: { view: "list", level: "2", draft: "1" }, title: "Border drafts to publish" });
  });
});

describe("words and numbers", () => {
  it("shows Jamaica's day, not the computer's", () => {
    expect(dayName("2026-12-21T03:00:00Z")).toBe("Sun 20 Dec");
    expect(whenLabel("2026-12-24T14:52:00Z", "2026-12-24T15:40:00Z")).toBe("9:52 AM");
    expect(whenLabel("2026-12-24T04:00:00Z", "2026-12-24T15:40:00Z")).toBe("Wed 23 Dec");
  });
  it("shares and titles", () => {
    expect([wholePercent(96, 240), wholePercent(0, 0)]).toEqual([40, 0]);
    expect(changeTitle({ kind: "border_published", name: "Kingston", type: null, ref: null, at: "" })).toBe("Kingston border published");
  });
});

describe("parish outline", () => {
  const box = (pcode: string, west: number) => ({ pcode, name: pcode, admin_level: 1, rings: [{ polygon: [{ lat: 18, lng: west }, { lat: 18.5, lng: west }, { lat: 18.5, lng: west + 1 }, { lat: 18, lng: west + 1 }] }] });
  it("fills the picture and keeps north at the top", () => {
    const { width, height, paths } = parishPaths([box("A", -78), box("B", -77)] as never);
    expect(width).toBe(400);
    expect(height).toBeGreaterThan(90);
    expect(paths).toHaveLength(2);
    expect(paths[0].d.startsWith(`M0.0,${height}`) || paths[0].d.startsWith("M0.0,10")).toBe(true);
  });
  it("draws nothing without borders", () => expect(parishPaths([]).paths).toEqual([]));
});
