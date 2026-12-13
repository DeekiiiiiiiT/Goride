import { describe, expect, it } from "vitest";
import { applyInvoiceRead, billCheckLines, type InvoiceRead } from "./invoiceScan";

const READ: InvoiceRead = {
  date: "2026-12-03",
  shop: "Big Shop",
  odometer: 201480,
  currency: "JMD",
  total: 14500,
  notes: "Battery and front pads.",
  gaps: [],
};

const BLANK = { date: "2026-12-12", odo: 0, provider: "", notes: "", type: "Regular Maintenance" };

describe("applyInvoiceRead", () => {
  it("fills date, mileage, shop and notes on an empty form", () => {
    const next = applyInvoiceRead(BLANK, READ, true);
    expect(next).toMatchObject({ date: "2026-12-03", odo: 201480, provider: "Big Shop", notes: "Battery and front pads." });
    expect(next.type).toBe("Regular Maintenance");
  });

  it("never overwrites what the manager typed", () => {
    const typed = { ...BLANK, date: "2026-12-04", odo: 201500, provider: "Whol-Hearted", notes: "Mine" };
    expect(applyInvoiceRead(typed, READ, false)).toEqual(typed);
  });

  it("a blank read leaves the form as it was", () => {
    const empty: InvoiceRead = { date: null, shop: null, odometer: null, currency: null, total: null, notes: null };
    expect(applyInvoiceRead(BLANK, empty, true)).toEqual(BLANK);
  });
});

describe("billCheckLines", () => {
  it("says when the bill matches the jobs", () => {
    expect(billCheckLines(READ, 14500, "JMD")).toEqual([{ tone: "ok", text: expect.stringContaining("the same as your jobs") }]);
  });

  it("names both numbers when they differ, and the gaps", () => {
    const lines = billCheckLines({ ...READ, gaps: ["The tax is cut off."] }, 12900, "JMD");
    expect(lines[0].tone).toBe("warn");
    expect(lines[0].text).toMatch(/14,500.*12,900/);
    expect(lines[1].text).toBe("The tax is cut off.");
  });

  it("says when no total was read, a quote, or another currency", () => {
    const texts = billCheckLines({ ...READ, total: null, paperKind: "quote", currency: "USD" }, 0, "JMD").map((l) => l.text);
    expect(texts).toEqual([
      "This looks like a quote — nothing has been paid.",
      "This bill is in USD. Type the costs in J$.",
      "The bill's total couldn't be read.",
    ]);
  });
});
