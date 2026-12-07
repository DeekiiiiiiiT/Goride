/**
 * @vitest-environment jsdom
 *
 * R9-4 (docs/manuals-self-running-audit.md): the Manuals list's "Has problems" filter. The server counts every book's
 * problems in one query and sends the flag with each book; the button shows how many books are flagged and lists only
 * those. The filter is also plain logic (`docMatches`), tested here without a screen so a rule change is caught.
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
    counts: { approve: 0, wait: 0, second_read: 0, set_aside: 0, newer_edition: 0 },
    waiting_reasons: [],
    truncated: false,
    leftovers: 0,
  } as never);
  vi.mocked(api.getHealth).mockResolvedValue({ health: null });
});

afterEach(cleanup);

describe("the Manuals list's filter", () => {
  const doc = (over: Partial<LibDoc>): LibDoc => ({
    key: over.key ?? "k",
    title: "A book",
    docType: "owners_manual",
    market: "JP",
    status: "checked",
    copies: [],
    pageCount: 100,
    pagesToRead: 5,
    run: null,
    uploadedAt: NOW,
    checkedAt: null,
    stuck: false,
    problemCount: 0,
    hasProblems: false,
    ...over,
  });

  it("shows a book with problems only when the switch is on", () => {
    const flagged = doc({ key: "a", problemCount: 2, hasProblems: true });
    const clean = doc({ key: "b" });
    expect(docMatches(flagged, { status: "all", kind: "all" })).toBe(true);
    expect(docMatches(clean, { status: "all", kind: "all" })).toBe(true);
    expect(docMatches(flagged, { status: "all", kind: "all", problemsOnly: true })).toBe(true);
    expect(docMatches(clean, { status: "all", kind: "all", problemsOnly: true })).toBe(false);
    // the switch narrows a status or a kind too, never replaces it
    expect(docMatches(flagged, { status: "reading", kind: "all", problemsOnly: true })).toBe(false);
    expect(docMatches(flagged, { status: "checked", kind: "owners_manual", problemsOnly: true })).toBe(true);
  });

  it("counts the flagged books, and one PDF saved twice counts once", () => {
    const flagged = doc({ key: "a", problemCount: 2, hasProblems: true });
    expect(problemCount([flagged, doc({ key: "b" })])).toBe(1);

    const copies = [
      { manual: { ...book("m-1", "A book", 3) }, family: family(), version: "2WD" },
      { manual: { ...book("m-2", "A book", 1) }, family: family(), version: "4WD" },
    ];
    const [one] = documentsOf([{ ...family(), manuals: copies.map((c) => c.manual) }]);
    // the largest copy stands for the book, never 3 + 1
    expect(one.problemCount).toBe(3);
    expect(one.hasProblems).toBe(true);
  });

  it("the button shows the count and lists only the flagged book", async () => {
    render(
      <ManualsTab
        token="t"
        catalog={[]}
        rules={[]}
        categories={[]}
        canEdit={false}
        canApprove={false}
        onCountChanged={() => {}}
        onRulesChanged={() => {}}
      />,
    );
    const button = await screen.findByTestId("mm-has-problems-filter");
    await waitFor(() => expect(button.textContent).toContain("Has problems 1"));

    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("mlib-status-list")).toBeTruthy());
    expect(screen.getByText("Books with problems")).toBeTruthy();
    expect(screen.getByText("Toyota Roomy 2019 owner's manual")).toBeTruthy();
    expect(screen.queryByText("Toyota Roomy 2016 owner's manual")).toBeNull();
    // the doc row says how many problems it has, in plain words
    expect(screen.getByTestId("mlib-doc-problems").textContent).toContain("3 problems");

    // pressing it again shows the whole list again
    fireEvent.click(screen.getByTestId("mm-has-problems-filter"));
    await waitFor(() => expect(screen.queryByTestId("mlib-status-list")).toBeNull());
  });
});
