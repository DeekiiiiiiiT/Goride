import { describe, expect, it } from "vitest";
import { toRows } from "./routeSheet";
describe("the columns of a routes file", () => {
  it("reads the fares workbook", () => { expect(toRows([{ Parish: "Manchester", Origin: "Mandeville", Destination: "Newport", Fare: 180, "#": 2 }])).toEqual([{ n: 2, area: "Manchester", from: "Mandeville", to: "Newport", fare: 180, type: "" }]); });
  it("a type column that says fare is not the fare", () => { expect(toRows([{ Parish: "Manchester", Origin: "A", Destination: "B", "Fare / Service Type": "Route Taxi", "#": 3 }])[0]).toMatchObject({ fare: "", type: "Route Taxi" }); });
  it("says what is missing", () => { expect(() => toRows([{ Name: "x" }])).toThrow("From column"); expect(() => toRows([{ From: "a", To: "b" }])).toThrow("Fare column"); });
});
