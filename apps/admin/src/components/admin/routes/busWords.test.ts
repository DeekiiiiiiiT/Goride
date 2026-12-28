import { describe, expect, it } from "vitest";
import { changeLines, changeTitle, doubtLines, firstPart, metresBetween, farLine, lackLine, lineName, readLine, saidLine, standing, rightLabel, type BusHome } from "./busWords";

const home: BusHome = { name: "Zed Co", read_at: "2026-12-27T14:10:00Z", error: null, running: false, more: false, held: null, buses: 3, left: 1, done: 1, first_left: 1, first_all: 2, first_name: "Zed Square", live: 0, hidden: 0, ready: 0, ready_mark: null, reports: 0, changes: 0, daily: true, failing: null };
describe("buses in plain words", () => {
  it("counts the stops that weren't tapped", () => expect([rightLabel(10, 0), rightLabel(10, 2), rightLabel(2, 1), rightLabel(3, 3)]).toEqual(["All 10 are right", "The other 8 are right", "The other one is right", "Look at them one by one"]));
  it("says why a stop needs a look", () => {
    const s = { alone: true, area: "St. Zed", name: "Zed Square", towns: [], doubt: ["no_pin", "no_town", "area", "shared", "named", "ours"] as const };
    expect(doubtLines({ ...s, doubt: [...s.doubt] }, "Zed Co")).toEqual(["Someone said this pin looks wrong", "Zed Co has no good pin for it", "The pin isn't in a town we know", "Zed Co says St. Zed, but the pin isn't there", "Another stop is in the same spot", "The pin is far from Zed Square", "We may already have this stop"]);
    expect(doubtLines({ alone: false, area: null, name: "Zed Square", towns: [{ id: "x", name: "Zed", area: null, lat: 1, lng: 1 }], doubt: ["named"] }, "Zed Co")).toEqual(["The pin is far from Zed"]);
  });
  it("says when it was read, and what went wrong", () => {
    const now = Date.parse("2026-12-27T20:00:00Z");
    expect(readLine(home, now)).toEqual({ text: "Checked today, 9:10 am", bad: false });
    expect(readLine({ ...home, error: "The website said 503" }, now)).toEqual({ text: "Checked today, 9:10 am. The website said 503", bad: true });
    expect(readLine({ ...home, read_at: null }, now)).toEqual({ text: "Not loaded yet", bad: false });
    expect(readLine({ ...home, read_at: null, error: "The page was cut off" }, now)).toEqual({ text: "The page was cut off", bad: true });
  });
  it("says when the daily check is off, or has stopped working", () => {
    const now = Date.parse("2026-12-27T20:00:00Z");
    expect(readLine({ ...home, daily: false }, now)).toEqual({ text: "Checked today, 9:10 am. The daily check is off", bad: false }); expect(readLine({ ...home, read_at: "2026-12-20T14:10:00Z" }, now).bad).toBe(true);
    expect(readLine({ ...home, error: "The website said 503", failing: "2026-12-27T19:00:00Z" }, now)).toEqual({ text: "Checked today, 9:10 am. The website said 503", bad: true });
  });
  it("distance", () => expect([farLine(null), farLine(44), farLine(1520)]).toEqual(["", "40 m away", "1.5 km away"]));
});
describe("one bus", () => {
  const bus = { from: "Cedar Square", to: "Lime Gate", loop: false };
  it("says where it stands", () => { expect([standing({ state: "to_check", missing: [] })[0], standing({ state: "to_check", missing: ["fare"] })[0], standing({ state: "published", missing: [] })[0], standing({ state: "published", missing: ["end"] })[0], standing({ state: "taken_down", missing: ["end"] })[0]]).toEqual(["Ready", "Needs something", "Live", "Hidden", "Taken down"]); });
  it("names it by its ends", () => { expect([lineName(bus), lineName({ ...bus, loop: true })]).toEqual(["Cedar Square – Lime Gate", "Cedar Square, and back round"]); });
  it("says what it needs, and what people said", () => {
    expect([lackLine("start", bus), lackLine("end", bus), lackLine("fare", bus)]).toEqual(["Cedar Square isn't checked yet", "Lime Gate isn't checked yet", "No fare yet"]);
    const said = (what: string, more = {}) => saidLine({ what, stop: null, amount: null, note: null, at: "", ...more }, (n) => `J$${n}`);
    expect([said("fare", { amount: 120 }), said("fare"), said("stop", { stop: "Lime Gate" }), said("not_running"), said("other")]).toEqual(["Fare is wrong: paid J$120", "Fare is wrong", "Stop is wrong: Lime Gate", "It doesn't run", "Something else"]);
  });
});

describe("what changed", () => {
  const s = (id: string, checked = true) => ({ id, name: `Stop ${id.toUpperCase()}`, checked }), m = (n: number | null | undefined) => (n == null ? "No fare" : `$${n}`), base = { hides: false, live: true, kind: "city" };
  it("opens on the first tab with something in it", () => expect([firstPart(), firstPart({ fares: 0, buses: 2, stops: 1, away: 0 }), firstPart({ fares: 0, buses: 0, stops: 1, away: 0 }), firstPart({ fares: 0, buses: 0, stops: 0, away: 3 })]).toEqual(["fares", "buses", "stops", "fares"]));
  it("says what the stops lost and gained", () => {
    expect(changeLines({ ...base, what: "stops", old: { stops: [s("a"), s("b")] }, new: { stops: [s("a"), s("c")] } }, m)).toEqual(["Added: Stop C", "Taken off: Stop B"]);
    expect(changeLines({ ...base, what: "stops", old: { stops: [s("a"), s("b")] }, new: { stops: [s("b"), s("a")] } }, m)).toEqual(["The same stops, in another order"]);
  });
  it("warns before a fare goes blank", () => expect(changeLines({ ...base, hides: true, what: "fare", old: { cash: 100 }, new: { cash: null } }, m)).toEqual(["With no fare, people stop seeing this bus"]));
  it("says what a new bus is, and what staff asked", () => {
    expect(changeLines({ ...base, what: "new", old: {}, new: { stops: [s("a"), s("b")], cash: null, card: 80 } }, m)[0]).toBe("City · 2 stops · $80");
    expect([changeTitle({ what: "asked", new: { place: "Cedar Gate" } }, "Zed Co"), changeTitle({ what: "asked", new: { town: "Cedar" } }, "Zed Co"), changeTitle({ what: "gone", new: {} }, "Zed Co")]).toEqual(["Staff say it's the same place as Cedar Gate", "Staff want to move it. Town: Cedar", "Zed Co stopped listing it"]);
  });
  it("metres", () => { const n = metresBetween({ lat: 18, lng: -77 }, { lat: 18.01, lng: -77 }); expect(n > 1100 && n < 1120).toBe(true); });
});
