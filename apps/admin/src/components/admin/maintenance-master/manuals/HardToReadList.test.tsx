/**
 * @vitest-environment jsdom
 *
 * Step E (E-2 / W-14): the "Hard to read" list — the values whose reads still differ, grouped by book, with the count,
 * opening the book's own check screen. Loading, empty and error states each have their own words and their own test id,
 * and every action is a real button (never a link, never a browser pop-up).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HardToReadRow } from "./manualsApi";
import { HardToReadList } from "./HardToReadList";

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return { ...real, getHardToRead: vi.fn() };
});
import * as api from "./manualsApi";

function row(over: Partial<HardToReadRow> = {}): HardToReadRow {
  return {
    spec_row_id: "spec-1",
    manual_id: "book-1",
    platform_id: "platform-1",
    title: "Honda Fit 2013-2020",
    make: "Honda",
    model: "Fit",
    market: "JP",
    kind: "fluid",
    spec_key: "coolant_capacity_l",
    value_text: "4.6",
    reason: "The page was read three times and the answers still differ.",
    evidence_page: 412,
    second_read: { reader: "gemini", value: "4.4", unit: "L", agrees: false },
    third_read: { reader: "deepseek", value: null, unit: null, agrees: false },
    ...over,
  };
}

beforeEach(() => {
  vi.mocked(api.getHardToRead).mockResolvedValue({ count: 1, rows: [row()] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the Hard to read list", () => {
  it("groups the values by book, with the count, and shows every read", async () => {
    render(<HardToReadList token="t" onClose={() => {}} onOpenBook={() => {}} />);

    expect(screen.getByTestId("mm-hard-to-read-loading")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("mm-hard-to-read-book")).toBeTruthy());

    expect(screen.getByText("Honda Fit 2013-2020")).toBeTruthy();
    expect(screen.getByText("1 value")).toBeTruthy();
    // Every answer is shown, and a read that found no row says so.
    expect(screen.getByTestId("mm-hard-to-read-row").textContent).toContain("First read: 4.6");
    expect(screen.getByTestId("mm-hard-to-read-row").textContent).toContain("Second read: 4.4 L");
    expect(screen.getByTestId("mm-hard-to-read-row").textContent).toContain("Third read: printed nothing");
    expect(screen.getByTestId("mm-hard-to-read-row").textContent).toContain("page 412");
  });

  it("opens the book's own row view, with the book that was clicked", async () => {
    const open = vi.fn();
    render(<HardToReadList token="t" onClose={() => {}} onOpenBook={open} />);
    await waitFor(() => expect(screen.getByTestId("mm-hard-to-read-open")).toBeTruthy());

    fireEvent.click(screen.getByTestId("mm-hard-to-read-open"));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ manual_id: "book-1", platform_id: "platform-1" }));
  });

  it("counts each book on its own when two books hold hard-to-read values", async () => {
    vi.mocked(api.getHardToRead).mockResolvedValue({
      count: 3,
      rows: [row(), row({ spec_row_id: "spec-2" }), row({ spec_row_id: "spec-3", manual_id: "book-2", title: "Toyota Vitz 2010" })],
    });
    render(<HardToReadList token="t" onClose={() => {}} onOpenBook={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId("mm-hard-to-read-book")).toHaveLength(2));

    const books = screen.getAllByTestId("mm-hard-to-read-book");
    expect(books[0].textContent).toContain("2 values");
    expect(books[0].textContent).toContain("Honda Fit 2013-2020");
    expect(books[1].textContent).toContain("1 value");
    expect(books[1].textContent).toContain("Toyota Vitz 2010");
  });

  it("says plainly when nothing is hard to read", async () => {
    vi.mocked(api.getHardToRead).mockResolvedValue({ count: 0, rows: [] });
    render(<HardToReadList token="t" onClose={() => {}} onOpenBook={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-hard-to-read-empty")).toBeTruthy());
    expect(screen.getByText("Nothing is hard to read.")).toBeTruthy();
    expect(screen.queryByTestId("mm-hard-to-read-book")).toBeNull();
  });

  it("shows the error with a real Try again button, and reads the list again", async () => {
    vi.mocked(api.getHardToRead).mockRejectedValueOnce(new Error("The list could not be read."));
    render(<HardToReadList token="t" onClose={() => {}} onOpenBook={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-hard-to-read-error")).toBeTruthy());
    expect(screen.getByText("The list could not be read.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(screen.getByTestId("mm-hard-to-read-book")).toBeTruthy());
    expect(vi.mocked(api.getHardToRead)).toHaveBeenCalledTimes(2);
  });

  it("closes with its own button, never a browser pop-up", async () => {
    const close = vi.fn();
    render(<HardToReadList token="t" onClose={close} onOpenBook={() => {}} />);
    fireEvent.click(screen.getByTestId("mm-hard-to-read-close"));
    expect(close).toHaveBeenCalled();
  });
});
