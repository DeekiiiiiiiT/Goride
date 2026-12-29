import { describe, expect, it } from "vitest";
import type { Taxonomy } from "../placesApi";
import { atOf, filledName, freshReady, isHere, kindsHere, linkBody, mustSay, noPicks } from "./linkPicks";
import type { Guest, Host } from "./registerApi";

const host = (id: string, close: boolean) => ({ id, name: id, place_type: "gas_station", close, distance_m: 5 }) as Host;
const guest = (id: string, close: boolean) => ({ id, name: id, place_type: "atm", close, distance_m: 5 }) as Guest;
const kinds = { placeTypes: [{ slug: "atm", label: "ATM", needs_brand: true, can_host: false, can_be_at: true, default_geofence_m: 30 }, { slug: "market", label: "Market", can_host: true, can_be_at: true, default_geofence_m: 100 }, { slug: "stand", label: "Stand", can_host: false, can_be_at: false, default_geofence_m: 30 }], brands: [{ id: "ncb", name: "NCB", place_types: ["atm"] }] } as unknown as Taxonomy;

describe("what a form says about where a place is", () => {
  it("one close host is filled in; two must be picked; a far one is only offered", () => {
    expect(atOf(noPicks(), { hosts: [host("a", true), host("b", false)], guests: [] })).toBe("a");
    const two = { hosts: [host("a", true), host("b", true)], guests: [] };
    expect([atOf(noPicks(), two), mustSay(noPicks(), two), mustSay({ ...noPicks(), at: "b" }, two), mustSay({ ...noPicks(), at: null }, two)]).toEqual([undefined, true, false, false]);
    const far = { hosts: [host("b", false)], guests: [] };
    expect([atOf(noPicks(), far), mustSay(noPicks(), far), linkBody(noPicks(), far)]).toEqual([undefined, false, null]);
  });
  it("a host picked before the pin moved away is forgotten", () => { expect(atOf({ ...noPicks(), at: "gone" }, { hosts: [host("a", true)], guests: [] })).toBe("a"); });
  it("on its own keeps every no", () => { expect(linkBody({ ...noPicks(), at: null }, { hosts: [host("a", true), host("b", false)], guests: [] })).toEqual({ at: null, not_at: ["a", "b"] }); });
  it("what is close is ticked, what isn't is not, and a no is said", () => {
    const around = { hosts: [], guests: [guest("x", true), guest("y", false), guest("z", true)] }, picks = { ...noPicks(), notHere: ["z"] };
    expect(around.guests.map((row) => isHere(picks, row))).toEqual([true, false, false]);
    expect(linkBody(picks, around, "lead-1")).toEqual({ here: ["x"], not_here: ["z"], lead: "lead-1" });
  });
  it("an ATM needs its bank and is named by it; only smaller kinds can be inside", () => {
    expect([filledName(kinds, "atm", "ncb"), filledName(kinds, "market", "ncb"), filledName(kinds, "atm", "")]).toEqual(["NCB ATM", "", ""]);
    expect([freshReady(kinds, [{ id: "1", type: "atm", brandId: "", name: "Cash" }]), freshReady(kinds, [{ id: "1", type: "market", brandId: "", name: "Shop" }])]).toEqual([false, true]);
    expect([kindsHere(kinds, "market").map((row) => row.slug), kindsHere(kinds, "atm")]).toEqual([["atm"], []]);
  });
});
