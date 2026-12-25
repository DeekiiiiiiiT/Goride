import { describe, expect, it } from "vitest";
import { ageLabel, filterItems, groupOf, serviceSlug, subLine, sureOf, type ReviewItem } from "./reviewFormat";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const item = (over: Partial<ReviewItem>): ReviewItem => ({
  id: "1", place_id: "p", kind: "new", suggestion: null, distinct_users: 1, best_accuracy_m: null, created_at: "2026-12-20T11:00:00Z", payload: { name: "Sunrise Jerk Stop" }, spots: [], facilities: [],
  place: { id: "p", name: "Sunrise Jerk Stop", place_type: "fast_food", status: "pending", lat: 18, lng: -77, parish_name: "Saint Ann", town_name: "Ocho Rios" }, ...over,
});
const none = { kind: "", q: "", parish: "", type: "", sure: "", age: "", sort: "" };

describe("places review", () => {
  it("sorts suggestions into the three groups", () => {
    expect(["new", "merge", "learnt", "facility_add", "facility_remove"].map((kind) => groupOf(item({ kind })))).toEqual(["new", "new", "learnt", "facility", "facility"]);
  });
  it("reads the server's note as one plain answer", () => {
    expect(sureOf(item({ suggestion: "Strong match" }))).toBe("right");
    expect(sureOf(item({ distinct_users: 4, best_accuracy_m: 6 }))).toBe("right");
    expect(sureOf(item({ suggestion: "Possible duplicate of X", distinct_users: 4, best_accuracy_m: 6 }))).toBe("copy");
    expect(sureOf(item({ suggestion: "Weak: check closely" }))).toBe("weak");
    expect(sureOf(item({ kind: "facility_add", suggestion: "facility", distinct_users: 5, best_accuracy_m: 3 }))).toBe("none");
  });
  it("says how long it has waited", () => {
    expect(ageLabel("2026-12-24T01:00:00Z", NOW)).toBe("Today");
    expect(ageLabel("2026-12-23T01:00:00Z", NOW)).toBe("1 day");
    expect(ageLabel("2026-12-20T11:00:00Z", NOW)).toBe("4 days");
  });
  it("names the facility being added or removed", () => {
    expect(subLine(item({ kind: "facility_remove", payload: { facility_type: "atm" }, created_at: new Date().toISOString() }), () => "ATM")).toBe("Remove ATM · Today");
  });
  it("filters and puts the surest first", () => {
    const rows = [item({ id: "weak", suggestion: "Weak: check closely" }), item({ id: "sure", suggestion: "Strong match" }), item({ id: "new", created_at: "2026-12-24T01:00:00Z" })];
    expect(filterItems(rows, none, NOW).map((row) => row.id)).toEqual(["sure", "new", "weak"]);
    expect(filterItems(rows, { ...none, age: "today" }, NOW).map((row) => row.id)).toEqual(["new"]);
    expect(filterItems(rows, { ...none, q: "ocho", sure: "weak" }, NOW).map((row) => row.id)).toEqual(["weak"]);
    expect(filterItems(rows, { ...none, parish: "Hanover" }, NOW)).toEqual([]);
  });
  it("matches a service word to our facility", () => {
    const all = [{ slug: "dine_in", label: "Dine In" }, { slug: "drive_through", label: "Drive-Through" }];
    expect(serviceSlug("Drive-through", all)?.slug).toBe("drive_through");
    expect(serviceSlug("Juggling", all)).toBeNull();
  });
});
