import { describe, expect, it } from "vitest";
import {
  changeTitle,
  facilitiesAfterTypeChange,
  formatUpdated,
  issueChips,
  locationLine,
  metresApart,
  notReady,
  parsePlacesCsv,
  pinPlaced,
  showName,
  stripLeadingPlusCode,
  titleCaseName,
} from "./registerFormat";

describe("places register format", () => {
  it("T9 keeps Save off until a pin is inside Jamaica", () => {
    expect(pinPlaced(null, null)).toBe(false);
    expect(pinPlaced(18.0179, -76.8099)).toBe(true);
    expect(pinPlaced(0, 0)).toBe(false);
  });

  it("T10 keeps saved facilities when the type changes", () => {
    expect(facilitiesAfterTypeChange(["restroom", "atm"], ["restroom", "fuel_pump"])).toEqual(["restroom", "atm", "fuel_pump"]);
  });

  it("T12 strips a leading short plus code", () => {
    expect(stripLeadingPlusCode("8F4W+2Q Old Hope Road")).toBe("Old Hope Road");
    expect(locationLine({
      address: "8F4W+2Q Old Hope Road",
      town_name: "Half Way Tree",
      parish_name: "Saint Andrew",
    })).toBe("Old Hope Road · Half Way Tree · Saint Andrew");
  });

  it("T3 keeps a quoted comma inside the address", () => {
    const rows = parsePlacesCsv('place type,name,lat,lng,address\ntoll_plaza,"Angels","18.01","-76.9","6 Old Hope Rd, Kingston"\n');
    expect(rows[0].address).toBe("6 Old Hope Rd, Kingston");
    expect(rows[0].name).toBe("Angels");
  });

  it("shows a title-case name without changing the rule for mixed case", () => {
    expect(titleCaseName("ANGELS TOLL")).toBe("Angels Toll");
  });

  it("reads all capitals as words and leaves other names alone", () => {
    expect(showName("PORTMORE TOLL PLAZA")).toBe("Portmore Toll Plaza");
    expect(showName("McDowell's KFC")).toBe("McDowell's KFC");
    expect(titleCaseName("TASTEE'S GRILL")).toBe("Tastee's Grill");
  });

  it("asks for a brand only where the list says one is missing", () => {
    const beach = { id: "1", name: "Golden Sands", place_type: "beach", brand_id: null, no_brand: false, pin_state: "confirmed" };
    expect(issueChips(beach)).toEqual([]);
    expect(issueChips({ ...beach, no_brand: true, pin_state: "unchecked", pin_unchecked: true })).toEqual(["Pin not checked", "No brand"]);
  });

  it("gives every not-ready reason a plain line and the button that fixes it", () => {
    expect(notReady(["Brand", "Pin checked", "No duplicate nearby"]).map((row) => [row.text, row.fix])).toEqual([["Brand missing", "brand"], ["Pin not checked", "pin"], ["Looks like a copy of a place next to it", "join"]]);
    expect(notReady(["Something new"])).toEqual([{ text: "Something new", fix: null, button: "" }]);
  });

  it("titles history, measures distance and dates in Jamaica's day", () => {
    expect(changeTitle({ action: "insert", reason: "created" })).toEqual({ title: "Added", note: "" });
    expect(changeTitle({ action: "update", reason: "New number from the shop" })).toEqual({ title: "Edited", note: "New number from the shop" });
    expect(metresApart({ lat: 18.019, lng: -76.813 }, { lat: 18.0191, lng: -76.8131 })).toBe(15);
    expect(formatUpdated("2025-12-23T03:00:00Z")).toBe("22 Dec 2025");
  });
});
