/**
 * @vitest-environment jsdom
 *
 * B4 "Choose the right figure" (docs/stitch/manuals-choose-figure-dominion-prompt.txt): screens 2–5 — nothing picked,
 * two figures as choices, the rose card, saved with undo.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookTablesAnswer, DecideTable, TableFigure } from "./manualsApi";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return { ...real, getBookTables: vi.fn(), decideTable: vi.fn(), undoTableDecision: vi.fn() };
});
vi.mock("./PdfPagePreview", () => ({ PdfPagePreview: ({ page }: { page: number }) => <div data-testid="page-picture">pdf {page}</div> }));
import * as api from "./manualsApi";
import { ChooseFigurePage } from "./ChooseFigurePage";
import { figureConflicts, quickGroups, settledCount, summaryLine, type Picks } from "./chooseFigureModel";

const CARS = [
  { id: "c1", name: "Diesel · XZB40", years: "2011–2015", fuel: "Diesel", drive: "2WD", gearbox: "Manual" },
  { id: "c2", name: "Diesel · XZB50", years: "2011–2015", fuel: "Diesel", drive: "2WD", gearbox: "Manual" },
  { id: "c3", name: "LPG · BZB40", years: "2011–2016", fuel: "LPG", drive: "2WD", gearbox: "Manual" },
];

const fig = (id: string, value: string, words: string | null, label = ""): TableFigure => ({
  id,
  page: 215,
  value_text: value,
  words,
  label_key: label,
  core: value.replace(/\s*L$/, ""),
  cars: [],
  condition_by_car: { c1: "", c2: "", c3: "" },
});

const coolant: DecideTable = {
  id: "fluid:coolant_capacity_l",
  kind: "fluid",
  key: "coolant_capacity_l",
  pages: [215],
  clash: true,
  figures: [
    fig("f1", "17.5 L", "Diesel, without power heater switch", "without heater power switch"),
    fig("f2", "22 L", "Diesel, with power heater switch", "with heater power switch"),
    fig("f3", "18.5 L", "With reheat mechanism, without power heater switch", "reheat without"),
  ],
  held: [],
};

const oil: DecideTable = {
  id: "fluid:transmission_oil_capacity_l",
  kind: "fluid",
  key: "transmission_oil_capacity_l",
  pages: [216],
  clash: true,
  figures: [fig("o1", "2.9 L", null), fig("o2", "3.4 L", null)],
  held: [],
};

const answer: BookTablesAnswer = { cars: CARS, tables: [coolant, oil], on_cars: 41, page_offset: 0 };

function open(tableId: string) {
  return render(
    <ChooseFigurePage
      token="t"
      manualId="m-1"
      bookTitle="Toyota Coaster 2013 owner's manual"
      tableId={tableId}
      canDecide
      onBack={() => undefined}
      onOpenBook={() => undefined}
    />,
  );
}

const chip = (card: HTMLElement, name: string) => within(card).getByRole("button", { name: new RegExp(name) });

beforeEach(() => {
  vi.mocked(api.getBookTables).mockResolvedValue(answer);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("chooseFigureModel", () => {
  it("two figures with no words on one car: the later one is rose, the first keeps the car", () => {
    const picks: Picks = { o1: { cars: ["c1", "c2", "c3"], aside: false }, o2: { cars: ["c1"], aside: false } };
    const conflicts = figureConflicts(oil, picks);
    expect([...conflicts.keys()]).toEqual(["o2"]);
    expect(conflicts.get("o2")).toEqual({ cars: ["c1"], others: ["2.9 L"] });
    expect(settledCount(oil, picks)).toBe(1);
  });

  it("two figures with different printed words on one car are choices, not a clash", () => {
    const picks: Picks = { f1: { cars: ["c1", "c2"], aside: false }, f2: { cars: ["c1", "c2"], aside: false }, f3: { cars: [], aside: true } };
    expect(figureConflicts(coolant, picks).size).toBe(0);
    expect(settledCount(coolant, picks)).toBe(3);
    const line = summaryLine(coolant, picks, CARS);
    expect(line).toContain("2 cars get two choices: 17.5 L (Diesel, without power heater switch) and 22 L (Diesel, with power heater switch).");
    expect(line).toMatch(/1 car gets no .+ figure from this table\./);
    expect(line).toContain("18.5 L stays in the book, set aside.");
  });

  it("an already-approved figure of the book counts on its car", () => {
    const table = { ...oil, held: [{ ...fig("h", "3.0 L", null), cars: ["c3"] }] };
    const conflicts = figureConflicts(table, { o1: { cars: ["c3"], aside: false }, o2: { cars: [], aside: true } });
    expect(conflicts.get("o1")).toEqual({ cars: ["c3"], others: ["3.0 L"] });
  });

  it("quick buttons only for words the cars differ on", () => {
    expect(quickGroups(CARS).map((g) => g.label)).toEqual(["All diesel cars", "All LPG cars"]);
  });
});

describe("ChooseFigurePage", () => {
  it("screen 2: nothing picked — every card says no cars yet and the main button waits", async () => {
    open(coolant.id);
    await screen.findAllByText("No cars yet", undefined, { timeout: 5000 });
    expect(screen.getAllByText("No cars yet")).toHaveLength(3);
    expect(screen.getByTestId("mlib-choose-figure-settled").textContent).toBe("0 of 3 figures settled");
    expect(screen.getByRole("button", { name: "Use these" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Give each figure its cars, or mark it not for our cars")).toBeTruthy();
    expect(screen.getByTestId("page-picture").textContent).toBe("pdf 215");
  });

  it("screen 3: two figures share cars as choices, one set aside, and it saves the whole table at once", async () => {
    vi.mocked(api.decideTable).mockResolvedValue({
      decision_id: "d-1",
      run_id: "r-1",
      figures: [
        { row_id: "f1", cars: ["c1", "c2"], written: 2, refused: [] },
        { row_id: "f2", cars: ["c1", "c2"], written: 1, refused: [{ car_id: "c2", reason: "a newer edition already gives this figure for that car: Coaster 2016" }] },
      ],
      set_aside: 1,
      decided_at: "2026-12-06T14:41:00Z",
    });
    open(coolant.id);
    await screen.findAllByText("No cars yet", undefined, { timeout: 5000 });
    await screen.findByText("pdf 215", undefined, { timeout: 5000 }); // The page has set itself up; a click before that is wiped.
    const [card1, card2, card3] = [0, 1, 2].map((i) => screen.getByTestId(`mlib-figure-${i}`));
    fireEvent.click(within(card1).getByRole("button", { name: "All diesel cars" }));
    fireEvent.click(chip(card2, "XZB40"));
    fireEvent.click(chip(card2, "XZB50"));
    fireEvent.click(within(card3).getByRole("button", { name: "Not for our cars" }));
    expect(within(screen.getByTestId("mlib-figure-0")).getByText("Choice on 2 cars")).toBeTruthy();
    expect(screen.getByTestId("mlib-choose-figure-settled").textContent).toBe("3 of 3 figures settled");
    expect(screen.getByTestId("mlib-choose-figure-summary").textContent).toContain("2 cars get two choices");

    vi.mocked(api.getBookTables).mockResolvedValue({ ...answer, tables: [oil] });
    fireEvent.click(screen.getByRole("button", { name: "Use these" }));
    await screen.findByTestId("mlib-choose-figure-saved", undefined, { timeout: 5000 });
    expect(api.decideTable).toHaveBeenCalledWith("t", "m-1", {
      table_id: coolant.id,
      choices: [
        { figure_id: "f1", car_ids: ["c1", "c2"] },
        { figure_id: "f2", car_ids: ["c1", "c2"] },
      ],
      set_aside: ["f3"],
    });
    expect(screen.getAllByText("On 2 cars")).toHaveLength(1);
    expect(screen.getByText("On 1 car")).toBeTruthy();
    expect(screen.getByTestId("mlib-choose-figure-saved").textContent).toContain(
      "1 car was left out: a newer edition already gives this figure for that car: Coaster 2016.",
    );
    expect(screen.getByText("Not for our cars")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Next table: .* →/ })).toBeTruthy();
  });

  it("screen 4: two figures with no words on one car — rose card, the main button waits", async () => {
    open(oil.id);
    await screen.findAllByText("No cars yet", undefined, { timeout: 5000 });
    const [card1, card2] = [0, 1].map((i) => screen.getByTestId(`mlib-figure-${i}`));
    fireEvent.click(chip(card1, "XZB40"));
    fireEvent.click(chip(card1, "XZB50"));
    fireEvent.click(chip(card1, "BZB40"));
    fireEvent.click(chip(card2, "XZB40"));
    expect(screen.getByTestId("mlib-figure-1-rose").textContent).toContain("Needs words");
    expect(screen.getByTestId("mlib-figure-1-conflict").textContent).toContain("Diesel · XZB40 already gets 2.9 L for this item.");
    expect(screen.getAllByText("The book prints no words for this figure")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Use these" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Fix the rose card first")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("mlib-figure-1-conflict")).getByRole("button", { name: "Clear these cars" }));
    expect(screen.queryByTestId("mlib-figure-1-conflict")).toBeNull();
  });

  it("the page says what to do: Roam's ticks start checked, and the words to look up are named", async () => {
    const guided: DecideTable = {
      ...oil,
      id: "fluid:engine_oil_grade",
      key: "engine_oil_grade",
      figures: [
        { ...fig("g1", "0W-30", "Diesel"), suggested: ["c1", "c2"], unchecked: [] },
        { ...fig("g2", "5W-30", "Short frame vehicle, without heater"), suggested: [], unchecked: ["Short frame vehicle", "without heater"] },
      ],
    };
    vi.mocked(api.getBookTables).mockResolvedValue({ ...answer, tables: [guided] });
    open(guided.id);
    const guide = await screen.findByTestId("mlib-choose-figure-guide", undefined, { timeout: 5000 });
    expect(guide.textContent).toContain("How to finish this table");
    expect(guide.textContent).toContain("Roam ticked the cars for 1 of the 2 figures");
    expect(guide.textContent).toContain("Your cars don't record “Short frame vehicle”, “without heater”");
    expect(guide.textContent).toContain("Use these");
    expect(screen.getByTestId("mlib-figure-ticked-g1").textContent).toContain("Roam ticked 2 cars from these words. Check them.");
    expect(screen.getByTestId("mlib-figure-lookup-g2").textContent).toContain("Short frame vehicle");
    expect(within(screen.getByTestId("mlib-figure-0")).getByText("2 cars")).toBeTruthy();
  });

  it("screen 5: undo puts the table back to deciding", async () => {
    vi.mocked(api.decideTable).mockResolvedValue({ decision_id: "d-2", run_id: "r-2", figures: [], set_aside: 2, decided_at: "" });
    vi.mocked(api.undoTableDecision).mockResolvedValue({ rows_returned: 2, values_restored: 0 });
    open(oil.id);
    await screen.findAllByText("No cars yet", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Set this table aside" }));
    await screen.findByTestId("mlib-choose-figure-saved", undefined, { timeout: 5000 });
    expect(api.decideTable).toHaveBeenCalledWith("t", "m-1", { table_id: oil.id, choices: [], set_aside: ["o1", "o2"] });
    expect(screen.getByText(/is set aside$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo this decision" }));
    await waitFor(() => expect(api.undoTableDecision).toHaveBeenCalledWith("t", "d-2"));
    await screen.findByTestId("mlib-choose-figure-panel");
  });
});
