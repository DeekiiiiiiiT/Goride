import { describe, expect, it } from "vitest";
import type { JaaOverview } from "./jaaApi";
import { addReason, day, fuelOf, savedLine, shortDay, statusLine, suggestedName, tidyWords } from "./jaaFormat";

const base: JaaOverview = {
  counts: { todo: 1, have: 0, added: 0, skipped: 0 },
  batch: { uploaded_at: "2026-12-23T22:22:51Z", newest_price_date: "2026-12-22", row_count: 1, site_count: 1 },
  due: false,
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
