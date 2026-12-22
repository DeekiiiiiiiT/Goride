import { describe, expect, it } from "vitest";
import { ageLabel, checkTitle, jamaicaDay, mapLinks, sinceLabel, distanceLabel, releasedLine, waitingLabel } from "./stationChecksFormat";

describe("station checks format", () => {
  it("counts what is waiting, never an amount", () => {
    expect(waitingLabel(3, 1)).toBe("3 fills · 1 price report");
    expect(waitingLabel(1, 0)).toBe("1 fill");
    expect(waitingLabel(0, 0)).toBe("Nothing waiting");
  });
  it("shows age in plain units", () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    expect(ageLabel("2026-12-21T11:59:30Z", now)).toBe("just now");
    expect(ageLabel("2026-12-21T11:48:00Z", now)).toBe("12 min");
    expect(ageLabel("2026-12-21T07:00:00Z", now)).toBe("5 h");
    expect(ageLabel("2026-12-19T09:00:00Z", now)).toBe("2 d");
  });
  it("says how long ago without \"just now ago\"", () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    expect(sinceLabel("2026-12-21T11:59:30Z", now)).toBe("just now");
    expect(sinceLabel("2026-12-21T07:00:00Z", now)).toBe("5 h ago");
  });
  it("shows distance", () => {
    expect(distanceLabel(252.4)).toBe("252 m");
    expect(distanceLabel(1400)).toBe("1.4 km");
    expect(distanceLabel(null)).toBe("—");
  });
  it("confirms what was released", () => {
    expect(releasedLine(2, 1)).toBe("Check closed. Released 2 fills · 1 price report.");
    expect(releasedLine(0, 0)).toBe("Check closed. Nothing was waiting.");
  });

  it("shows the day in Jamaica time", () => {
    expect(jamaicaDay("2026-12-17T15:00:00Z")).toBe("Thu 17 Dec");
    expect(jamaicaDay("2026-12-18T03:00:00Z")).toBe("Thu 17 Dec");
    expect(jamaicaDay(null)).toBe("—");
  });

  it("titles a check by its station, the nearest one, or why", () => {
    expect(checkTitle({ why: "pending_station", place_name: "Total Old Harbour", nearest_name: "X" })).toBe("Total Old Harbour");
    expect(checkTitle({ why: "outside_fence", nearest_name: "Buds" })).toBe("Near Buds");
    expect(checkTitle({ why: "no_station", nearest_name: "Buds" })).toBe("No station near");
    expect(checkTitle({ why: "gps_unclear" })).toBe("GPS unclear");
    expect(checkTitle({ why: "plug_pin", lat: 18.01, lng: -76.8 })).toBe("18.0100, -76.8000");
  });

  it("links the exact spot to Google Maps and Street View", () => {
    expect(mapLinks(18.001234, -77.05)).toEqual({
      map: "https://www.google.com/maps/search/?api=1&query=18.001234%2C-77.05",
      street: "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=18.001234%2C-77.05",
    });
  });
});
