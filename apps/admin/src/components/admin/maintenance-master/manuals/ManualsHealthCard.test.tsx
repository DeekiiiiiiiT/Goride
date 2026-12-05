/**
 * @vitest-environment jsdom
 *
 * Step 6 item 3 (docs/manuals-self-running-audit.md §5): the health card. Green when nothing needs the owner; one
 * plain line per problem otherwise, every line with a real button. The numbers are mm_health's; only the words are made
 * here, so the pure `healthLines` is tested on its own and the card is rendered with a fixed answer.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HealthFacts } from "./manualsApi";
import { ageWords, healthLines, minutesSince, money, stopWords } from "./ManualsHealthCard";
import { ManualsHealthCard } from "./ManualsHealthCard";

/** A complete mm_health answer with nothing wrong unless a test overrides it. */
function maybeFacts(over: Partial<HealthFacts> = {}): HealthFacts {
  return {
    generated_at: "2026-12-04T17:30:00Z",
    books: { waiting: 0, checked: 115, reading: 0 },
    to_decide: { count: 0, oldest_at: null, marked: 0, older_rule: 0 },
    pages: {
      failed: 0,
      stuck: 0,
      queued: 0,
      empty: 1244,
      empty_with_figure_words: 0,
      maybe_missed: 0,
      failed_books: [],
      stuck_books: [],
    },
    worker: { last_ran_at: null, stopped: null },
    last_run: {
      id: "r-0",
      source: "worker",
      started_at: "2026-12-04T17:20:00Z",
      finished_at: null,
      stopped: null,
      approved: 3,
      waited: 2,
      undone_at: null,
    },
    car_match_stalled: 0,
    // Step 7 item 6: approved figures on a car their own printed words exclude (the clean-up leaves it at 0).
    wrong_car: 0,
    second_read: [],
    count: null,
    ...over,
  };
}

vi.mock("./manualsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./manualsApi")>();
  return { ...real, getHealth: vi.fn() };
});
import * as api from "./manualsApi";

const NOW = Date.parse("2026-12-04T17:30:00Z");

beforeEach(() => {
  vi.mocked(api.getHealth).mockResolvedValue({ health: maybeFacts() });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the health card's words", () => {
  it("green: nothing needs the owner, so no line is made", () => {
    const facts = maybeFacts();
    expect(healthLines(facts, { canApprove: true, nowMs: NOW })).toEqual([]);
  });

  it("books waiting: one line with the count, the top reasons and a real button", () => {
    const facts = maybeFacts({
      books: { waiting: 449, checked: 115, reading: 0 },
      count: {
        at: "2026-12-04T17:00:00Z",
        rows: 2915,
        would_approve: 13,
        waiting: 1555,
        set_aside: 1107,
        top: [{ code: "newer_edition", values: 1107 }, { code: "second_book", values: 272 }],
      },
    });
    const lines = healthLines(facts, { canApprove: true, nowMs: NOW });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: "waiting", button: "Show them", action: "waiting" });
    expect(lines[0].text).toContain("449 books waiting for you to check");
    expect(lines[0].text).toContain("(1,107)");
  });

  it("books to decide: only a problem once the oldest has waited over an hour", () => {
    const young = maybeFacts({ to_decide: { count: 98, oldest_at: "2026-12-04T17:10:00Z", marked: 98, older_rule: 0 } });
    expect(healthLines(young, { canApprove: true, nowMs: NOW })).toEqual([]);
    const old = maybeFacts({ to_decide: { count: 98, oldest_at: "2026-12-04T15:44:00Z", marked: 98, older_rule: 0 } });
    const lines = healthLines(old, { canApprove: true, nowMs: NOW });
    expect(lines[0]).toMatchObject({ key: "to-decide", button: "Decide them now", action: "run" });
    expect(lines[0].text).toContain("98 books still to decide");
    expect(lines[0].text).toContain("1 hour");
    // A read-only viewer cannot press the walk; the button still opens a real place.
    expect(healthLines(old, { canApprove: false, nowMs: NOW })[0]).toMatchObject({ button: "Show them", action: "waiting" });
    // With Roam's rule switched off the walk would refuse, so the button opens the switch instead of pretending.
    expect(healthLines(old, { canApprove: true, decideOn: false, nowMs: NOW })[0]).toMatchObject({
      button: "See Roam's rule",
      action: "rule",
    });
  });

  it("failed pages open the book they are on", () => {
    const facts = maybeFacts({
      pages: { ...maybeFacts().pages, failed: 2, failed_books: [{ manual_id: "m-1", title: "Hiace book", pages: 2 }] },
    });
    const lines = healthLines(facts, { canApprove: true, nowMs: NOW });
    expect(lines[0]).toMatchObject({ key: "pages-failed", button: "Open the book", action: "book", manualId: "m-1" });
    expect(lines[0].text).toBe("2 pages could not be read.");
  });

  it("a silent worker, a stopped run and stalled cars are lines too", () => {
    const facts = maybeFacts({
      worker: { last_ran_at: "2026-12-04T17:05:00Z", stopped: null },
      last_run: {
        id: "r-1",
        source: "worker",
        started_at: "2026-12-04T17:00:00Z",
        finished_at: null,
        stopped: "budget",
        approved: 2,
        waited: 3,
        undone_at: null,
      },
      car_match_stalled: 4,
    });
    const lines = healthLines(facts, { canApprove: true, nowMs: NOW });
    expect(lines.map((l) => l.key)).toEqual(["worker-stale", "run-stopped", "car-match"]);
    expect(lines[1].text).toContain("the reader's day's budget was used up");
    expect(lines[1].button).toBe("Run it again");
  });

  it("Step 7: a figure on a car its own words exclude is a line, and nothing when there is none", () => {
    const clean = maybeFacts({ wrong_car: 0 });
    expect(healthLines(clean, { canApprove: true, nowMs: NOW })).toEqual([]);
    const wrong = maybeFacts({ wrong_car: 2 });
    const lines = healthLines(wrong, { canApprove: true, nowMs: NOW });
    expect(lines.map((l) => l.key)).toEqual(["wrong-car"]);
    expect(lines[0].text).toBe("2 approved figures are on a car their own printed words exclude.");
    expect(lines[0].button).toBe("See Roam's rule");
  });

  it("second-read spend is only a line near the day's limit", () => {    const under = maybeFacts({ second_read: [{ provider: "gemini", pages: 20, usd: 0.4, cap_usd: 5, hard_stop: true }] });
    expect(healthLines(under, { canApprove: true, nowMs: NOW })).toEqual([]);
    const near = maybeFacts({ second_read: [{ provider: "gemini", pages: 200, usd: 4.2, cap_usd: 5, hard_stop: true }] });
    const lines = healthLines(near, { canApprove: true, nowMs: NOW });
    expect(lines[0]).toMatchObject({ key: "spend", button: "See Roam's rule" });
    expect(lines[0].text).toBe("Second reads have cost $4.20 of today's $5.00 limit.");
  });

  it("plain words: ages, money and why a run stopped", () => {
    expect(ageWords(0)).toBe("just now");
    expect(ageWords(1)).toBe("1 minute");
    expect(ageWords(59)).toBe("59 minutes");
    expect(ageWords(60)).toBe("1 hour");
    expect(ageWords(60 * 26)).toBe("1 day");
    expect(money(0.4)).toBe("$0.40");
    expect(stopWords("budget")).toContain("budget");
    expect(stopWords("locked")).toContain("another decide");
    expect(stopWords("anything else")).toBe("it stopped before finishing");
    expect(minutesSince(null)).toBeNull();
  });
});

describe("the health card", () => {
  it("says Roam is handling everything when nothing needs the owner", async () => {
    render(<ManualsHealthCard token="t" refreshKey={0} canApprove decideOn onShowWaiting={() => {}} onShowReading={() => {}} onRunEverything={() => {}} onOpenBook={() => {}} onShowStalled={() => {}} onSeeRule={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-health-title").textContent).toBe("Roam is handling everything"));
    expect(screen.getByTestId("mm-health-card").dataset.state).toBe("green");
    expect(screen.queryByTestId("mm-health-lines")).toBeNull();
    expect(screen.getByTestId("mm-health-facts").textContent).toContain("0 books waiting");
  });

  it("one line per problem, and every button does something real", async () => {
    vi.mocked(api.getHealth).mockResolvedValue({
      health: maybeFacts({
        books: { waiting: 2, checked: 10, reading: 0 },
        car_match_stalled: 1,
      }),
    });
    const onShowWaiting = vi.fn();
    const onShowStalled = vi.fn();
    render(<ManualsHealthCard token="t" refreshKey={0} canApprove decideOn onShowWaiting={onShowWaiting} onShowReading={() => {}} onRunEverything={() => {}} onOpenBook={() => {}} onShowStalled={onShowStalled} onSeeRule={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-health-line-waiting")).toBeTruthy());
    expect(screen.getByTestId("mm-health-card").dataset.state).toBe("attention");
    expect(screen.getByTestId("mm-health-title").textContent).toBe("2 things need you");
    fireEvent.click(screen.getByTestId("mm-health-waiting-button"));
    expect(onShowWaiting).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mm-health-car-match-button"));
    expect(onShowStalled).toHaveBeenCalledTimes(1);
  });

  it("opens the book a failed page is on", async () => {
    vi.mocked(api.getHealth).mockResolvedValue({
      health: maybeFacts({
        pages: { ...maybeFacts().pages, failed: 1, failed_books: [{ manual_id: "m-9", title: "Book", pages: 1 }] },
      }),
    });
    const onOpenBook = vi.fn();
    render(<ManualsHealthCard token="t" refreshKey={0} canApprove decideOn onShowWaiting={() => {}} onShowReading={() => {}} onRunEverything={() => {}} onOpenBook={onOpenBook} onShowStalled={() => {}} onSeeRule={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-health-pages-failed-button")).toBeTruthy());
    fireEvent.click(screen.getByTestId("mm-health-pages-failed-button"));
    expect(onOpenBook).toHaveBeenCalledWith("m-9");
  });

  it("says so, plainly, when the server is older", async () => {
    vi.mocked(api.getHealth).mockRejectedValue(new Error("404"));
    render(<ManualsHealthCard token="t" refreshKey={0} canApprove decideOn onShowWaiting={() => {}} onShowReading={() => {}} onRunEverything={() => {}} onOpenBook={() => {}} onShowStalled={() => {}} onSeeRule={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("mm-health-loading").textContent).toContain("latest server"));
  });
});
