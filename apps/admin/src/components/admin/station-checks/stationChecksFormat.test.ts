import { describe, expect, it } from "vitest";
import { ageLabel, sinceLabel, distanceLabel, releasedLine, waitingLabel } from "./stationChecksFormat";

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
});
