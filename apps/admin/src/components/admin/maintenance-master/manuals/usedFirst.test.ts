import { describe, expect, it } from "vitest";
import { usedFirstIds } from "./ManualModelPage";
import type { ManualSummary, ModelFamilyRow } from "./manualsApi";

const book = (id: string, over: Partial<ManualSummary>): ManualSummary => ({
  id, market: "JP", title: id, status: "checked", page_from: 1, page_to: 1, page_count: 1, progress_page: null,
  created_at: null, doc_type: "owners_manual", engine_codes: ["8NR-FTS"], ...over,
});
const family = (manuals: ManualSummary[]): ModelFamilyRow =>
  ({ platform_id: "p", code: "NGX10", maker: "Toyota", label: null, name: "C-HR", also_sold_as: [], catalogue_cars: 4, manual_status: "checked", manuals });

describe("Used first = the newest edition of the same market, kind and engine (review 4.4)", () => {
  it("the 2019 edition is used first; the 2017 one is the backup", () => {
    const ids = usedFirstIds([family([
      book("2017", { year_from: 2016, month_from: 12 }),
      book("2019", { year_from: 2018, month_from: 5 }),
    ])]);
    expect([...ids]).toEqual(["2019"]);
  });
  it("a book of another market or engine is used first for its own cars", () => {
    const ids = usedFirstIds([family([
      book("jp-turbo", { year_from: 2018 }),
      book("jp-hybrid", { year_from: 2016, engine_codes: ["2ZR-FXE"] }),
      book("eu", { market: "EU", year_from: 2016 }),
    ])]);
    expect([...ids].sort()).toEqual(["eu", "jp-hybrid", "jp-turbo"]);
  });
  it("a printed date beats the build month; a book not checked is never used", () => {
    const ids = usedFirstIds([family([
      book("printed-2020", { printed_date: "2020-03-01", year_from: 2016 }),
      book("built-2019", { year_from: 2019 }),
      book("waiting", { status: "waiting_check", printed_date: "2024-01-01" }),
    ])]);
    expect([...ids]).toEqual(["printed-2020"]);
  });
});
