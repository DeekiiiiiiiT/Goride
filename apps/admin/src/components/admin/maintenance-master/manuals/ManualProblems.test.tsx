/**
 * @vitest-environment jsdom
 *
 * R9-4 (docs/manuals-self-running-audit.md): the "N problems" card on one book's page. It lists what Roam found when it
 * checked the book against the car catalogue, in plain words; 0 problems draws nothing; and a check that fails says so
 * without stopping the page.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookHealthAnswer } from "./manualsApi";
import { ManualProblemsCard, problemDetail, problemLine, problemWords } from "./ManualProblems";

afterEach(cleanup);

const answer = (over: Partial<BookHealthAnswer> = {}): BookHealthAnswer => ({
  count: 3,
  problems: [
    {
      kind: "outside_run",
      count: 2,
      reason: "Values on a car built outside the years this book's own cars were built (Sep 2013 – Jan 2020)",
      cars: ["Honda Fit · GR1 · Feb 2020 – Dec 2026", "Honda Fit · GP5 · Jan 2021 – Dec 2026"],
    },
    {
      kind: "unknown_word",
      count: 1,
      reason: "The page's own words name a kind of car, a fuel or a body Roam has no word for",
      words: ["e-power"],
    },
  ],
  ...over,
});

describe("the book's problems card", () => {
  it("says how many problems and lists each one in plain words", () => {
    render(<ManualProblemsCard loading={false} error="" answer={answer()} />);
    expect(screen.getByTestId("mlib-problems")).toBeTruthy();
    expect(screen.getByText("3 problems")).toBeTruthy();
    expect(screen.getByText(problemLine(answer().problems[0]))).toBeTruthy();
    expect(screen.getByText(/Honda Fit · GR1/)).toBeTruthy();
    expect(screen.getByText(/“e-power”/)).toBeTruthy();
    expect(screen.queryByTestId("mlib-problems-retry")).toBeNull();
  });

  it("R9-4-02: values right to wait are shown as 'not problems' and never change the count", () => {
    const withWaiting: BookHealthAnswer = {
      ...answer(),
      waiting: [{ kind: "right_to_wait", count: 4, reason: "the book prints it for a kind of car this book has none of" }],
    };
    render(<ManualProblemsCard loading={false} error="" answer={withWaiting} />);
    expect(screen.getByText("3 problems")).toBeTruthy();
    expect(screen.getByTestId("mlib-problems-waiting").textContent).toContain("Not problems");
    expect(screen.getByTestId("mlib-problems-waiting").textContent).toContain("4 values");
  });

  it("draws nothing at all when the book has no problems", () => {
    const { container } = render(<ManualProblemsCard loading={false} error="" answer={{ count: 0, problems: [] }} />);
    expect(container.innerHTML).toBe("");
  });

  it("draws nothing while a book with no answer is still being read", () => {
    // no answer yet and no loading flag (a fast page): still nothing to say
    const { container } = render(<ManualProblemsCard loading={false} error="" answer={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("says it is checking while the answer is on its way, and never blocks the page", () => {
    render(<ManualProblemsCard loading={true} error="" answer={null} />);
    expect(screen.getByText("Checking this book…")).toBeTruthy();
    expect(screen.getByText(/The rest of the page works while it does/)).toBeTruthy();
  });

  it("a check that fails says so and offers the button again, and never throws", () => {
    const retry = vi.fn();
    render(<ManualProblemsCard loading={false} error="The server did not answer." answer={null} onRetry={retry} />);
    expect(screen.getByText("This book was not checked")).toBeTruthy();
    expect(screen.getByText(/The check could not be read/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("mlib-problems-retry"));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("caps the cars and the words it names, and says how many more", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Honda Fit · GR${i}`);
    const one = { kind: "outside_run", count: 9, reason: "x", cars: many };
    expect(problemDetail(one, 6)).toEqual({ shown: many.slice(0, 6), more: 3 });
    expect(problemWords({ kind: "unknown_word", count: 2, reason: "x", words: ["a", "b", "c"] }, 2)).toEqual({ shown: ["a", "b"], more: 1 });
    render(<ManualProblemsCard loading={false} error="" answer={{ count: 9, problems: [one] }} />);
    expect(screen.getByText(/and 3 more cars/)).toBeTruthy();
  });

  it("the line's count reads in words, one value or many", () => {
    expect(problemLine({ kind: "k", count: 1, reason: "a reason" })).toBe("1 value — a reason");
    expect(problemLine({ kind: "k", count: 4, reason: "a reason" })).toBe("4 values — a reason");
  });
});
