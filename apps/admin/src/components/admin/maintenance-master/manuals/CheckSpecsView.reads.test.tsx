/**
 * @vitest-environment jsdom
 *
 * Step E (E-2 / W-14): a waiting row whose page was read more than once shows EVERY answer side by side — the first
 * read (the row's own figure), the second and the third — and a read that found no row says "printed nothing". A row
 * read once is unchanged, and the row keeps its own buttons (Approve, Edit) beside the answers.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManualDetail, SpecRow } from "./manualsApi";
import { CheckSpecsView } from "./CheckSpecsView";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return {
    ...real,
    getManualPageUrl: vi.fn().mockResolvedValue("https://example.invalid/page.pdf"),
    approveSpec: vi.fn(),
    approveAllSpecs: vi.fn(),
    patchSpec: vi.fn(),
    rejectSpec: vi.fn(),
  };
});
import * as api from "./manualsApi";

function spec(over: Partial<SpecRow> = {}): SpecRow {
  return {
    id: "spec-1",
    manual_id: "book-1",
    kind: "fluid",
    key: "coolant_capacity_l",
    value: { value: "4.6", unit: "L" },
    applies_to: null,
    version_ids: [],
    status: "draft",
    confidence: "likely",
    draft_note: null,
    evidence_page: 412,
    printed_page: 408,
    now: [],
    matches: false,
    ...over,
  } as SpecRow;
}

function detailOf(specs: SpecRow[]): ManualDetail {
  return {
    manual: {
      id: "book-1",
      platform_id: "platform-1",
      extra_platform_ids: [],
      market: "JP",
      title: "Honda Fit 2013-2020",
      status: "waiting_check",
      page_count: 300,
      page_from: 412,
      page_to: 412,
      pages: [412],
      page_offset: 0,
      engine_codes: null,
      model_codes: null,
      powertrain: null,
      page_engine_cc: null,
    },
    specs,
    versions: [],
    now: {},
    superseded: {},
    sibling_families: [],
    missing_vehicles: [],
  } as unknown as ManualDetail;
}

function renderView(specs: SpecRow[]) {
  return render(
    <CheckSpecsView
      token="t"
      detail={detailOf(specs)}
      modelName="Honda Fit"
      canApprove
      canEdit
      onBack={() => {}}
      onChanged={() => {}}
    />,
  );
}

beforeEach(() => {
  vi.mocked(api.getManualPageUrl).mockResolvedValue("https://example.invalid/page.pdf");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the answers of every read", () => {
  it("three reads: all three answers sit side by side, and the disagreeing chip is shown", () => {
    renderView([spec({
      second_read: { reader: "gemini", value: "4.4", unit: "L", agrees: false },
      third_read: { reader: "deepseek", value: null, unit: null, agrees: false },
    })]);

    const block = screen.getByTestId("mm-spec-reads");
    expect(block.textContent).toContain("First read");
    expect(block.textContent).toContain("4.6 L");
    expect(block.textContent).toContain("Second read");
    expect(block.textContent).toContain("4.4 L");
    expect(block.textContent).toContain("Third read");
    expect(block.textContent).toContain("printed nothing");
    expect(block.textContent).toContain("Hard to read");
    // The row keeps its own buttons: Approve this figure and the fix drawer.
    expect(screen.getAllByRole("button", { name: /approve/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /^edit$/i })).toBeTruthy();
  });

  it("two reads: the second answer is beside the first, and no chip claims a third", () => {
    renderView([spec({ second_read: { reader: "gemini", value: "4.4", unit: "L", agrees: false } })]);
    const block = screen.getByTestId("mm-spec-reads");
    expect(block.textContent).toContain("First read");
    expect(block.textContent).toContain("Second read");
    expect(block.textContent).not.toContain("Third read");
    expect(block.textContent).not.toContain("Hard to read");
  });

  it("one read: the row is exactly as it was, with no reads block", () => {
    renderView([spec()]);
    expect(screen.queryByTestId("mm-spec-reads")).toBeNull();
    expect(screen.getAllByRole("button", { name: /approve/i }).length).toBeGreaterThan(0);
  });
});
