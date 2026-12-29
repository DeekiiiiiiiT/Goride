// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { uploadDrawings, useDrawingUpload } from "./catalogueApi";
import { placeWords } from "./sectionShared";

vi.mock("../../../../utils/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
afterEach(() => vi.unstubAllGlobals());

it("a second page's drawings: the first finishes quietly and never says the second is done", async () => {
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  const waiting: Record<string, (saved: number, refused?: string[]) => void> = {};
  vi.stubGlobal("fetch", (url: string) => new Promise((done) => {
    waiting[/main-pages\/([^/]+)/.exec(url)![1]] = (saved, refused = []) => done(new Response(JSON.stringify({ saved, refused })));
  }));
  const files = (...refs: string[]) => new Map(refs.map((r) => [r, new Blob([r])]));
  const { result } = renderHook(() => useDrawingUpload("car"));
  const ended: string[] = [];
  await act(async () => { void uploadDrawings("car", "one", ["a"], files("a"), () => ended.push("one")); await vi.waitFor(() => expect(waiting.one).toBeTruthy()); });
  await act(async () => { void uploadDrawings("car", "two", ["b", "c"], files("b", "c"), (ok, refused) => ended.push(`two ${ok} ${refused}`)); await vi.waitFor(() => expect(waiting.two).toBeTruthy()); });
  await act(async () => { waiting.one(1); await vi.waitFor(() => expect(ended).toEqual(["one"])); });
  expect(result.current).toMatchObject({ total: 2, saved: 0, state: "saving" });
  await act(async () => { waiting.two(1, ["c"]); await vi.waitFor(() => expect(ended).toHaveLength(2)); });
  expect(ended[1]).toBe("two true 1");
  expect(result.current).toMatchObject({ total: 2, saved: 1, refused: 1, state: "done" });
});

it("places in words: the two oxygen sensors never look the same", () => {
  expect([placeWords("before_cat", null), placeWords("after_cat", null)]).toEqual(["Before converter", "After converter"]);
  expect([placeWords("front", "both"), placeWords("rear", "left"), placeWords(null, null)]).toEqual(["Front, both sides", "Rear left", ""]);
});
