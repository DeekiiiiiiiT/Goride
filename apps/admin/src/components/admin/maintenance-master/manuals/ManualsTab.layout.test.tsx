/**
 * @vitest-environment jsdom
 *
 * 5 Dec tidy-up: Roam's rule behind one button, tiles as filters, one Tools menu.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryResponse, ModelFamilyRow } from "./manualsApi";
import { docMatches, documentsOf, problemCount, type LibDoc } from "./library/libraryModel";
import { ManualsTab } from "./ManualsTab";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return {
    ...real,
    listModelFamilies: vi.fn(),
    listAllModelFamilies: vi.fn(),
    getLibrary: vi.fn(),
    getDecideSettings: vi.fn(),
    getDecideRuns: vi.fn(),
    getDecideDryRun: vi.fn(),
    getHealth: vi.fn(),
  };
});
import * as api from "./manualsApi";

const NOW = "2026-12-04T10:00:00Z";

/** One family with two books: one the health view flags, one it does not. */
function family(): ModelFamilyRow {
  return {
    platform_id: "p-1",
    code: "M900",
    maker: "Toyota",
    label: "Roomy · 2WD",
    name: "Toyota Roomy 2016–2020",
    also_sold_as: [],
    catalogue_cars: 2,
    manual_status: "checked",
    make: "Toyota",
    model: "Roomy",
    periods: [],
    cars: [],
    manuals: [
      book("m-flagged", "Toyota Roomy 2019 owner's manual", 3),
      book("m-clean", "Toyota Roomy 2016 owner's manual", 0),
    ],
  };
}

function book(id: string, title: string, problems: number) {
  return {
    id,
    make: "Toyota",
    model: "Roomy",
    market: "JP",
    title,
    status: "checked",
    page_from: 10,
    page_to: 20,
    page_count: 300,
    progress_page: null,
    created_at: NOW,
    uploaded_at: NOW,
    doc_type: "owners_manual",
    file_sha256: `${id}`.padEnd(64, "a").slice(0, 64),
    pages_count: 2,
    problem_count: problems,
    has_problems: problems > 0,
  };
}

function library(): LibraryResponse {
  return {
    totals: { makers: 1, models: 1, versions: 2, models_with_document: 1, documents: 2 },
    makers: [{ make: "Toyota", models: 1, versions: 2, models_with_document: 1, documents: 2, covers: [] }],
  };
}

beforeEach(() => {
  vi.mocked(api.listModelFamilies).mockImplementation((_token: string, opts: { hasManual?: string } = {}) =>
    Promise.resolve({
      items: opts.hasManual === "true" ? [family()] : [],
      page: 1,
      page_size: 25,
      total: opts.hasManual === "true" ? 1 : 0,
    }),
  );
  vi.mocked(api.listAllModelFamilies).mockImplementation((token: string, opts) => api.listModelFamilies(token, opts));
  vi.mocked(api.getLibrary).mockResolvedValue(library());
  vi.mocked(api.getDecideSettings).mockResolvedValue({ auto_approve: false });
  vi.mocked(api.getDecideRuns).mockResolvedValue({ runs: [] });
  vi.mocked(api.getDecideDryRun).mockResolvedValue({
    rows: 10, approved: 2, secondBook: 2, catalogue: 0, secondReadApproved: 0, needsSecondRead: 0,
    pagesNeedingRead: 0, estimatedCostUsd: 0, waiting: 8, setAside: 0, setAsideOlderEdition: 0,
    setAsideDuplicate: 0, byCode: {}, maxBatchMs: 0, complete: true, after: null, rowsLeft: 0,
  });
  vi.mocked(api.getHealth).mockResolvedValue({ health: null });
});

afterEach(cleanup);

describe("the library page layout (5 Dec tidy-up)", () => {
  const page = () =>
    render(
      <ManualsTab
        token="t"
        catalog={[]}
        rules={[]}
        categories={[]}
        canEdit
        canApprove
        onCountChanged={() => {}}
        onRulesChanged={() => {}}
      />,
    );

  it("Roam's rule is closed until its button is pressed, and the button says On or Off", async () => {
    page();
    const open = await screen.findByTestId("mm-rule-open");
    await waitFor(() => expect(open.textContent).toContain("Off"));
    expect(screen.queryByTestId("mm-decide-panel")).toBeNull();
    fireEvent.click(open);
    expect(screen.getByTestId("mm-decide-panel")).toBeTruthy();
    expect(screen.getByTestId("mm-decide-switch")).toBeTruthy();
    fireEvent.click(open);
    expect(screen.queryByTestId("mm-decide-panel")).toBeNull();
  });

  it("waiting and reading are not repeated as filter buttons; the tiles do it", async () => {
    page();
    const group = await screen.findByRole("group", { name: "View" });
    expect(group.textContent).not.toContain("Waiting for you");
    expect(group.textContent).not.toContain("Reading");
    expect(screen.queryByText("Show them")).toBeNull();
    // Nothing is being read, so there is no "0 being read" tile.
    expect(screen.queryByTestId("mlib-tile-reading")).toBeNull();
    fireEvent.click(screen.getByTestId("mlib-tile-waiting"));
    expect(screen.getByTestId("mlib-tile-waiting").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("mlib-tile-waiting"));
    expect(screen.getByTestId("mlib-tile-waiting").getAttribute("aria-pressed")).toBe("false");
  });

  it("the book jobs live in one Tools menu, not among the filters", async () => {
    page();
    const tools = await screen.findByTestId("mm-tools-open");
    expect(screen.queryByTestId("mm-recheck-every-book")).toBeNull();
    expect(screen.queryByTestId("mm-check-every-model-open")).toBeNull();
    fireEvent.click(tools);
    expect(screen.getByTestId("mm-recheck-every-book")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mm-check-every-model-open"));
    expect(screen.queryByTestId("mm-tools-menu")).toBeNull();
    // What is showing is said, with a way back.
    fireEvent.click(screen.getByTestId("mm-check-every-model-close"));
    expect(screen.queryByTestId("mm-check-every-model-close")).toBeNull();
  });
});
