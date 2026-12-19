import { describe, expect, it } from "vitest";
import { amountOf, billBanner, billMoneySentence, priceLine, startLines, sums, tickLine, type PriceLine, type WoDetail } from "./workOrderScreen";

const line = (amount: string, approved: boolean): PriceLine => ({
  key: amount, ref: null, name: "x", amount, qty: null, jobLineId: null, foundByMechanic: false, approved,
});

describe("work order screen sums", () => {
  it("adds only ticked lines to Approved", () => {
    expect(sums([line("1,000.50", true), line("500", false)])).toEqual({ approved: 1000.5, quote: 1500.5, laterCount: 1, bad: false });
  });
  it("flags a line with no price", () => {
    expect(sums([line("", true)]).bad).toBe(true);
    expect(amountOf("J$2,500.00")).toBe(2500);
  });
  it("tells the whole story, not only the net", () => {
    const b = billBanner({
      rows: [{ key: "a", name: "Wipers", approved: null, bill: 3000, result: "not_approved", answer: null }],
      approvedTotal: 10000, billTotal: 8000, difference: -2000, notApprovedTotal: 3000, notApprovedCount: 1,
      notDoneTotal: 5000, notDoneCount: 1, higherTotal: 0, toAnswer: 1, allAnswered: false, paidTotal: 5000, reading: false,
    });
    expect(b.tone).toBe("red");
    expect(b.text).toContain("J$3,000.00 not approved");
    expect(b.text).toContain("1 job not done");
  });
  it("settles the banner once the red lines are answered", () => {
    const b = billBanner({
      rows: [{ key: "a", name: "Oil", approved: 6400, bill: 6600, result: "higher", answer: "accepted" }],
      approvedTotal: 6400, billTotal: 6600, difference: 200, notApprovedTotal: 0, notApprovedCount: 0,
      notDoneTotal: 0, notDoneCount: 0, higherTotal: 200, toAnswer: 0, allAnswered: true, paidTotal: 6600, reading: false, hasLines: true,
    });
    expect(b.text).not.toContain("need");
    expect(b.tone).toBe("green");
    expect(b.text).toBe("All answered. You pay J$6,600.00.");
  });
});

describe("quote with a part the mechanic found", () => {
  const quote = (lines: Array<[string, number, boolean]>) =>
    ({ quote: { lines: lines.map(([name, amount, found], i) => ({ ref: String(i), name, amount, qty: 1, jobLineId: found || /labour|gct/i.test(name) ? null : "job", foundByMechanic: found })) } }) as unknown as WoDetail;
  const d = quote([
    ["Engine oil", 6400, false], ["Oil filter", 1800, false], ["Labour - oil change", 2500, false],
    ["Front brake pads (found worn)", 9500, true], ["Labour - brake pads", 3000, false], ["GCT (tax)", 3480, false],
  ]);
  it("leaves the brake labour and its tax for later with the pads", () => {
    const s = sums(startLines(d));
    expect(s.approved).toBe(12305);
    expect(s.quote).toBe(26680);
  });
  it("ticking the pads brings their labour and tax back", () => {
    const l = startLines(d);
    const on = tickLine(l, l.find((x) => x.foundByMechanic)!.key, true);
    expect(sums(on).approved).toBe(26680);
  });
  it("a typed tax stays as typed", () => {
    const l = startLines(d);
    const tax = l.find((x) => x.tax)!;
    const typed = priceLine(l, tax.key, "1500");
    expect(sums(typed).approved).toBe(10700 + 1500);
    expect(sums(tickLine(typed, l[0].key, false)).approved).toBe(10700 - 6400 + 1500);
  });
});

describe("billBanner once answered", () => {
  it("says what is paid, not the old problems", () => {
    const b = {
      rows: [
        { key: "f", name: "Oil filter", approved: 1800, bill: 2200, result: "higher", answer: "accepted" },
        { key: "p", name: "Front brake pads", approved: null, bill: 8500, result: "not_approved", answer: "not_paying" },
      ],
      approvedTotal: 11730, billTotal: 21965, difference: 10235, notApprovedTotal: 8500, notApprovedCount: 1,
      notDoneTotal: 0, notDoneCount: 0, higherTotal: 400, toAnswer: 0, allAnswered: true, paidTotal: 12190, reading: false, hasLines: true,
    } as unknown as NonNullable<WoDetail["bill"]>;
    const r = billBanner(b);
    expect(r.tone).toBe("green");
    expect(r.text).toContain("You pay J$12,190.00 of the shop's J$21,965.00");
  });
});

describe("billMoneySentence", () => {
  const base = { driverName: "Indep Test", paybackDue: "settlement", paybackDueDate: null, moneyReceivedAt: null } as unknown as WoDetail["workOrder"];
  it("money sent, bill less: the driver gives the change back", () => {
    const m = billMoneySentence({ ...base, payMethod: "money_to_driver", moneySentAmount: 12305, driverPaidAmount: 11960 } as WoDetail["workOrder"], 11960);
    expect(m.sub).toContain("gives you back J$345.00");
  });
  it("split: only the driver's share of the accepted bill is paid back", () => {
    const m = billMoneySentence({ ...base, payMethod: "split", fleetAmount: 5000, driverPaidAmount: 7305 } as WoDetail["workOrder"], 12305);
    expect(m.main).toContain("You pay the shop J$5,000.00");
    expect(m.sub).toContain("You pay Indep back J$7,305.00 on the next settlement");
  });
  it("money never marked sent: the driver is paid back", () => {
    const m = billMoneySentence({ ...base, payMethod: "money_to_driver", moneySentAmount: null, driverPaidAmount: 9000 } as WoDetail["workOrder"], 9500);
    expect(m.main).toContain("haven't sent");
    expect(m.sub).toContain("You pay Indep back J$9,000.00");
  });
  it("we pay the shop: nothing owed", () => {
    expect(billMoneySentence({ ...base, payMethod: "fleet_pays_shop" } as WoDetail["workOrder"], 12305).sub).toBe("Nothing is owed either way.");
  });
});
