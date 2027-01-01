/**
 * @vitest-environment jsdom
 *
 * R9-4 (docs/manuals-self-running-audit.md): one book's page shows "N problems" when Roam found some, and a check that
 * fails never blocks the page — the book, its pages and its values are all still there.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManualDetail } from "./manualsApi";
import type { LibDoc, LibModel } from "./library/libraryModel";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return { ...real, getManualHealth: vi.fn() };
});
vi.mock("./ManualModelPage", () => ({
  useModelShelf: () => ({ details, error: "", loaded: true, lib, load: () => Promise.resolve() }),
}));
import * as api from "./manualsApi";
import { ManualDocumentPage } from "./ManualDocumentPage";

const NOW = "2026-12-04T10:00:00Z";
const MANUAL = "m-1";

const bookRow = {
  id: MANUAL,
  platform_id: "p-1",
  market: "JP",
  title: "Toyota Roomy 2019 owner's manual",
  status: "checked",
  page_count: 300,
  page_from: 10,
  page_to: 12,
  progress_page: null,
  uploaded_at: NOW,
  checked_at: NOW,
  doc_type: "owners_manual",
  printed_pages: [10, 11, 12],
  page_offset: 0,
  year_from: 2019,
  created_at: NOW,
};

const detail: ManualDetail = {
  manual: bookRow,
  platform: null,
  versions: [],
  sibling_families: [],
  missing_vehicles: [],
  superseded: {},
  progress: { page_from: 10, page_to: 12, pages_total: 3, pages_done: 3, pages_failed: 0, pages_pending: 0, pages_skipped: 0, page: null },
  pages: [10, 11, 12].map((pdf_page) => ({
    pdf_page,
    printed_page: pdf_page,
    status: "done",
    attempts: 1,
    error: null,
    rows_found: 2,
    rows_dropped: null,
  })),
  rows: [],
  specs: [],
};

const doc: LibDoc = {
  key: "sha-1",
  title: bookRow.title,
  docType: "owners_manual",
  market: "JP",
  status: "checked",
  copies: [{ manual: { ...bookRow, page_jobs: 3 }, family: { platform_id: "p-1" } as never, version: "2WD" }],
  pageCount: 300,
  pagesToRead: 3,
  run: { from_year: 2016, from_month: null, to_year: 2020, to_month: null },
  uploadedAt: NOW,
  checkedAt: NOW,
  stuck: false,
  problemCount: 3,
  hasProblems: true,
};
const lib: LibModel = {
  key: "toyota|roomy",
  make: "Toyota",
  model: "Roomy",
  body: null,
  alsoSoldAs: [],
  families: [],
  versions: ["2WD"],
  periods: [],
  docs: [doc],
};
const details: Record<string, ManualDetail> = { [MANUAL]: detail };

function page() {
  return render(
    <ManualDocumentPage
      token="t"
      model={{ key: "toyota|roomy", name: "Toyota Roomy", platformIds: ["p-1"] }}
      docKey="sha-1"
      canEdit={false}
      canApprove={false}
      refreshKey={0}
      onBack={() => {}}
      onOpenCheck={() => {}}
      onUpload={() => {}}
      onChanged={() => {}}
    />,
  );
}

beforeEach(() => {
  vi.mocked(api.getManualHealth).mockResolvedValue({
    count: 3,
    problems: [
      {
        kind: "outside_run",
        count: 2,
        reason: "Values on a car built outside the years this book's own cars were built (Sep 2013 – Jan 2020)",
        cars: ["Honda Fit · GR1 · Feb 2020 – Dec 2026"],
      },
      { kind: "unknown_word", count: 1, reason: "The page's own words name a kind of car, a fuel or a body Roam has no word for", words: ["e-power"] },
    ],
  });
});
afterEach(cleanup);

describe("one book's page", () => {
  it("shows how many problems the book has, in plain words", async () => {
    page();
    await waitFor(() => expect(screen.getByTestId("mlib-problems")).toBeTruthy());
    expect(screen.getByText("3 problems")).toBeTruthy();
    expect(screen.getByText(/Honda Fit · GR1/)).toBeTruthy();
    expect(screen.getByText(/“e-power”/)).toBeTruthy();
    expect(api.getManualHealth).toHaveBeenCalledWith("t", MANUAL);
  });

  it("a check that fails never blocks the page: the book is still here", async () => {
    vi.mocked(api.getManualHealth).mockRejectedValueOnce(new Error("The server did not answer."));
    page();
    // the book's own content is drawn whatever the check does
    expect(screen.getByText(bookRow.title)).toBeTruthy();
    await waitFor(() => expect(screen.getByText("This book was not checked")).toBeTruthy());
    expect(screen.getByText(/The check could not be read/)).toBeTruthy();
    expect(screen.getByTestId("mlib-problems-retry")).toBeTruthy();
  });

  it("says whether its cars have an oil monitor, and the page that proves it", () => {
    const show = (oil_monitor: "every_car" | "some_cars" | "none" | null, oil_monitor_printed_page: number | null) => {
      details[MANUAL] = { ...detail, manual: { ...bookRow, oil_monitor, oil_monitor_printed_page } };
      page();
    };
    show("every_car", 398);
    expect(screen.getByText("Has an oil monitor")).toBeTruthy();
    expect(screen.getByText("Page 398")).toBeTruthy();
    cleanup();
    show("some_cars", 299);
    expect(screen.getByText("Oil monitor on some versions only")).toBeTruthy();
    cleanup();
    show("none", null);
    expect(screen.queryByText(/oil monitor/i)).toBeNull();
    details[MANUAL] = detail;
  });

  it("a book with no problems shows no card at all", async () => {
    vi.mocked(api.getManualHealth).mockResolvedValueOnce({ count: 0, problems: [] });
    page();
    await waitFor(() => expect(api.getManualHealth).toHaveBeenCalled());
    expect(screen.queryByTestId("mlib-problems")).toBeNull();
    expect(screen.getByText(bookRow.title)).toBeTruthy();
  });
});
