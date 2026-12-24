import { describe, expect, it } from "vitest";
import type { MatchOffer, MatchRow } from "./jaaApi";
import { brandWords, countGroups, findMine, firstOpen, hint, marks, numberText, splitAddress, startsTicked, streetText } from "./matchRules";

const offer = (o: Partial<MatchOffer> = {}): MatchOffer => ({ id: "s", station_name: "RUBIS RED HILLS ROAD", address: "TAAS GLOBAL LTD, 113 1/4 RED HILLS ROAD, KINGSTON 19", parish: "St. Andrew", street_no: "113", street: "RED HILLS ROAD", brand: "Rubis", same_brand: true, same_number: false, same_street: true, same_parish: true, prices: [], reason: "Same name and parish", ...o });
const row = (o: Partial<MatchRow> = {}): MatchRow => ({ id: "p", name: "RUBiS Red Hills Road", brand: "Rubis", address: "111 Red Hills Rd, Kingston", parish: "Saint Andrew", lat: 18, lng: -76, group: "maybe", offers: [offer()], said_no: 0, was: null, answer: null, ...o });

describe("match up", () => {
  it("shows numbers the way they are written, never from a plus code", () => {
    expect(numberText("113 1/4 RED HILLS ROAD", "113")).toBe("113 1/4");
    expect(numberText("22 - 24, 10 Little Kew Rd", "22")).toBe("22-24");
    expect(numberText("96C MOLYNES ROAD", "96")).toBe("96C");
    expect(numberText("250, 11 Spanish Town Rd", "250")).toBe("250");
    expect(numberText("A2", null)).toBeNull();
    expect(marks(row({ address: "X448+96W, Port Henderson Rd, Portmore" }), offer())[1].ours).toBeNull();
  });
  it("finds the street in an address", () => {
    expect(streetText("111 Red Hills Rd, Kingston")).toBe("Red Hills Rd");
    expect(streetText("105K, Shop #10, Red Hills Rd, Kingston")).toBe("Red Hills Rd");
    expect(streetText("22 - 24, 10 Little Kew Rd")).toBe("Little Kew Rd");
    expect(streetText("Mandela Plaza")).toBe("Mandela Plaza");
    expect(streetText(null)).toBeNull();
  });
  it("marks what is the same and what isn't", () => {
    expect(marks(row(), offer()).map((m) => [m.label, m.ours, m.jaa, m.same])).toEqual([
      ["Brand", "Rubis", "Rubis", true],
      ["Street number", "111", "113 1/4", false],
      ["Street", "Red Hills Rd", "Red Hills Road", true],
      ["Parish", "Saint Andrew", "St. Andrew", true],
    ]);
  });
  it("keeps a known brand's own spelling, and says when the street is only in our name", () => {
    expect(brandWords("TotalEnergies")).toBe("TotalEnergies");
    expect(brandWords("COOL OASIS")).toBe("Cool Oasis");
    expect(marks(row({ address: null }), offer())[2].ours).toBe("In the name");
  });
  it("splits an address around the part that matched", () => {
    expect(splitAddress("54 MAIN STREET, MAY PEN, CLARENDON", "54")).toEqual({ hit: "54 MAIN STREET", rest: "MAY PEN, CLARENDON" });
    expect(splitAddress("154 Main Street", "54")).toEqual({ hit: "", rest: "154 Main Street" });
  });
  it("ticks only when the brand doesn't differ", () => {
    expect(startsTicked(row())).toBe(true);
    expect(startsTicked(row({ offers: [offer({ same_brand: null })] }))).toBe(true);
    expect(startsTicked(row({ offers: [offer({ same_brand: false })] }))).toBe(false);
  });
  it("says why a maybe needs a look", () => {
    expect(hint(row())).toEqual({ text: "Different number", warn: true });
    expect(hint(row({ offers: [offer(), offer()] }))?.text).toBe("2 to pick from");
    expect(hint(row({ offers: [offer({ same_number: null })] }))).toEqual({ text: "Same name", warn: false });
    expect(hint(row({ offers: [], was: "OLD ONE" }))?.warn).toBe(true);
    expect(hint(row({ offers: [] }))).toBeNull();
  });
  it("counts the groups, opens the first with work left, and searches", () => {
    const rows = [row({ group: "done" }), row({ group: "none", name: "Buds" }), row({ group: "none" })];
    expect(countGroups(rows)).toEqual({ same: 0, maybe: 0, none: 2, done: 1 });
    expect(firstOpen(countGroups(rows))).toBe("none");
    expect(firstOpen(countGroups([row({ group: "done" })]))).toBe("done");
    expect(findMine(rows, "buds").length).toBe(1);
    expect(findMine(rows, " ").length).toBe(3);
  });
});
