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
    // 7 Dec: the reasons come from a saved count, so the line says which day it was counted.
    expect(lines[0].text).toContain("At the last count (4 Dec), most values waited because");
  });

  it("7 Dec: the worker's normal one-minute stop is not a line; a manual run out of time still is", () => {
    const run = { id: "r-2", started_at: "2026-12-04T17:00:00Z", finished_at: null, stopped: "time", approved: 1, waited: 9, undone_at: null };
    expect(healthLines(maybeFacts({ last_run: { ...run, source: "worker" } }), { canApprove: true, nowMs: NOW })).toEqual([]);
    const manual = healthLines(maybeFacts({ last_run: { ...run, source: "manual" } }), { canApprove: true, nowMs: NOW });
    expect(manual.map((l) => l.key)).toEqual(["run-stopped"]);
  });

  it("books to decide: only a problem once the oldest has waited over an hour", () => {
    // W-13: the reader ran a minute ago, so the only question here is the to-decide line's one-hour threshold.
    const running = { last_ran_at: "2026-12-04T17:29:00Z", stopped: null };
    const young = maybeFacts({ to_decide: { count: 98, oldest_at: "2026-12-04T17:10:00Z", marked: 98, older_rule: 0 }, worker: running });
    expect(healthLines(young, { canApprove: true, nowMs: NOW })).toEqual([]);
    const old = maybeFacts({ to_decide: { count: 98, oldest_at: "2026-12-04T15:44:00Z", marked: 98, older_rule: 0 }, worker: running });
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
      // W-13: the reader is only missed while it has work to do, so this line has a queued page behind it.
      pages: { ...maybeFacts().pages, queued: 2 },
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

  it("W-13: a quiet reader with nothing to read is not a line", () => {
    // Nothing queued and no book ready to decide: the reader is meant to be quiet, however long ago it last ran.
    const quiet = maybeFacts({
      pages: { ...maybeFacts().pages, queued: 0 },
      to_decide: { count: 0, oldest_at: null, marked: 0, older_rule: 0 },
      worker: { last_ran_at: "2026-12-04T16:10:00Z", stopped: null },
    });
    expect(healthLines(quiet, { canApprove: true, nowMs: NOW })).toEqual([]);
    // ... and never started with nothing to read is not a line either.
    const neverQuiet = maybeFacts({ worker: { last_ran_at: null, stopped: null } });
    expect(healthLines(neverQuiet, { canApprove: true, nowMs: NOW })).toEqual([]);
  });

  it("W-13: a queued page and a reader silent for over ten minutes is a line; under ten is not", () => {
    const queuedNow = maybeFacts({
      pages: { ...maybeFacts().pages, queued: 3 },
      worker: { last_ran_at: "2026-12-04T17:28:00Z", stopped: null },
    });
    expect(healthLines(queuedNow, { canApprove: true, nowMs: NOW })).toEqual([]);
    const queuedStale = maybeFacts({
      pages: { ...maybeFacts().pages, queued: 3 },
      worker: { last_ran_at: "2026-12-04T17:19:00Z", stopped: null },
    });
    const lines = healthLines(queuedStale, { canApprove: true, nowMs: NOW });
    expect(lines.map((l) => l.key)).toEqual(["worker-stale"]);
    expect(lines[0].text).toBe("Roam's page reader last ran 11 minutes ago.");
    expect(lines[0].button).toBe("Show what it is reading");
    // MaybeFacts' default worker never ran: with a queued page that is its own line.
    const queuedNever = maybeFacts({ pages: { ...maybeFacts().pages, queued: 1 } });
    expect(healthLines(queuedNever, { canApprove: true, nowMs: NOW })[0]).toMatchObject({ key: "worker-never" });
  });

  it("W-13: books ready to decide and a reader silent for over ten minutes is a line", () => {
    const facts = maybeFacts({
      // The books are ready but the oldest has not waited an hour, so only the reader line shows.
      to_decide: { count: 4, oldest_at: "2026-12-04T17:20:00Z", marked: 4, older_rule: 0 },
      worker: { last_ran_at: "2026-12-04T17:12:00Z", stopped: null },
    });
    const lines = healthLines(facts, { canApprove: true, nowMs: NOW });
    expect(lines.map((l) => l.key)).toEqual(["worker-stale"]);
    expect(lines[0].text).toBe("Roam's page reader last ran 18 minutes ago.");
    // With no book ready and no queued page, the same reader age is no line at all.
    const nothing = maybeFacts({ worker: { last_ran_at: "2026-12-04T17:12:00Z", stopped: null } });
    expect(healthLines(nothing, { canApprove: true, nowMs: NOW })).toEqual([]);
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

  it("stays out of the way when it cannot load (no dead card)", async () => {
    vi.mocked(api.getHealth).mockRejectedValue(new Error("404"));
    render(<ManualsHealthCard token="t" refreshKey={0} canApprove decideOn onShowWaiting={() => {}} onShowReading={() => {}} onRunEverything={() => {}} onOpenBook={() => {}} onShowStalled={() => {}} onSeeRule={() => {}} />);
    await waitFor(() => expect(api.getHealth).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("mm-health-card")).toBeNull();
  });
});
