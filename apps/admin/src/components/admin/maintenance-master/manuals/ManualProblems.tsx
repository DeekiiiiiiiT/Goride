/**
 * R9-4 (docs/manuals-self-running-audit.md): "N problems" for one book, in plain words.
 *
 * The server answers from the read-only book-health view plus the unknown-word check; nothing is stored, so the card is
 * what the catalogue says right now. The card never blocks the page: while the answer is on its way it says so in one
 * line, and a call that fails says it could not check — the book's own screen is never stopped by it.
 */
import type { BookHealthAnswer, BookHealthProblem } from "./manualsApi";
import { GLASS, HEAD, LIcon, SOFT } from "./library/libraryUi";

/** The plain label of a problem line: the reason, then how many values it is about. */
export function problemLine(problem: BookHealthProblem): string {
  const count = Number(problem.count ?? 0);
  return `${count} value${count === 1 ? "" : "s"} — ${problem.reason}`;
}

/** The cars (or the words) a line names, capped so one book never fills the screen. */
export function problemDetail(problem: BookHealthProblem, max = 6): { shown: string[]; more: number } {
  const items = problem.cars?.length ? problem.cars : [];
  const shown = items.slice(0, max);
  return { shown, more: Math.max(0, items.length - shown.length) };
}

/** How many words a line names (the unknown-word line), capped the same way. */
export function problemWords(problem: BookHealthProblem, max = 8): { shown: string[]; more: number } {
  const items = (problem.words ?? []).map((w) => String(w)).filter(Boolean);
  const shown = items.slice(0, max);
  return { shown, more: Math.max(0, items.length - shown.length) };
}

type Props = {
  loading: boolean;
  error: string;
  answer: BookHealthAnswer | null;
  onRetry?: () => void;
};

export function ManualProblemsCard({ loading, error, answer, onRetry }: Props) {
  // 0 problems: the card is not drawn at all — nothing to say is not a message.
  if (!loading && !error && (!answer || answer.count <= 0)) return null;

  return (
    <section
      className={`${GLASS} p-6 lg:p-8`}
      data-testid="mlib-problems"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className={`${HEAD} flex items-center gap-2 text-[22px] font-bold`}>
          <LIcon name="report_problem" className="text-[22px] text-[#e11d48]" />
          {loading ? "Checking this book…" : error ? "This book was not checked" : `${answer?.count ?? 0} problem${(answer?.count ?? 0) === 1 ? "" : "s"}`}
        </h3>
        {error && onRetry ? (
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#ffffff] px-5 text-[14px] font-semibold text-[#484556] shadow-sm transition hover:bg-[#f0ebff]"
            onClick={onRetry}
            data-testid="mlib-problems-retry"
          >
            <LIcon name="refresh" className="text-[18px]" />
            Check again
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className={`mt-3 flex items-center gap-2 text-[14px] ${SOFT}`}>
          <LIcon name="info" className="text-[18px] text-[#6d4aff]" />
          Comparing this book with the cars in your catalogue. The rest of the page works while it does.
        </p>
      ) : error ? (
        <p className={`mt-3 flex items-start gap-2 text-[14px] ${SOFT}`}>
          <LIcon name="info" className="mt-0.5 text-[18px] text-[#6d4aff]" />
          <span>
            The check could not be read{error ? ` (${error})` : ""}. Nothing on this page is blocked by it — the book,
            its pages and its values are all as they were.
          </span>
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {(answer?.problems ?? []).map((problem, i) => {
            const cars = problemDetail(problem);
            const words = problemWords(problem);
            return (
              <li
                key={`${problem.kind}-${problem.reason}-${i}`}
                className="rounded-2xl bg-[#ffffff]/80 px-4 py-3"
                data-testid={`mlib-problem-${i}`}
              >
                <p className="text-[14px] font-semibold text-[#2b2437]">{problemLine(problem)}</p>
                {words.shown.length ? (
                  <p className={`mt-1 text-[13px] ${SOFT}`}>
                    The page's own word{words.shown.length === 1 ? "" : "s"}:{" "}
                    {words.shown.map((w) => `“${w}”`).join(", ")}
                    {words.more ? ` and ${words.more} more` : ""}
                  </p>
                ) : null}
                {cars.shown.length ? (
                  <p className={`mt-1 text-[13px] ${SOFT}`}>
                    {cars.shown.join(" · ")}
                    {cars.more ? ` · and ${cars.more} more car${cars.more === 1 ? "" : "s"}` : ""}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {!loading && !error && answer?.waiting?.length ? (
        <p className={`mt-4 flex items-start gap-2 text-[13px] ${SOFT}`} data-testid="mlib-problems-waiting">
          <LIcon name="info" className="mt-0.5 text-[18px] text-[#6d4aff]" />
          <span>
            Not problems — waiting for a good reason:{" "}
            {answer.waiting.map((line) => problemLine(line)).join("; ")}.
          </span>
        </p>
      ) : null}
    </section>
  );
}
