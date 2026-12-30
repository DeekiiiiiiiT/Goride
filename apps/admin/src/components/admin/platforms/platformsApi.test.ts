import { describe, expect, it } from "vitest";
import { alreadyShared, checkYears, detailModels, draftOf, groupName, isWebLink, makerCounts, matches, pickBodies, sharedPartsCsv, suggestedName, yearWords, yearsOf, type Group, type GroupDetail, type SharedPart } from "./platformsApi";

const group = (over: Partial<Group>): Group => ({ id: "g", kind: "platform", name: null, sisters: false, models: [], bodies: [], yearFrom: null, yearTo: null, cars: 1, parts: 0, shared: 0, ...over });
const noah = group({ id: "n", sisters: true, models: [{ make: "Toyota", model: "Noah" }, { make: "Toyota", model: "Voxy" }], bodies: [{ id: "n", code: "ZRR80G", maker: "Toyota", models: [], cars: 2, yearFrom: 2014, yearTo: 2021 }] });
const fam = group({
  id: "f", kind: "family", name: "Roomy / Thor", sisters: true, models: [{ make: "Toyota", model: "Roomy" }, { make: "Daihatsu", model: "Thor" }],
  bodies: [{ id: "b1", code: "M900A", maker: "Toyota", models: [{ make: "Toyota", model: "Roomy" }], cars: 1, yearFrom: 2016, yearTo: null }, { id: "b2", code: "M900S", maker: "Daihatsu", models: [], cars: 0, yearFrom: null, yearTo: null }],
});
const part = (over: Partial<SharedPart> = {}): SharedPart => ({ id: "l", scope: "component", position: "front", side: null, partTypeId: "p", partType: "Brake pads", hereId: "a", hereCode: "A1", hereMaker: "Suzuki", hereModels: ["Wagon R"], otherId: "b", otherCode: "B1", otherMaker: "Mazda", otherModels: null, hereFrom: 2012, hereTo: null, otherFrom: null, otherTo: null, source: "https://a.test/x", note: null, status: "confirmed", ...over });

describe("platforms words and lists", () => {
  it("writes years the plain way", () => {
    expect([yearWords(2016, null), yearWords(2014, 2021), yearWords(2010, 2010), yearWords(null, 2009), yearWords(null, null)]).toEqual(["2016 on", "2014–2021", "2010", "Up to 2009", ""]);
    expect(yearsOf([{ yearFrom: 2012, yearTo: 2014 }, { yearFrom: null, yearTo: 2017 }])).toEqual({ yearFrom: 2012, yearTo: 2017 });
    expect(yearsOf([{ yearFrom: 2012, yearTo: 2014 }, { yearFrom: 2013, yearTo: null }])).toEqual({ yearFrom: 2012, yearTo: null });
    expect(yearsOf([{ yearFrom: 2014, yearTo: 2021 }, { yearFrom: null, yearTo: null }])).toEqual({ yearFrom: 2014, yearTo: 2021 });
    expect(yearsOf([])).toEqual({ yearFrom: null, yearTo: null });
  });
  it("finds a group by model, maker, frame code or all of them, any case", () => {
    for (const q of ["noah", "VOXY", "toyota", "zrr80", "toyota noah", " noah  zrr80g ", ""]) expect(matches(noah, q), q).toBe(true);
    for (const q of ["nissan", "noah nissan"]) expect(matches(noah, q), q).toBe(false);
    expect(matches(fam, "m900s")).toBe(true);
  });
  it("names a group, and counts makers", () => {
    expect([groupName(noah), groupName(fam), groupName(group({ bodies: noah.bodies }))]).toEqual(["Noah, Voxy", "Roomy / Thor", "Toyota ZRR80G"]);
    expect(makerCounts([noah, fam])).toEqual([{ make: "Daihatsu", groups: 1 }, { make: "Toyota", groups: 2 }]);
  });
  it("offers bodies, never the family record", () => {
    const list = pickBodies([noah, fam]);
    expect(list.map((b) => b.id).sort()).toEqual(["b1", "b2", "n"]);
    expect(list.find((b) => b.id === "b1")?.familyName).toBe("Roomy / Thor");
    expect(list.find((b) => b.id === "n")?.familyId).toBeNull();
    expect(suggestedName([{ models: noah.models }, { models: fam.models }])).toBe("Noah / Voxy / Roomy / Thor");
  });
  it("puts the maker with most models first on a group's page", () => {
    const car = (make: string, model: string) => ({ id: model, make, model, chassis: null, trim: null, engine: null, litres: null, fuel: null, engineType: null, drive: null, parts: 0, yearFrom: null, yearTo: null });
    const d = { bodies: [{ cars: [car("Daihatsu", "Thor")] }, { cars: [car("Toyota", "Roomy"), car("Toyota", "Tank"), car("Toyota", "Roomy")] }] } as unknown as GroupDetail;
    expect(detailModels(d).map((m) => m.model)).toEqual(["Roomy", "Tank", "Thor"]);
  });
});

describe("the shared part form", () => {
  it("only takes a real web link", () => {
    expect(["https://a.com", "http://toyota.jp/x?y=1"].every(isWebLink)).toBe(true);
    expect(["", "a.com", "https://a", "https://a b.com", "javascript:alert(1)"].some(isWebLink)).toBe(false);
  });
  it("checks years like the server", () => {
    const y = (hereFrom: string, hereTo: string, otherFrom: string, otherTo: string) => checkYears({ hereFrom, hereTo, otherFrom, otherTo }, 2026);
    expect(y("", "", "", "")).toEqual({ here: undefined, there: undefined });
    expect(y("2016", "2020", "2014", "2018").good).toBe("Here 2016–2020, there 2014–2018");
    expect(y("2016", "", "", "").good).toBe("Here 2016 on, there all years");
    expect(y("2005", "2010", "2012", "2018").good).toBe("Here 2005–2010, there 2012–2018");
    expect(y("2020", "2016", "", "").here).toBe("Ends before it starts");
    expect(y("", "", "19", "").there).toContain("1950");
    expect(y("20.5", "", "", "").here).toContain("1950");
  });
  it("sees the same part either way round, but not itself", () => {
    expect(alreadyShared([part()], draftOf(part()))).toBe(true);
    expect(alreadyShared([part()], { ...draftOf(part()), hereId: "b", otherId: "a" })).toBe(true);
    expect(alreadyShared([part()], draftOf(part()), "l")).toBe(false);
    expect(alreadyShared([part()], { ...draftOf(part()), position: "rear" })).toBe(false);
  });
  it("downloads every column and never a formula", () => {
    const csv = sharedPartsCsv([part({ note: '=HYPERLINK("x")', side: "left" })]);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv).toContain('"Front left"');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"Mazda B1"');
  });
});
