/**
 * @vitest-environment jsdom
 *
 * Plan T (7 Dec): each value shows the line the book prints and its English ("Book says" / "In English"), and the
 * page can be translated on request beside the picture. The fixture is the same as CheckSpecsView.sure.test.tsx.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManualDetail, SpecRow } from "./manualsApi";
import { CheckSpecsView } from "./CheckSpecsView";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return {
    ...real,
    getManualPageUrl: vi.fn().mockResolvedValue("https://example.invalid/page.pdf"),
    getDecideDryRun: vi.fn().mockResolvedValue({ sureIds: [] }),
    translateManualPage: vi.fn(),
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

describe("Plan T: the book's own words", () => {
  it("shows Book says and In English under the value", async () => {
    renderView([{ ...spec("a"), printed_text: "冷却水 4.6L", printed_text_en: "Coolant 4.6 L" } as SpecRow]);
    const words = await screen.findByTestId("mm-book-words");
    expect(words.textContent).toContain("Book says");
    expect(words.textContent).toContain("冷却水 4.6L");
    expect(words.textContent).toContain("In English");
    expect(words.textContent).toContain("Coolant 4.6 L");
  });

  it("an English book shows only Book says", async () => {
    renderView([{ ...spec("a"), printed_text: "Coolant 4.6 L", printed_text_en: null } as SpecRow]);
    const words = await screen.findByTestId("mm-book-words");
    expect(words.textContent).toContain("Coolant 4.6 L");
    expect(words.textContent).not.toContain("In English");
  });

  it("a waiting value with no words yet says they are coming, and after two tries points at the page translation", async () => {
    const { unmount } = renderView([spec("a")]);
    expect((await screen.findByTestId("mm-book-words-waiting")).textContent).toContain("Getting the book");
    unmount();
    renderView([{ ...spec("a"), printed_tries: 2 } as SpecRow]);
    expect((await screen.findByTestId("mm-book-words-waiting")).textContent).toContain("English tab");
  });

  it("the English tab shows the page in English in the picture's place, and Original brings the picture back", async () => {
    vi.mocked(api.translateManualPage).mockResolvedValue({ page: 412, text_en: "Coolant: 4.6 L", cached: false });
    renderView([spec("a")]);
    expect((await screen.findByTestId("mm-page-tab-original")).getAttribute("aria-selected")).toBe("true");
    expect(api.translateManualPage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("mm-page-tab-english"));
    expect(api.translateManualPage).toHaveBeenCalledWith("t", "book-1", 412);
    expect((await screen.findByTestId("mm-page-english")).textContent).toContain("Coolant: 4.6 L");
    expect(screen.getByTestId("mm-page-tab-english").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("mm-page-tab-original"));
    await waitFor(() => expect(screen.queryByTestId("mm-page-english")).toBeNull());
    // Back to English: already translated, so no second call.
    fireEvent.click(screen.getByTestId("mm-page-tab-english"));
    expect((await screen.findByTestId("mm-page-english")).textContent).toContain("Coolant: 4.6 L");
    expect(api.translateManualPage).toHaveBeenCalledTimes(1);
  });

  it("a failed translation says why and offers Try again", async () => {
    vi.mocked(api.translateManualPage).mockRejectedValue(new Error("The page could not be translated. Try again in a minute."));
    renderView([spec("a")]);
    fireEvent.click(await screen.findByTestId("mm-page-tab-english"));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be translated");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
