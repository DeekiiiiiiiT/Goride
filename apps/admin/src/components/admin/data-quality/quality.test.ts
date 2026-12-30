import { describe, expect, it, vi } from "vitest";

vi.mock("../../../utils/supabase/client", () => ({ supabase: {} }));
import { checksOf, hasWords, numbersLine, partWords, placesOf, reasonWords, sharedNote, tickedAtFirst, type Fit, type Overview, type PartToCheck } from "./qualityApi";
import { placeSearch, readPlace } from "./qualityUrl";

const waiting = (id: string, over: Partial<Fit> = {}): Fit => ({ id, carId: `car-${id}`, make: "Toyota", model: "Roomy", code: "M900A", trim: null, engine: null, from: 2016, to: null, position: "front", side: null, reason: "just need to confirm", own: true, url: null, ...over });
const part = (fits: Fit[]): PartToCheck => ({ groupId: "g", name: "Front brake pad set", componentId: null, numbers: ["PN5562", "D1060"], fits });
const overview = (fix: Partial<Overview["fix"]> = {}, state: Overview["matching"]["state"] = "ok"): Overview => ({
  fix: { parts: 0, partCars: 0, gone: 0, goneFits: 0, twice: 0, inUse: 0, makers: 0, matches: 0, schedules: 0, ...fix },
  matching: { state, lastAt: null }, hidden: 0, gaps: {} as Overview["gaps"],
});

describe("data quality", () => {
  it("keeps the address and the screen the same thing", () => {
    for (const search of ["?page=catalog-quality", "?page=catalog-quality&tab=missing", "?page=catalog-quality&view=parts&q=brake+pad&open=g1", "?page=catalog-quality&view=gap&gap=frame&make=Mercedes-Benz", "?page=catalog-quality&view=twice&joined=1"]) {
      expect(placeSearch(readPlace(search))).toBe(search);
    }
    expect(readPlace("?view=nonsense&gap=other")).toMatchObject({ view: "", gap: "manual", tab: "fix" });
    expect(readPlace("?view=gap").tab).toBe("missing");
  });
  it("ticks everything only when every car waits for the same reason", () => {
    expect(tickedAtFirst(part([waiting("a"), waiting("b")]))).toEqual(["a", "b"]);
    expect(tickedAtFirst(part([waiting("a"), waiting("b", { reason: "Custom G only" })]))).toEqual([]);
  });
  it("offers the note only when the ticked cars share one the owner wrote", () => {
    expect(sharedNote([waiting("a"), waiting("b")])).toBe("just need to confirm");
    expect(sharedNote([waiting("a"), waiting("b", { reason: "Custom G only" })])).toBeNull();
    expect(sharedNote([waiting("a", { own: false })])).toBeNull();
    expect(sharedNote([])).toBeNull();
  });
  it("says why in plain words and leaves the owner's words alone", () => {
    expect(reasonWords({ own: false, reason: "Source is not on the trusted list for this car or part maker" })).toBe("The website is not on your trusted list");
    expect(reasonWords({ own: true, reason: "maker lists K15B" })).toBe("Maker lists K15B");
    expect(reasonWords({ own: false, reason: null })).toBe("Not checked yet");
  });
  it("names, places and search", () => {
    expect(numbersLine(["PN5562", "D1060"])).toBe("PN5562 and 1 more number");
    expect(numbersLine([])).toBe("");
    expect(placesOf([waiting("a"), waiting("b", { side: "left" }), waiting("c", { position: null })])).toEqual(["Front", "Front left"]);
    expect(hasWords(partWords(part([waiting("a")])), "roomy  PAD")).toBe(true);
    expect(hasWords(partWords(part([waiting("a")])), "roomy filter")).toBe(false);
  });
  it("splits the checks into what is wrong and what passed", () => {
    expect(checksOf(overview()).filter((c) => c.n)).toEqual([]);
    const bad = checksOf(overview({ parts: 23, partCars: 41, gone: 1, goneFits: 1 }, "late")).filter((c) => c.n);
    expect(bad.map((c) => [c.id, c.title, c.line])).toEqual([
      ["parts", "Parts to check", "On 41 cars"],
      ["gone", "Part that is gone", "1 fit points at nothing"],
      ["matching", "Part matching didn't run", "Finds parts for sister cars"],
    ]);
  });
});
