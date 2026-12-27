import { describe, expect, it } from "vitest";
import { askAll, checkedLine, dayOf, titleOf, whyLine, type TaItem } from "./taWords";
import type { Country } from "./roadApi";

const c = { money_sign: "J$", transport: [{ slug: "route_taxi", name: "Route Taxi" }] } as unknown as Country, now = Date.parse("2026-07-02T15:00:00Z");
const home = { good_at: "2026-07-02T11:20:00Z", never: false, error: null, on: true, failing: null };
const item = (i: Partial<TaItem>) => ({ kind: "price", why: null, from: "A", to: "B", facts: {}, area: null, ...i }) as TaItem;

describe("the Transport Authority's page", () => {
  it("says when it was last checked, in Jamaica's time", () => {
    expect(checkedLine(home, now)).toEqual({ text: "Checked today, 6:20 am", bad: false });
    expect(checkedLine({ ...home, good_at: "2026-07-02T02:00:00Z" }, now).text).toBe("Checked yesterday, 9:00 pm");
    expect(checkedLine({ ...home, error: "The website said 503" }, now)).toEqual({ text: "Checked today, 6:20 am", bad: false });
    expect(checkedLine({ ...home, good_at: "2026-06-29T11:20:00Z", error: "The website said 503" }, now)).toEqual({ text: "Checked 29 Jun. The website said 503", bad: true });
    expect(checkedLine({ ...home, good_at: null, never: true, on: false }, now)).toEqual({ text: "Not checked yet. The daily check is off", bad: false });
  });
  it("keeps a day the same day", () => { expect(dayOf("2026-07-01")).toBe("1 Jul 2026"); expect(dayOf(null)).toBe(""); });
  it("says why in one sentence", () => {
    expect(whyLine(item({ why: "odd", was: 140, amount: 210 }), c)).toBe("J$140 to J$210 is a much bigger change than the others");
    expect(whyLine(item({ why: "stand", amount: 170, facts: { stand: 180 } }), c)).toBe("You were told J$180 at the stand. The Authority says J$170");
    expect(whyLine(item({ kind: "unsure", amount: 180, facts: { should: 200 } }), c)).toBe("The notice says J$180, but its own rule gives J$200");
    expect(whyLine(item({ kind: "place", rows: 1, area: "St. Mary" }), c)).toBe("1 route needs it · St. Mary");
    expect(titleOf(item({ kind: "place", from: "Zed" }))).toBe("Where is Zed?");
  });
  it("says what Use all will do", () => {
    expect(askAll("prices", { total: 498, live: 0 }, true)).toEqual({ title: "Change 498 prices?", text: "None are live now." });
    expect(askAll("prices", { total: 2, live: 1 }, false).text).toBe("1 is live now. The owner still has to publish it.");
  });
});
