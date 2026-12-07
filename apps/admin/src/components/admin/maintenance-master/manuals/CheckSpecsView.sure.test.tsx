/**
 * @vitest-environment jsdom
 *
 * 7 Dec: "Approve all N Roam is sure of" counts only the values Roam's own rule would approve (the book's dry run
 * `sureIds`). Before, a value placed on a car counted as sure even when the rule held it (the readings disagree, or the
 * book prints two figures for one car): Honda Fit 2020 offered 11 "sure" values, and the rule held all 11.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManualDetail, SpecRow } from "./manualsApi";
import { CheckSpecsView } from "./CheckSpecsView";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return {
    ...real,
    getManualPageUrl: vi.fn().mockResolvedValue("https://example.invalid/page.pdf"),
    getDecideDryRun: vi.fn(),
    approveSpec: vi.fn(),
    approveAllSpecs: vi.fn(),
    patchSpec: vi.fn(),
    rejectSpec: vi.fn(),
  };
});
import * as api from "./manualsApi";

/** A value the owner already ticked onto a car: the screen's old test called this "sure" on its own. */
function spec(id: string): SpecRow {
  return {
    id,
    manual_id: "book-1",
    kind: "fluid",
    key: "coolant_capacity_l",
    value: { value: "4.6", unit: "L" },
    applies_to: null,
    version_ids: ["car-1"],
    status: "draft",
    confidence: "confirmed",
    draft_note: null,
    evidence_page: 412,
    printed_page: 408,
    now: [],
    matches: false,
  } as unknown as SpecRow;
}

function detailOf(specs: SpecRow[]): ManualDetail {
  return {
    manual: {
      id: "book-1",
      platform_id: "platform-1",
      extra_platform_ids: [],
      market: "JP",
      title: "Honda Fit 2020",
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
      onChanged={async () => {}}
      crumbs={{ onLibrary: () => {}, make: "Honda", onMake: () => {} } as never}
    />,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Approve all Roam is sure of", () => {
  it("counts nothing a held value: the rule holds both, so 0 and the button is off", async () => {
    vi.mocked(api.getDecideDryRun).mockResolvedValue({ sureIds: [] } as never);
    renderView([spec("a"), spec("b")]);
    await waitFor(() => expect(api.getDecideDryRun).toHaveBeenCalledWith("t", "book-1"));
    const button = screen.getByTestId("mm-approve-sure");
    expect(button.textContent).toContain("Approve all 0 Roam is sure of");
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("counts only the values the rule would approve", async () => {
    vi.mocked(api.getDecideDryRun).mockResolvedValue({ sureIds: ["a"] } as never);
    renderView([spec("a"), spec("b")]);
    await waitFor(() => expect(screen.getByTestId("mm-approve-sure").textContent).toContain("Approve all 1 Roam is sure of"));
  });

  it("an old server with no answer, or a failed call, makes nothing sure", async () => {
    vi.mocked(api.getDecideDryRun).mockRejectedValue(new Error("offline"));
    renderView([spec("a")]);
    await waitFor(() => expect(api.getDecideDryRun).toHaveBeenCalled());
    expect(screen.getByTestId("mm-approve-sure").textContent).toContain("Approve all 0 Roam is sure of");
  });
});
