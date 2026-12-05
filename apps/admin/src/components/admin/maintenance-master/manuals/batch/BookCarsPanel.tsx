/**
 * BU-ENG-74 — "Cars this book prints" (Stitch S1–S6, docs/stitch/manuals-book-cars-dominion-prompt.txt).
 *
 * Drawn inside the existing screens (a Ready row of Add car documents, the model page); nothing around it changes.
 * New = violet, Fills in = aqua, Build ends = amber, Complete = slate, done = mint, no table = rose. Exact colours only
 * (Dominion's dark mode remaps Tailwind colour names). One main button, one press.
 */
import type { ReactNode } from "react";
import { BTN_GLASS, BTN_MAIN, Chip, HEAD, LIcon } from "../library/libraryUi";
import type { BookCarFact, BookCarLine, BookCarList } from "./bookCarList";
import { doneWords, type BookCarsOutcome } from "./bookCarsApply";

export type BookCarsState =
  | { step: "reading"; note?: string }
  | { step: "ready" }
  | { step: "busy" }
  | { step: "done"; outcome: BookCarsOutcome }
  | { step: "error"; message: string };

const KIND: Record<BookCarLine["kind"], { tone: "violet" | "aqua" | "amber" | "slate" | "rose"; icon: string; label: string }> = {
  new: { tone: "violet", icon: "auto_awesome", label: "New" },
  fill: { tone: "aqua", icon: "edit", label: "Fills in" },
  ends: { tone: "amber", icon: "event_busy", label: "Build ends" },
  complete: { tone: "slate", icon: "check", label: "Complete" },
  remove: { tone: "rose", icon: "delete", label: "Not in any book · removed" },
};

const DONE_LABEL: Record<string, string> = {
  added: "Added",
  already: "Already there",
  filled: "Filled in",
  ended: "Build end set",
  skipped: "Not changed",
  deleted: "Removed",
  merged: "Merged into the book's car",
  hidden: "Retired (a fleet uses it)",
};

function PageChip({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-full bg-[#ede9fe] px-2 py-0.5 text-[12px] font-semibold text-[#5427e6]">{children}</span>;
}

function CarCircle({ fourWd }: { fourWd: boolean }) {
  return (
    <span className="relative inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ff5f6d] to-[#ffc371] text-[#ffffff] shadow-[0_8px_20px_-8px_rgba(255,95,109,0.6)]">
      <LIcon name="directions_car" fill className="text-[28px]" />
      {fourWd ? (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-[#ffffff] px-1.5 text-[10px] font-bold text-[#c2410c] shadow">4WD</span>
      ) : null}
    </span>
  );
}

function FactRow({ fact }: { fact: BookCarFact }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[14px]" data-testid="mm-book-car-fact">
      <span className="font-semibold text-[#1d1b3a]">{fact.label}</span>
      {fact.from ? <span className="text-[#797588] line-through">{fact.from}</span> : <span className="text-[#797588]">blank</span>}
      <LIcon name="arrow_forward" className="text-[16px] text-[#797588]" />
      <span className="font-bold text-[#1d1b3a]">{fact.to}</span>
      {fact.page ? <PageChip>{fact.page}</PageChip> : null}
      {fact.disagrees ? (
        <Chip tone="amber" icon="error">
          The book says otherwise
        </Chip>
      ) : null}
    </div>
  );
}

function CarLine({ line, done }: { line: BookCarLine; done?: string }) {
  const kind = KIND[line.kind];
  const quiet = line.kind === "complete";
  const fourWd = /4WD/.test(line.title);
  const glow = line.kind === "new" && !done ? "shadow-[0_0_0_1px_#ddd6fe,0_12px_30px_-14px_rgba(109,74,255,0.55)]" : "shadow-sm";
  return (
    <div className={`flex items-start gap-4 rounded-[20px] bg-[#ffffff] ${quiet ? "p-4 opacity-80" : "p-5"} ${glow}`} data-testid="mm-book-car-line" data-kind={line.kind}>
      {quiet ? null : <CarCircle fourWd={fourWd} />}
      <div className="min-w-0 flex-1">
        <p className={`${HEAD} ${quiet ? "text-[15px]" : "text-[17px]"} font-bold text-[#1d1b3a] [overflow-wrap:anywhere]`}>{line.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-[#484556]">
          <span>{line.detail}{quiet ? " · nothing to change" : ""}</span>
          {line.kind === "new" && line.page ? <PageChip>{line.page}</PageChip> : null}
        </p>
        {(line.kind === "fill" || line.kind === "ends") && !done ? (
          <div className="mt-2 space-y-1.5">
            {line.facts.map((fact) => (
              <FactRow key={fact.key} fact={fact} />
            ))}
          </div>
        ) : null}
      </div>
      {done ? (
        <Chip tone={done === "skipped" ? "amber" : "mint"} icon={done === "skipped" ? "error" : "check"}>
          {DONE_LABEL[done] ?? done}
        </Chip>
      ) : (
        <Chip tone={kind.tone} icon={kind.icon}>
          {kind.label}
        </Chip>
      )}
    </div>
  );
}

export function BookCarsPanel({
  list,
  state,
  title = "Cars this book prints",
  books = 1,
  onAdd,
  onOpenModel,
  openModelLabel,
}: {
  list: BookCarList | null;
  state: BookCarsState;
  title?: string;
  /** How many books the list joins (the model page): the done banner's words. */
  books?: number;
  onAdd: () => void;
  onOpenModel?: () => void;
  openModelLabel?: string;
}) {
  const done = state.step === "done" ? state.outcome : null;
  const busy = state.step === "busy";
  const reading = state.step === "reading";
  const toAdd = list?.lines.filter((l) => l.kind !== "complete").length ?? 0;

  return (
    <section
      className={`rounded-[32px] border border-[#ffffff]/60 bg-[#f6f2ff]/90 p-6 backdrop-blur-xl ${done ? "shadow-[0_30px_80px_-24px_rgba(16,185,129,0.45)]" : "shadow-[0_30px_80px_-24px_rgba(109,74,255,0.45)]"}`}
      data-testid="mm-book-cars-panel"
      data-step={state.step}
    >
      <h3 className={`${HEAD} text-[22px] font-bold text-[#1d1b3a]`}>{title}</h3>

      {reading ? (
        <div className="mt-3 max-w-[480px]" data-testid="mm-book-cars-reading">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-[#1d4ed8]">
            <LIcon name="progress_activity" className="animate-spin text-[18px]" />
            {state.note || "Reading the model table…"}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e0e7ff]">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#3b82f6] to-[#6d4aff]" />
          </div>
        </div>
      ) : null}

      {done ? (
        <div className="mt-3 flex items-start gap-3 rounded-2xl bg-[#dcfce7] p-4 text-[15px] font-semibold text-[#047857]" data-testid="mm-book-cars-done">
          <LIcon name="check_circle" fill className="text-[28px]" />
          <div className="flex-1">
            <p>{doneWords(done, books)}</p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#bbf7d0]">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-[#10b981]" />
            </div>
          </div>
        </div>
      ) : null}

      {done?.skipped.length ? (
        <div className="mt-3 flex items-start gap-2 rounded-2xl bg-[#fff3d6] p-4 text-[14px] text-[#b45309]" data-testid="mm-book-cars-skipped">
          <LIcon name="error" className="mt-0.5 text-[18px]" />
          <p>
            {done.skipped.length === 1 ? "1 line was" : `${done.skipped.length} lines were`} left as they are:{" "}
            {done.skipped.map((s) => `${s.title} (${s.why || "the car changed since the book was read"})`).join("; ")}.
          </p>
        </div>
      ) : null}

      {state.step === "error" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-[#ffe4e6] p-4 text-[14px] text-[#be123c]" data-testid="mm-book-cars-error">
          <LIcon name="error" className="text-[18px]" />
          <p className="flex-1">Roam could not add these cars: {state.message}. Nothing was changed.</p>
          <button type="button" className={BTN_GLASS} onClick={onAdd}>
            Try again
          </button>
        </div>
      ) : null}

      {!reading && list?.noTable ? (
        <div className="mt-3 flex items-start gap-3 rounded-2xl bg-[#f1f5f9] p-4" data-testid="mm-book-cars-no-table">
          <Chip tone="slate" icon="info">
            No model table · nothing to check
          </Chip>
          <p className="flex-1 text-[14px] text-[#475569]">
            This book prints no model table, so it cannot say which cars it is for. Its numbers go on the cars of its make and model that its dates cover.
          </p>
        </div>
      ) : null}

      {!reading && list && !list.noTable ? (
        <>
          {!done ? (
            <p className="mt-2 text-[15px] text-[#484556]" data-testid="mm-book-cars-summary">
              {toAdd ? list.summary : "Every car this book prints is in Roam, with every fact."}
            </p>
          ) : null}
          <div className="mt-4 space-y-3">
            {list.lines.map((line) => (
              <CarLine key={line.key} line={line} done={done?.done[line.key]} />
            ))}
          </div>
          {list.bookCodes.length ? (
            <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#ffffff]/80 p-4 text-[14px] text-[#484556]">
              <LIcon name="menu_book" className="mt-0.5 text-[18px] text-[#6d4aff]" />
              <p>
                Saved on the book: it prints {list.bookCodes.join(", ").replace(/, ([^,]*)$/, " and $1")}, so its numbers only go on those cars.
              </p>
            </div>
          ) : null}
        </>
      ) : null}

      {!reading && list && !list.noTable && (toAdd || done) ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e9e3ff] pt-4">
          <p className="text-[14px] text-[#484556]">Roam then puts {books === 1 ? "this book's" : "these books'"} oil, tyre and fluid numbers on these cars by itself.</p>
          {done ? (
            onOpenModel ? (
              <button type="button" className={BTN_GLASS} onClick={onOpenModel}>
                <LIcon name="menu_book" className="text-[18px]" />
                {openModelLabel ?? "Open in the library"}
              </button>
            ) : null
          ) : (
            <button
              type="button"
              className={BTN_MAIN}
              disabled={busy || !list.buttonLabel}
              aria-busy={busy}
              onClick={() => {
                if (!busy) onAdd();
              }}
              data-testid="mm-book-cars-add"
            >
              <LIcon name={busy ? "progress_activity" : "auto_awesome"} className={`text-[18px] ${busy ? "animate-spin" : ""}`} />
              {busy ? "Adding…" : list.buttonLabel}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
