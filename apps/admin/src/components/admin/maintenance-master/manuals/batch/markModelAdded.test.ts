/** 74-23: after "Add these cars", the model's saved card stops showing the old count. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markModelAdded } from "./CheckEveryModel";

const KEY = "mm.bookCars.v2";

describe("74-23 markModelAdded", () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    });
    vi.stubGlobal("window", { dispatchEvent: () => true });
    vi.stubGlobal("Event", class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sets the card's count to 0 and stamps when it was added; other models are untouched", () => {
    const check = { books: [], list: { lines: [{ kind: "new" }], noTable: false }, bookCodes: [] };
    store[KEY] = JSON.stringify({ "toyota|noah|minivan": { at: "2026-12-02T23:29:42Z", toAdd: 11, check }, "toyota|wish|minivan": { at: "x", toAdd: 3, check } });
    markModelAdded("toyota|noah|minivan");
    const saved = JSON.parse(store[KEY]);
    expect(saved["toyota|noah|minivan"].toAdd).toBe(0);
    expect(typeof saved["toyota|noah|minivan"].addedAt).toBe("string");
    expect(saved["toyota|wish|minivan"]).toEqual({ at: "x", toAdd: 3, check });
  });

  it("does nothing for a model with no saved check", () => {
    markModelAdded("toyota|sienta|minivan");
    expect(store[KEY]).toBeUndefined();
  });
});
