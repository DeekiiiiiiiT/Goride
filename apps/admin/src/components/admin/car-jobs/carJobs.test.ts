// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { bookDates, bookState, factsLine, findUrl, gapWords, matchesText, monthWords, nextWords, roadOf, spanWords, stopOf, type CarItem } from "./carJobsApi";
import { movedTo, placeSearch, readPlace } from "./carJobsUrl";

const month = (y: number, m: number) => y * 12 + m;
const car = (over: Partial<CarItem> = {}): CarItem => ({
  id: "c1", make: "Toyota", model: "Roomy", trim: null, frame: "M900A", engine: "1KR-FE", cc: 996, powertrain: "ice", fuel: "petrol", market: "JP", from: 2016, fromMonth: 11, to: 2020, toMonth: 8, why: "in_use",
  steps: { car: "done", manual: "open", schedule: "open", page: "open", parts: "open" }, next: "manual", counts: { parts: 11, ready: 4, missing: 7, question: 0, checking: 0, questions: 0, pages: 0 }, gaps: [], ...over,
});

describe("what a car's card says", () => {
  it("its facts in one line", () => {
    expect(factsLine(car())).toBe("2016 – 2020 · 1.0 petrol · M900A");
    expect(factsLine(car({ powertrain: "hev", cc: 1797 }))).toContain("1.8 hybrid");
    expect(factsLine(car({ cc: null, fuel: null, powertrain: null, frame: null }))).toBe("2016 – 2020");
  });
  it("the next step and its button", () => {
    expect(nextWords(car())).toEqual({ line: "Needs its manual and schedule", button: "Add manual" });
    expect(nextWords(car({ next: "schedule" })).button).toBe("Find the schedule");
    expect(nextWords(car({ next: "page" })).button).toBe("Add main page");
    expect(nextWords(car({ next: "parts", counts: { ...car().counts, missing: 1 } }))).toEqual({ line: "1 part still missing", button: "Add parts" });
    expect(nextWords(car({ next: "answer", counts: { ...car().counts, question: 1, questions: 15 } }))).toEqual({ line: "1 part needs your answer", button: "Answer 15 questions" });
    expect(nextWords({ job: "j", app: "fleet", make: "Mazda", model: "Demio", frame: null, from: 2018, to: 2018, cc: null, fuel: null, waiting: 1 }).button).toBe("Say which car");
  });
  it("the Book stop is done only when both books are, and a gap is never shown as done", () => {
    const s = car().steps;
    expect(bookState({ ...s, manual: "done", schedule: "open" })).toBe("open");
    expect(bookState({ ...s, manual: "done", schedule: "closed" })).toBe("closed");
    expect(bookState({ ...s, manual: "done", schedule: "done" })).toBe("done");
    expect(roadOf(s)).toEqual({ car: "done", book: "open", page: "open", parts: "open" });
    expect([stopOf("kind"), stopOf("schedule"), stopOf("check"), stopOf(null)]).toEqual(["car", "book", "parts", null]);
  });
  it("what could not be found", () => {
    expect(gapWords(["schedule", "FILT-OF", "BRK-PADS"])).toBe("No schedule found · 2 parts not found");
    expect(gapWords(["manual", "main_page"])).toBe("No manual or catalogue page found");
  });
  it("finds by any words", () => {
    expect(matchesText(car(), "roomy m900")).toBe(true);
    expect(matchesText(car(), "axio")).toBe(false);
  });
});

describe("dates", () => {
  it("counts months the way the database does", () => {
    expect(monthWords(24203)).toBe("Nov 2016");
    expect(monthWords(24248)).toBe("Aug 2020");
    expect(monthWords(month(2020, 12))).toBe("Dec 2020");
    expect(monthWords(month(2021, 1))).toBe("Jan 2021");
  });
  it("says a run, one month, and a book with no end", () => {
    expect(spanWords([24203, 24248])).toBe("Nov 2016 – Aug 2020");
    expect(spanWords([24203, 24203])).toBe("Nov 2016");
    expect(bookDates({ from: month(2020, 9), to: null })).toBe("Sept 2020 on");
    expect(bookDates({ from: null, to: month(2017, 12) })).toBe("up to Dec 2017");
    expect(bookDates({ from: null, to: null })).toBe("No dates in it");
  });
});

describe("Find it", () => {
  const words = (u: string) => new URL(u).searchParams.get("q");
  it("searches in the maker's own words", () => {
    expect(words(findUrl({ ...car(), find: { name: "ルーミー", manual: null, schedule: "点検整備方式 {model} 自家用乗用車 maintenancelist" } }, "schedule"))).toBe("点検整備方式 ルーミー 自家用乗用車 maintenancelist");
  });
  it("searches in English with model, frame and years when none are on file", () => {
    expect(words(findUrl({ ...car({ make: "Mazda", model: "Demio", frame: "DJ3FS" }), find: { name: null, manual: null, schedule: null } }, "manual"))).toMatch(/^Mazda Demio DJ3FS 2016.2020 owner's manual pdf$/);
  });
});

describe("addresses", () => {
  it("go round without losing anything", () => {
    for (const s of ["?page=pending-motor-vehicles", "?page=pending-motor-vehicles&list=history&q=roomy", "?page=pending-motor-vehicles&job=c1&stop=parts", "?page=pending-motor-vehicles&job=c1&view=questions", "?page=pending-motor-vehicles&view=other&rows=cars", "?page=pending-motor-vehicles&car=j1&app=fleet"]) expect(placeSearch(readPlace(s))).toBe(s);
  });
  it("old ones land in the right place", () => {
    expect(readPlace("?page=pending-motor-vehicles&tab=settings").view).toBe("settings");
    expect(readPlace("?page=pending-motor-vehicles&tab=parts").view).toBe("research");
    expect(readPlace("?page=pending-motor-vehicles&tab=vehicles").view).toBe("");
    expect(readPlace("?page=pending-motor-vehicles&tab=vehicles&car=j1&app=fleet")).toMatchObject({ waiting: "j1", app: "fleet" });
    expect(movedTo("?page=pending-motor-vehicles&tab=conflicts&vehicle=v1")).toBe("?page=catalog-quality&view=matches&vehicle=v1");
    expect(movedTo("?page=pending-motor-vehicles")).toBeNull();
  });
});
