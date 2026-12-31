// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../utils/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));

import { announcePendingCatalogCount, loadPendingCatalogCount } from "./pendingCatalogCounts";
import { PENDING_CATALOG_COUNTS_EVENT } from "./pendingCatalogEvent";

const answers = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
afterEach(() => vi.unstubAllGlobals());

describe("pending catalog count (menu badge = page)", () => {
  it("is the database's number, asked of the catalogue's own function", async () => {
    answers('{"waiting":12}');
    expect(await loadPendingCatalogCount()).toBe(12);
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toMatch(/\/platform-catalog\/.*\/admin\/car-jobs\/count$/);
  });
  it("0 is a real answer", async () => {
    answers('{"waiting":0}');
    expect(await loadPendingCatalogCount()).toBe(0);
  });
  it("fails out loud, never as 0", async () => {
    answers('{"error":"down"}', 500);
    await expect(loadPendingCatalogCount()).rejects.toThrow("down");
    answers("{}");
    await expect(loadPendingCatalogCount()).rejects.toThrow("Couldn't count");
    answers("<html>");
    await expect(loadPendingCatalogCount()).rejects.toThrow("didn't work");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(loadPendingCatalogCount()).rejects.toThrow("No connection");
  });
  it("tells the menu the new number", () => {
    const seen: number[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ total: number }>).detail.total);
    window.addEventListener(PENDING_CATALOG_COUNTS_EVENT, on);
    announcePendingCatalogCount(6);
    window.removeEventListener(PENDING_CATALOG_COUNTS_EVENT, on);
    expect(seen).toEqual([6]);
  });
});
