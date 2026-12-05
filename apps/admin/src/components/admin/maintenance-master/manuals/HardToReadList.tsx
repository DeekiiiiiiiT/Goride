/**
 * Step E (E-2 / W-14): the values nobody can settle by reading the page again.
 *
 * A value lands here when the decide step calls it `second_read_disagrees`: the page was read a second time and a third
 * time, every saved answer differs (or a reader printed nothing at all), so Roam will not pick one. This list is grouped
 * by the book the value is in, with the count per book — opening one goes to the book's own check screen, the same row
 * view the rest of the library uses, where the three answers sit beside the page picture with Approve and Fix the value.
 *
 * The server decides the list (the same rule the worker uses); this panel only groups and draws it.
 */
import { useCallback, useEffect, useState } from "react";
import { getHardToRead, groupHardToRead, type HardToReadBook } from "./manualsApi";
import { readAnswerText } from "./readLines";
import { specLabel } from "./specsFormat";
import { BTN_GLASS, BTN_MAIN, Chip, GLASS, HEAD, LIcon, SOFT } from "./library/libraryUi";

type Props = {
  token: string;
  /** Open one book's own check screen (the same row view the library uses). */
  onOpenBook: (book: HardToReadBook) => void;
  onClose: () => void;
};

export function HardToReadList({ token, onOpenBook, onClose }: Props) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [books, setBooks] = useState<HardToReadBook[]>([]);
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const answer = await getHardToRead(token);
      setBooks(groupHardToRead(answer.rows ?? []));
      setCount(answer.count ?? 0);
      setState("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The list could not be read.");
      setState("error");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="space-y-4" data-testid="mm-hard-to-read">
      <div className={`${GLASS} flex flex-wrap items-center gap-4 p-5`}>
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff3d6] text-[#b45309]">
          <LIcon name="visibility_off" className="text-[26px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={`${HEAD} flex flex-wrap items-center gap-2 text-[28px] font-extrabold tracking-tight`}>
            Hard to read
            {state === "ready" ? <Chip tone="amber">{count}</Chip> : null}
          </h2>
          <p className={`mt-1 text-[14px] ${SOFT}`}>
            The page was read three times and the answers still differ, so only a person can settle these. Each book
            opens on its own check screen: every read sits beside the page picture, with Approve and Fix the value.
          </p>
        </div>
        <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={onClose} data-testid="mm-hard-to-read-close">
          <LIcon name="close" className="text-[18px]" />
          Close
        </button>
      </div>

      {state === "loading" ? (
        <div className={`${GLASS} space-y-3 p-5`} role="status" aria-live="polite" data-testid="mm-hard-to-read-loading">
          <p className={`text-[14px] ${SOFT}`}>Reading the values whose answers still differ…</p>
          {[0, 1].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-[#f6f2ff]" />
          ))}
        </div>
      ) : null}

      {state === "error" ? (
        <div className={`${GLASS} flex flex-col items-start gap-3 p-5`} role="alert" data-testid="mm-hard-to-read-error">
          <p className="text-[15px] text-[#a83836]">{error || "The list could not be read."}</p>
          <button type="button" className={`${BTN_MAIN} min-h-[44px]`} onClick={() => void load()}>
            <LIcon name="restart_alt" className="text-[18px]" />
            Try again
          </button>
        </div>
      ) : null}

      {state === "ready" && !books.length ? (
        <div className={`${GLASS} flex flex-col items-center px-6 py-12 text-center`} data-testid="mm-hard-to-read-empty">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#dcfce7] text-[#047857]">
            <LIcon name="check" className="text-[32px]" />
          </span>
          <h3 className={`${HEAD} mt-4 text-[22px] font-bold`}>Nothing is hard to read.</h3>
          <p className={`mt-2 max-w-lg text-[14px] ${SOFT}`}>
            No waiting value has every read disagreeing. When one does, it appears here with the page beside it.
          </p>
        </div>
      ) : null}

      {state === "ready"
        ? books.map((book) => (
          <article key={book.manual_id} className={`${GLASS} space-y-3 p-5`} data-testid="mm-hard-to-read-book">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className={`${HEAD} text-[19px] font-bold`}>{book.title}</h3>
                <p className={`text-[13px] ${SOFT}`}>
                  {[book.make, book.model].filter(Boolean).join(" ")}
                  {book.market ? ` · ${book.market}` : ""}
                </p>
              </div>
              <Chip tone="amber" icon="warning">
                {book.rows.length} value{book.rows.length === 1 ? "" : "s"}
              </Chip>
            </div>
            <ul className="space-y-2">
              {book.rows.slice(0, 4).map((row) => {
                const second = readAnswerText(row.second_read);
                const third = readAnswerText(row.third_read);
                return (
                  <li
                    key={row.spec_row_id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-2xl bg-[#f6f2ff] px-4 py-2 text-[13px]"
                    data-testid="mm-hard-to-read-row"
                  >
                    <b className="text-[14px]">{specLabel({ kind: row.kind, key: row.spec_key })}</b>
                    <span className="font-mono text-[12px] text-[#5427e6]">First read: {row.value_text || "—"}</span>
                    <span className={`font-mono text-[12px] ${second.printedNothing ? SOFT : "text-[#1a1837]"}`}>
                      Second read: {second.text}
                    </span>
                    <span className={`font-mono text-[12px] ${third.printedNothing ? SOFT : "text-[#1a1837]"}`}>
                      Third read: {third.text}
                    </span>
                    {row.evidence_page ? <span className={`text-[12px] ${SOFT}`}>page {row.evidence_page}</span> : null}
                  </li>
                );
              })}
            </ul>
            {book.rows.length > 4 ? (
              <p className={`text-[12px] ${SOFT}`}>and {book.rows.length - 4} more in this book.</p>
            ) : null}
            <button
              type="button"
              className={`${BTN_MAIN} min-h-[44px]`}
              onClick={() => onOpenBook(book)}
              data-testid="mm-hard-to-read-open"
            >
              <LIcon name="menu_book" className="text-[18px]" />
              Open the book
            </button>
          </article>
        ))
        : null}
    </section>
  );
}
