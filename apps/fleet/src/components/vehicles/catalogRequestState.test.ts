import { describe, expect, it } from "vitest";
import { carRequestState, waitingFor } from "./catalogRequestState";

describe("where an unmatched car's request is", () => {
  it("waiting, sent back, or not sent", () => {
    expect(carRequestState({ status: "pending" }, true)).toBe("waiting");
    expect(carRequestState({ status: "rejected" }, true)).toBe("sent_back");
    expect(carRequestState(null, true)).toBe("not_sent");
  });
  it("never says it wasn't sent before the list has loaded", () => expect(carRequestState(null, false)).toBe("checking"));
  it("how long it has waited", () => {
    const now = Date.parse("2026-12-31T12:00:00Z");
    expect([waitingFor("2026-12-31T11:40:00Z", now), waitingFor("2026-12-31T02:00:00Z", now), waitingFor("2026-12-28T12:00:00Z", now)]).toEqual(["20m", "10h", "3d"]);
  });
});
