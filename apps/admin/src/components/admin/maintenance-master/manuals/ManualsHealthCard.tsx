/**
 * Step 6 item 3 (docs/manuals-self-running-audit.md §5): ONE health card at the top of the car library, above Roam's
 * rule. Green when nothing needs the owner; otherwise one plain line per problem, each with a real button that opens
 * the place to fix it. Every number comes from the one read-only database function (public.mm_health); this file only
 * puts those numbers into words.
 */
import { useEffect, useState } from "react";
import { decideReasonLabel, decideRunName, getHealth, type HealthFacts } from "./manualsApi";
import { BTN_GLASS, GLASS, HEAD, IconBlob, LIcon, SOFT } from "./library/libraryUi";

/** What a line's button does. Each one opens a real place; a line never has a link with nothing behind it. */
export type HealthAction = "waiting" | "run" | "reading" | "book" | "stalled" | "rule";

export type HealthLine = {
  key: string;
  text: string;
  button: string;
  action: HealthAction;
  /** The book a "book" line opens. */
  manualId?: string;
};

const MINUTE = 60_000;

/** Whole minutes since an instant; null when there is none. */
export function minutesSince(iso: string | null | undefined, nowMs = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((nowMs - t) / MINUTE));
}

/** "just now", "9 minutes", "2 hours", "3 days" — the owner's words, never a timestamp. */
export function ageWords(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** Why a run stopped, in plain words. */
export function stopWords(code: string | null | undefined): string {
  switch (String(code ?? "")) {
    case "budget":
      return "the reader's day's budget was used up";
    case "time":
      return "it ran out of time for that minute";
    case "locked":
      return "another decide was already running";
    case "storage":
      return "a book's file could not be opened";
    case "second_read_cap":
      return "it reached the number of pages it may read at once";
    default:
      return "it stopped before finishing";
  }
}

/** "$0.04" for a cost, always two decimals so two days look alike. */
export function money(usd: number): string {
  return `$${(Number.isFinite(usd) ? usd : 0).toFixed(2)}`;
}

/** "6 Dec" for the day a count was saved; null when there is none. */
export function countDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The card's lines: only what needs the owner. Nothing here counts anything — every number is already in `facts`.
 * `canApprove` / `decideOn` keep the buttons to actions this person can really take: running the decide needs the
 * switch on, and a read-only viewer opens the list instead.
 */
export function healthLines(
  facts: HealthFacts,
  opts: { canApprove: boolean; decideOn?: boolean; nowMs?: number },
): HealthLine[] {
  const now = opts.nowMs ?? Date.now();
  const canRun = opts.canApprove && opts.decideOn !== false;
  const lines: HealthLine[] = [];

  // 1. Books waiting for the owner, with the top reasons values wait (the last saved count, never a fresh count here).
  if (facts.books.waiting > 0) {
    const top = (facts.count?.top ?? []).filter((t) => t.values > 0).slice(0, 3);
    // 7 Dec: the reasons come from the last saved count, which can be days old (a full count is never run on its own
    // since it froze the live database on 6 Dec), so the line says which day they were counted.
    const countedOn = countDay(facts.count?.at);
    const reasons = top.length
      ? ` ${countedOn ? `At the last count (${countedOn}), most` : "Most"} values waited because ${top.map((t) => `${decideReasonLabel(t.code).toLowerCase()} (${t.values.toLocaleString("en-US")})`).join(", ")}.`
      : "";
    lines.push({
      key: "waiting",
      text: `${plural(facts.books.waiting, "book")} waiting for you to check.${reasons}`,
      button: "Show them",
      action: "waiting",
    });
  }

  // 2. Books Roam still has to decide. A problem only once the oldest has waited over an hour.
  const toDecideAge = minutesSince(facts.to_decide.oldest_at, now);
  if (facts.to_decide.count > 0 && toDecideAge != null && toDecideAge >= 60) {
    lines.push({
      key: "to-decide",
      text: `Roam has ${plural(facts.to_decide.count, "book")} still to decide; the oldest has waited ${ageWords(toDecideAge)}.`,
      button: canRun ? "Decide them now" : opts.canApprove ? "See Roam's rule" : "Show them",
      action: canRun ? "run" : opts.canApprove ? "rule" : "waiting",
    });
  }

  // 3. Pages that could not be read, and pages stuck reading for over half an hour.
  const firstBook = (list: Array<{ manual_id: string }>) => (list.length ? String(list[0].manual_id) : undefined);
  if (facts.pages.failed > 0) {
    const book = firstBook(facts.pages.failed_books);
    lines.push({
      key: "pages-failed",
      text: `${plural(facts.pages.failed, "page")} could not be read.`,
      button: book ? "Open the book" : "Show the books",
      action: book ? "book" : "reading",
      manualId: book,
    });
  }
  if (facts.pages.stuck > 0) {
    const book = firstBook(facts.pages.stuck_books);
    lines.push({
      key: "pages-stuck",
      text: `${plural(facts.pages.stuck, "page")} ${facts.pages.stuck === 1 ? "has" : "have"} been stuck for over 30 minutes.`,
      button: book ? "Open the book" : "Show the books",
      action: book ? "book" : "reading",
      manualId: book,
    });
  }

  // 4. The reading worker. W-13: it only wakes when there is work — a queued page, or a book ready to decide — so a
  //    reader that has been quiet with nothing to read is not a problem. Warn only while there IS work and the reader
  //    has not run for over ten minutes (or has never started).
  const workerAge = minutesSince(facts.worker.last_ran_at, now);
  const workWaiting = facts.pages.queued > 0 || facts.to_decide.count > 0;
  if (workWaiting && workerAge != null && workerAge > 10) {
    lines.push({
      key: "worker-stale",
      text: `Roam's page reader last ran ${ageWords(workerAge)} ago.`,
      button: "Show what it is reading",
      action: "reading",
    });
  } else if (workWaiting && workerAge == null) {
    lines.push({
      key: "worker-never",
      text: facts.pages.queued > 0
        ? `Roam's page reader has not started yet, and ${plural(facts.pages.queued, "page")} ${facts.pages.queued === 1 ? "is" : "are"} waiting.`
        : "Roam's page reader has not started yet, and books are ready to decide.",
      button: "Show what it is reading",
      action: "reading",
    });
  }

  // 5. The last decide run stopped early, with its reason.
  const run = facts.last_run;
  const runAge = minutesSince(run?.started_at, now);
  // 7 Dec: the worker's day run works one minute at a time; "out of time for that minute" is how every minute ends
  // and the next minute carries on, so that is not a problem. Its other stops (budget, storage …) still show.
  const normalMinute = run?.source === "worker" && run.stopped === "time";
  if (run && run.stopped && !normalMinute && !run.undone_at && runAge != null && runAge < 24 * 60) {
    lines.push({
      key: "run-stopped",
      text: `${decideRunName(run)} stopped early: ${stopWords(run.stopped)}.`,
      button: canRun ? "Run it again" : "See the runs",
      action: canRun ? "run" : "rule",
    });
  }

  // 6. Cars whose books could not be matched to them.
  if (facts.car_match_stalled > 0) {
    lines.push({
      key: "car-match",
      text: `${plural(facts.car_match_stalled, "car")} could not be matched to ${facts.car_match_stalled === 1 ? "its" : "their"} books.`,
      button: "Show them",
      action: "stalled",
    });
  }

  // 7. Step 7 item 6: approved values sitting on a car their own printed words exclude ("Except turbo" on a turbo car).
  //    The clean-up should leave this at 0, so a line only appears while it is above 0.
  if (facts.wrong_car > 0) {
    lines.push({
      key: "wrong-car",
      text: `${plural(facts.wrong_car, "approved figure")} ${facts.wrong_car === 1 ? "is" : "are"} on a car ${facts.wrong_car === 1 ? "its" : "their"} own printed words exclude.`,
      button: "See Roam's rule",
      action: "rule",
    });
  }

  // 8. Today's second reads against the day's own limit: only worth a line once they are close to it.
  const spend = [...(facts.second_read ?? [])].sort((a, b) => b.usd - a.usd)[0];
  if (spend && spend.cap_usd != null && spend.cap_usd > 0 && spend.usd >= spend.cap_usd * 0.75) {
    lines.push({
      key: "spend",
      text: `Second reads have cost ${money(spend.usd)} of today's ${money(spend.cap_usd)} limit.`,
      button: "See Roam's rule",
      action: "rule",
    });
  }

  return lines;
}

type Props = {
  token: string;
  refreshKey: number;
  canApprove: boolean;
  /** Roam's rule is on, so "Decide them now" / "Run it again" would really do something. */
  decideOn: boolean;
  onShowWaiting: () => void;
  onShowReading: () => void;
  onRunEverything: () => void;
  onOpenBook: (manualId: string) => void;
  onShowStalled: () => void;
  onSeeRule: () => void;
};

export function ManualsHealthCard({
  token,
  refreshKey,
  canApprove,
  decideOn,
  onShowWaiting,
  onShowReading,
  onRunEverything,
  onOpenBook,
  onShowStalled,
  onSeeRule,
}: Props) {
  const [facts, setFacts] = useState<HealthFacts | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    getHealth(token)
      .then((answer) => live && setFacts(answer.health ?? null))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [token, refreshKey]);

  // 5 Dec: nothing to show until the facts arrive; a card that cannot load stays out of the way.
  if (!facts) {
    void failed;
    return null;
  }

  const lines = healthLines(facts, { canApprove, decideOn });
  const green = lines.length === 0;
  const last = facts.last_run && !facts.last_run.undone_at ? facts.last_run : null;
  const handler = (line: HealthLine) => {
    if (line.action === "waiting") return onShowWaiting;
    if (line.action === "reading") return onShowReading;
    if (line.action === "run") return onRunEverything;
    if (line.action === "stalled") return onShowStalled;
    if (line.action === "rule") return onSeeRule;
    return () => line.manualId && onOpenBook(line.manualId);
  };

  return (
    <section
      className={`${GLASS} relative overflow-hidden ${green ? "px-5 py-3" : "p-5"}`}
      data-testid="mm-health-card"
      data-state={green ? "green" : "attention"}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          {green ? (
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#dcfce7]" aria-hidden="true">
              <LIcon name="verified" className="text-[22px] text-[#15803d]" fill />
            </span>
          ) : (
            <IconBlob icon="priority_high" from="#ffb020" to="#f59e0b" />
          )}
          <div className="min-w-0">
            <p className={`${HEAD} text-[18px] font-bold`} data-testid="mm-health-title">
              {green ? "Roam is handling everything" : `${lines.length} thing${lines.length === 1 ? "" : "s"} need${lines.length === 1 ? "s" : ""} you`}
            </p>
            <p className={`mt-1 max-w-2xl text-[13px] ${SOFT}`} data-testid="mm-health-sub">
              {green
                ? "No book is waiting for you. Roam decides proved values by itself and reads the pages it missed."
                : "Each line below opens the place to fix it. Everything else is running by itself."}
            </p>
          </div>
        </div>
        {last ? (
          <p className={`text-[12px] font-semibold ${SOFT}`} data-testid="mm-health-facts">
            Last decide {decideRunName(last)}: {plural(last.approved, "value")} by Roam
          </p>
        ) : null}
      </div>

      {green ? null : (
        <ul className="mt-4 space-y-2" data-testid="mm-health-lines">
          {lines.map((line) => (
            <li
              key={line.key}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff7e6] px-4 py-3"
              data-testid={`mm-health-line-${line.key}`}
            >
              <span className="flex min-w-0 items-start gap-2 text-[13px] font-medium text-[#92400e]">
                <LIcon name="warning" className="mt-0.5 shrink-0 text-[17px]" fill />
                {line.text}
              </span>
              <button
                type="button"
                className={`${BTN_GLASS} min-h-[40px] shrink-0 px-4 py-1 text-[13px]`}
                onClick={handler(line)}
                data-testid={`mm-health-${line.key}-button`}
              >
                {line.button}
                <LIcon name="arrow_forward" className="text-[16px]" />
              </button>
            </li>
          ))}
        </ul>
      )}

    </section>
  );
}
