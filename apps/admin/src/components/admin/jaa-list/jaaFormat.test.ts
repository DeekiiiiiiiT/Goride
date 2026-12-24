import { describe, expect, it } from "vitest";
import type { JaaOverview } from "./jaaApi";
import { addReason, day, fuelOf, fuelOfLabel, nextPull, savedLine, shortDay, statusLine, suggestedName, tidyWords } from "./jaaFormat";

const base: JaaOverview = {
  counts: { todo: 1, have: 0, added: 0, skipped: 0 },
  batch: { uploaded_at: "2026-12-23T22:22:51Z", newest_price_date: "2026-12-22", row_count: 1, site_count: 1 },
  due: false,
  pull: null,
};

describe("JAA list words", () => {
  it("shows Jamaica dates", () => {
    expect(day("2026-12-18")).toBe("Fri 18 Dec");
    expect(shortDay("2026-12-18")).toBe("18 Dec");
    expect(day("2026-12-15T03:00:00Z")).toBe("Mon 14 Dec");
    expect(day(null)).toBe("—");
  });
  it("says how fresh the prices are, and asks for a new file when they're from an earlier week", () => {
    expect(statusLine(base)).toEqual({ text: "Newest price Tue 22 Dec · Uploaded Wed 23 Dec", warn: false });
    expect(statusLine({ ...base, due: true })).toEqual({ text: "Newest price Tue 22 Dec · Uploaded Wed 23 Dec. Upload this week's file.", warn: true });
    expect(statusLine({ ...base, batch: null, due: true })).toEqual({ text: "No JAA file uploaded yet.", warn: false });
  });
  it("knows the next pull in Jamaica time", () => {
    // Wednesday 23 Dec 2026, 8:00 PM in Jamaica; already Thursday in UTC.
    const now = new Date("2026-12-24T01:00:00Z");
    expect(nextPull([3], "20:30", now)).toBe("today 8:30 PM");
    expect(nextPull([4], "00:05", now)).toBe("tomorrow 12:05 AM");
    expect(nextPull([0, 1], "12:00", now)).toBe("Sun 12:00 PM");
    expect(nextPull([3], "20:00", now)).toBe("Wed 8:00 PM");
    expect(nextPull([], "07:00", now)).toBe("");
  });
  it("with a saved login, says what happened and what's next", () => {
    const now = new Date("2026-12-24T01:00:00Z");
    const pull = { login: "ok" as const, schedule_on: true, days: [4], at_time: "07:00", skip_fuels: [], last: null };
    const last = { run: "r1", outcome: "saved" as const, message: null, at: "2026-12-24T00:30:00Z", by_schedule: true, result: null };
    expect(statusLine({ ...base, pull }, now)).toEqual({ text: "Newest price Tue 22 Dec · Saved Wed 23 Dec · Next pull tomorrow 7:00 AM", warn: false });
    expect(statusLine({ ...base, pull, due: true }, now).text).toContain("Get this week's prices.");
    expect(statusLine({ ...base, pull: { ...pull, last: { ...last, outcome: "held" } } }, now).warn).toBe(true);
    expect(statusLine({ ...base, pull: { ...pull, last: { ...last, outcome: "failed", message: "JAA's site didn't answer." } } }, now).text).toBe("Last pull failed today 7:30 PM. JAA's site didn't answer.");
    expect(statusLine({ ...base, pull: { ...pull, login: "none", last: { ...last, outcome: "failed" } } }, now).text).toContain("Uploaded");
  });
  it("matches JAA's fuel words to our fuels", () => {
    expect(["E10 - 87", "E10 - 90", "Diesel", "ULSD", "OCTANE 93"].map((f) => fuelOfLabel(f)?.id)).toEqual(["e10_87", "e10_90", "diesel", "ulsd", "octane_93"]);
    expect(fuelOfLabel("LPG")).toBeUndefined();
  });
  it("says what a file saved", () => {
    expect(savedLine({ outcome: "saved", prices: 823, new_stations: ["A"] })).toBe("Saved 823 prices. 1 new station.");
    expect(savedLine({ outcome: "same" })).toBe("You already have these prices.");
  });
  it("tidies JAA's capitals and names a station by brand and street", () => {
    expect(tidyWords("77A OLD HARBOUR ROAD, ST. CATHERINE")).toBe("77A Old Harbour Road, St. Catherine");
    expect(tidyWords("7-9 BEECHWOOD AVENUE")).toBe("7-9 Beechwood Avenue");
    expect(suggestedName({ brand: { id: "b", name: "TotalEnergies" }, street: "GILMOUR DRIVE", address: "60 GILMOUR DRIVE" })).toBe("TotalEnergies Gilmour Drive");
    expect(suggestedName({ brand: null, street: null, address: "LOT 5, HIGHGATE, ST. MARY" })).toBe("Highgate");
    expect(addReason({ uploaded_at: "2026-12-15T15:00:00Z" })).toBe("From the JAA list, upload of 15 Dec 2026");
  });
  it("keeps Octane 93 apart from 90", () => {
    expect(fuelOf(null, "OCTANE 93").id).toBe("octane_93");
    expect(fuelOf("OCTANE 93").short).toBe("93");
    expect(fuelOf("e10_90").short).toBe("90");
  });
});
