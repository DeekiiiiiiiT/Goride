import { describe, expect, it, vi } from "vitest";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { BookCarList } from "./bookCarList";
import { addBookCars, applyLine, doneWords } from "./bookCarsApply";
import { modelBookFor, storedBooksOf, checkModelBooks, type StoredBook } from "./modelBookCheck";

const NEW_CAR = { make: "Toyota", model: "C-HR", chassis_code: "NGX50", engine_code: "2ZR-FAE", drivetrain: "4WD" };

const list: BookCarList = {
  noTable: false,
  bookCodes: ["NGX10", "NGX50"],
  summary: "",
  buttonLabel: "Add these cars (1 new · 1 filled in · 1 build ends)",
  lines: [
    { kind: "new", key: "new:a", title: "Toyota C-HR · 4WD", detail: "", page: "page 443", car: { id: "a", label: "", form: {}, payload: NEW_CAR as never } },
    {
      kind: "fill",
      key: "fill:b",
      carId: "b",
      title: "Toyota C-HR · front-wheel drive",
      detail: "",
      facts: [
        { key: "transmission", label: "Gearbox", from: "automatic (CVT)", to: "automatic (CVT) or manual", set: { transmission: "CVT / MT" }, expect: { transmission: "CVT" }, page: "page 441" },
        { key: "market", label: "Market", from: "", to: "JP", set: { market: "JP" }, expect: { market: null }, page: "page 443" },
      ],
    },
    {
      kind: "ends",
      key: "end:c",
      carId: "c",
      title: "Toyota Probox",
      detail: "",
      facts: [{ key: "production_end_year", label: "Built", from: "", to: "", set: { production_end_year: 2022, production_end_month: 7 }, expect: { production_end_year: null, production_end_month: null }, page: "2018 book · page 340" }],
    },
    { kind: "complete", key: "ok:d", carId: "d", title: "Toyota C-HR", detail: "" },
  ],
};

describe("BU-ENG-74 addBookCars", () => {
  it("one server line per car: every fact and the value read, the pages as proof", () => {
    const line = list.lines[1];
    if (line.kind !== "fill") throw new Error();
    expect(applyLine(line)).toEqual({
      car_id: "b",
      set: { transmission: "CVT / MT", market: "JP" },
      expect: { transmission: "CVT", market: null },
      evidence: "Toyota C-HR · front-wheel drive: page 441; page 443",
    });
  });

  it("creates the New car, sends fills + ends in one request, names a skipped car", async () => {
    const createCar = vi.fn(async () => ({ id: "new-1" }) as VehicleCatalogRecord);
    const apply = vi.fn(async () => ({ filled: 1, books: 0, queued: 3, skipped: [{ car_id: "c", why: "the car changed since the book was read" }] }));
    const out = await addBookCars(list, { books: [], reason: "r" }, { createCar, apply });
    expect(createCar).toHaveBeenCalledWith(NEW_CAR);
    expect(apply).toHaveBeenCalledTimes(1);
    const body = (apply.mock.calls[0] as unknown[])[0] as { lines: Array<{ car_id: string }> };
    expect(body.lines.map((l) => l.car_id)).toEqual(["b", "c"]);
    expect(out.done).toEqual({ "new:a": "added", "fill:b": "filled", "end:c": "skipped" });
    expect(out.skipped).toEqual([{ title: "Toyota Probox", why: "the car changed since the book was read" }]);
    expect(doneWords(out)).toBe("Done. 1 car added and 1 car filled in. Roam is putting this book's numbers on them now.");
  });

  it("a 409 on create is 'already there', never an error; any other error stops before the fill request", async () => {
    const dup = Object.assign(new Error("This car is already in your catalogue."), { status: 409, code: "ALREADY_IN_CATALOGUE" });
    const apply = vi.fn(async () => ({ filled: 2, books: 0, queued: 0, skipped: [] }));
    const out = await addBookCars(list, { books: [], reason: "" }, { createCar: async () => Promise.reject(dup), apply });
    expect(out.done["new:a"]).toBe("already");
    expect(out.ended).toBe(1);

    const apply2 = vi.fn();
    await expect(addBookCars(list, { books: [], reason: "" }, { createCar: async () => Promise.reject(new Error("down")), apply: apply2 })).rejects.toThrow("down");
    expect(apply2).not.toHaveBeenCalled();
  });

  it("nothing to fill and no book codes: no request", async () => {
    const apply = vi.fn();
    await addBookCars({ ...list, lines: [list.lines[3]] }, { books: [], reason: "" }, { createCar: vi.fn(), apply });
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("BU-ENG-74 model check", () => {
  const stored = (over: Partial<StoredBook>): StoredBook => ({
    id: "m1",
    make: "Toyota",
    model: "C-HR",
    title: "Toyota C-HR 2019 owner's manual",
    doc_type: "owners_manual",
    market: "JP",
    year_from: 2019,
    month_from: 10,
    page_count: 484,
    pages: [1, 443],
    model_codes: null,
    ...over,
  });

  it("stored books: owner's manuals with pages, each once, oldest first; reading or page-less left out", () => {
    const manuals = [
      { id: "b", title: "2022", doc_type: "owners_manual", year_from: 2022, month_from: 8 },
      { id: "a", title: "2019", doc_type: "owners_manual", year_from: 2019, month_from: 10 },
      { id: "a", title: "2019", doc_type: "owners_manual", year_from: 2019, month_from: 10 },
      { id: "n", title: "notes", doc_type: "schedule", year_from: 2019 },
      { id: "r", title: "reading", doc_type: "owners_manual", status: "reading" },
      { id: "e", title: "no pages", doc_type: "owners_manual" },
    ];
    const details = {
      a: { manual: { pages: [1, 430], model_codes: ["NGX10"] } },
      b: { manual: { pages: [1, 480] } },
      n: { manual: { pages: [1] } },
      r: { manual: { pages: [1] } },
      e: { manual: { pages: [] } },
    };
    const books = storedBooksOf(manuals, details);
    expect(books.map((b) => b.id)).toEqual(["a", "b"]);
    expect(books[0].model_codes).toEqual(["NGX10"]);
  });

  it("a book whose stored pages print no 型式 table is 'Can't add a car', and no codes are sent for it", async () => {
    const readPage = vi.fn(async () => "メンテナンス 点検 オイル交換");
    const onBook = vi.fn();
    const check = await checkModelBooks([stored({})], [], { readPage, onBook });
    expect(readPage).toHaveBeenCalledTimes(2);
    expect(onBook).toHaveBeenCalledWith(1, 1);
    expect(check.list.noTable).toBe(true);
    expect(check.bookCodes).toEqual([]);
    expect(modelBookFor(stored({}), [], []).list.noTable).toBe(true);
  });

  it("one page that fails is read as blank; a book whose every page fails is an error, never 'no table'", async () => {
    let n = 0;
    const check = await checkModelBooks([stored({})], [], { readPage: async () => (n++ === 0 ? Promise.reject(new Error("404")) : "") });
    expect(check.books).toHaveLength(1);
    await expect(checkModelBooks([stored({})], [], { readPage: async () => Promise.reject(new Error("CORS")) })).rejects.toThrow("could not be fetched (CORS)");
  });
});
