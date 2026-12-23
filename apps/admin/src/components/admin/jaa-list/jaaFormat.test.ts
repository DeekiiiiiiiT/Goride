import { describe, expect, it } from "vitest";
import type { JaaOverview } from "./jaaApi";
import { addReason, checkLine, day, fuelOf, shortDay, statusLine, suggestedName, tidyWords } from "./jaaFormat";

const NOW = new Date("2026-12-24T15:00:00Z");
const base: JaaOverview = {
  counts: { todo: 1, have: 0, added: 0, skipped: 0 },
  batch: { uploaded_at: "2026-12-15T05:22:51Z", read_at: "2026-12-16T11:20:00Z", newest_price_date: "2026-12-10", row_count: 1, site_count: 1 },
  last_run: { outcome: "nothing_new", at: "2026-12-24T11:20:00Z", message: null, blocked: false },
  last_good_at: "2026-12-24T11:20:00Z",
};

describe("JAA list words", () => {
  it("shows Jamaica dates", () => {
    expect(day("2026-12-18")).toBe("Fri 18 Dec");
    expect(shortDay("2026-12-18")).toBe("18 Dec");
    expect(day("2026-12-15T03:00:00Z")).toBe("Mon 14 Dec");
    expect(day(null)).toBe("—");
  });
  it("says when JAA was read, and says so when the last check failed", () => {
    expect(statusLine(base, NOW)).toEqual({ text: "JAA uploaded Tue 15 Dec · Newest price Thu 10 Dec · Checked today 6:20 AM", warn: false });
    const failed = statusLine({ ...base, last_run: { outcome: "failed", at: "2026-12-24T11:20:00Z", message: "x", blocked: false } }, NOW);
    expect(failed).toEqual({ text: "Couldn't read JAA today 6:20 AM. Showing the upload of Tue 15 Dec.", warn: true });
    expect(statusLine({ ...base, batch: null, last_run: null }, NOW).text).toBe("JAA hasn't been read yet.");
  });
  it("says what a check found", () => {
    expect(checkLine({ outcome: "new_upload", newSites: 1, prices: 860 })).toBe("New upload: 1 new station, 860 prices.");
    expect(checkLine({ outcome: "nothing_new" }, base)).toBe("Nothing new since Tue 15 Dec.");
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
