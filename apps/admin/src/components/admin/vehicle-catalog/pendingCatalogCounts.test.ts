// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const summary = vi.fn();
const conflicts = vi.fn();
vi.mock("../../../services/researchEngineService", () => ({ researchApi: { summary: (t: string) => summary(t) } }));
vi.mock("../../../services/partsAutoMatchApi", () => ({ fetchAutoMatchConflicts: (t: string) => conflicts(t) }));

import { announcePendingCatalogCounts, loadPendingCatalogCounts, pendingCatalogTotal } from "./pendingCatalogCounts";
import { PENDING_CATALOG_COUNTS_EVENT } from "./pendingCatalogEvent";

describe("pending catalog counts (sidebar badge = tab counts)", () => {
  beforeEach(() => {
    summary.mockReset();
    conflicts.mockReset();
  });

  it("parts = needs review + open browser checks; vehicles; open matches", async () => {
    summary.mockResolvedValue({ needsReview: 1, browserCheckOpen: 32, vehiclesNeedsReview: 3, enabled: false });
    conflicts.mockResolvedValue({ totalsByStatus: { open: 6 } });
    const c = await loadPendingCatalogCounts("t");
    expect(c).toEqual({ parts: 33, vehicles: 3, matches: 6, engineOff: true });
    expect(pendingCatalogTotal({ parts: 33, vehicles: 3, matches: 6 })).toBe(42);
  });

  it("one failed read leaves only that count empty", async () => {
    summary.mockRejectedValue(new Error("down"));
    conflicts.mockResolvedValue({ totalsByStatus: { open: 2 } });
    const c = await loadPendingCatalogCounts("t");
    expect(c).toEqual({ parts: null, vehicles: null, matches: 2, engineOff: null });
  });

  it("tells the sidebar the new total", () => {
    const seen: number[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ total: number }>).detail.total);
    window.addEventListener(PENDING_CATALOG_COUNTS_EVENT, on);
    announcePendingCatalogCounts({ parts: 5, vehicles: 1, matches: 0 });
    window.removeEventListener(PENDING_CATALOG_COUNTS_EVENT, on);
    expect(seen).toEqual([6]);
  });
});
