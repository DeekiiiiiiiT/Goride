import { describe, expect, it } from "vitest";
import { changeLine, money, peopleLine, readHours, writeHours } from "./roadFormat";

describe("routes words", () => {
  it("money", () => { expect([money(1260, { money_sign: "J$" }), money("260.50", { money_sign: "J$" }), money(null)]).toEqual(["J$1,260", "J$260.50", ""]); });
  it("people", () => { const now = Date.parse("2026-12-28T10:00:00Z"); expect([peopleLine(7, "2026-12-24T10:00:00Z", now), peopleLine(1, "2026-12-05T10:00:00Z", now)]).toEqual(["7 people this week", "1 person this month"]); });
  it("history", () => { expect(changeLine({ id: 1, way: "ab", what: "fare", was: "250", now: "260", reason: null, by: null, at: "" }, { money_sign: "J$", transport: [] } as never, { ab: "A → B", ba: "B → A" })).toBe("Fare J$250 → J$260"); });
  it("hours go out as they came in", () => {
    for (const mode of ["all", "some"] as const) { const h = { mode, from: "05:00", to: "22:00", days: mode === "all" ? ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] : ["mon", "sat"] }; expect(readHours(writeHours(h))).toEqual(h); }
    expect(readHours(null)?.mode).toBe("unknown");
    expect(readHours({ mon: ["05:00", "20:00"], tue: ["06:00", "20:00"] })).toBeNull();
  });
});
