/**
 * Check one paper (F3) — the pieces around the Log service wizard: the bill banner, the pages and what was
 * read (left column), the duplicate banner, the red box, the money block and the inline reject box.
 * Look from the Stitch screens "check_one_paper_*"; words from docs/stitch/service-papers-fleet-prompt.txt.
 */
import React, { useState } from "react";
import { AlertCircle, CircleHelp, Image as ImageIcon } from "lucide-react";
import {
  MARK_WORDS,
  expenseQuestion,
  lineMatch,
  linesInPlay,
  readRows,
  twinBanner,
  type PaperCheck,
  type ReadMark,
  type WhoPaid,
} from "./paperCheck";
import { paperMoney } from "./paperRows";

const MARK_TONE: Record<ReadMark, string> = {
  read: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  not_sure: "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
  not_read: "bg-surface-container text-on-surface-variant",
};

function MarkChip({ mark }: { mark: ReadMark }) {
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${MARK_TONE[mark]}`}>{MARK_WORDS[mark]}</span>;
}

export function PaperBillBanner({
  text,
  onTypeInstead,
  onPickCar,
  partLabel,
}: {
  text: string;
  onTypeInstead: () => void;
  /** F5: "Which car is this for?" (not while part of a split is already logged). */
  onPickCar?: () => void;
  /** "Car 1 of 2" on a split paper. */
  partLabel?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-container">
          <ImageIcon className="h-4 w-4 text-on-surface-variant" aria-hidden />
        </span>
        <p className="font-medium text-on-surface" data-testid="paper-bill-banner">{text}</p>
        {partLabel ? (
          <span className="rounded-full bg-surface-container px-3 py-1 text-sm font-medium text-on-surface" data-testid="paper-split-part">
            {partLabel}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
      {onPickCar ? (
        <button
          type="button"
          onClick={onPickCar}
          className="min-h-[44px] rounded-xl border border-outline-variant px-4 text-sm font-medium text-on-surface hover:bg-surface-container-low"
        >
          Which car is this for?
        </button>
      ) : null}
      <button
        type="button"
        onClick={onTypeInstead}
        className="min-h-[44px] text-sm font-medium text-on-surface underline underline-offset-4"
      >
        Not right? Type it in instead
      </button>
      </div>
    </div>
  );
}

/** Left column: the pages, what was read, and the lines on the paper. Sticky on a wide window. */
export function PaperSidePanel({ paper, jobNames }: { paper: PaperCheck; jobNames: string[] }) {
  const [big, setBig] = useState<string | null>(null);
  const pages = paper.pages.filter((p) => p.kind === "page");
  const mileage = paper.pages.find((p) => p.kind === "mileage");
  return (
    <aside className="space-y-6 rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-5 lg:sticky lg:top-0" data-testid="paper-side-panel">
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Pages · {pages.length}</h3>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[...pages, ...(mileage ? [mileage] : [])].map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setBig(p.file_url)}
              className="relative aspect-[4/3] overflow-hidden rounded-lg border border-outline-variant bg-surface-container"
              aria-label={p.kind === "mileage" ? "Mileage photo" : `Page ${i + 1}`}
            >
              <img src={p.file_url} alt="" className="h-full w-full object-cover" loading="lazy" />
              <span className="absolute bottom-1.5 left-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#1a1b22] px-1.5 text-xs font-semibold text-white">
                {p.kind === "mileage" ? "km" : i + 1}
              </span>
            </button>
          ))}
        </div>
        {big ? (
          <div className="mt-3 rounded-lg border border-outline-variant bg-surface-container p-2">
            <img src={big} alt="Paper page" className="max-h-[70vh] w-full rounded object-contain" />
            <button type="button" onClick={() => setBig(null)} className="mt-2 min-h-[44px] w-full rounded-lg border border-outline-variant text-sm font-medium">
              Close
            </button>
          </div>
        ) : null}
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Read from the paper</h3>
        <dl className="mt-2 divide-y divide-outline-variant/50">
          {readRows(paper).map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-sm text-on-surface-variant">{r.label}</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <span
                  className={`truncate text-right ${r.mono ? "font-mono tabular-nums" : ""} ${r.strong ? "text-lg font-semibold" : "text-sm"} ${r.value ? "text-on-surface" : "italic text-on-surface-variant"}`}
                >
                  {r.value ?? "—"}
                </span>
                <MarkChip mark={r.mark} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {linesInPlay(paper).length ? (
        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Lines on the paper</h3>
          <ul className="mt-2 space-y-2">
            {linesInPlay(paper).map((l) => {
              const m = lineMatch(l, jobNames);
              return (
                <li key={l.id} className="rounded-lg border border-outline-variant/60 bg-surface-container-low p-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-medium uppercase text-on-surface">{l.raw_text}</span>
                    <span className="shrink-0 font-mono text-sm tabular-nums text-on-surface">
                      {l.qty != null ? `×${l.qty} ` : ""}
                      {l.amount != null ? paperMoney(l.amount, paper.currency) : ""}
                    </span>
                  </div>
                  <span
                    className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      m.tone === "green" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200" : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    {m.text}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}

export function PaperTwinBanner({
  paper,
  busy,
  onJoin,
  onDifferent,
}: {
  paper: PaperCheck;
  busy: boolean;
  onJoin: () => void;
  onDifferent: () => void;
}) {
  if (!paper.twin || paper.twin.status === "logged") return null;
  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" data-testid="paper-twin-banner">
      <p className="text-sm font-medium">{twinBanner(paper.twin, paper.currency)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onJoin} className="min-h-[44px] rounded-lg bg-[#1a1b22] px-4 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]">
          Same bill — join them
        </button>
        <button type="button" disabled={busy} onClick={onDifferent} className="min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium disabled:opacity-50">
          Different bill
        </button>
      </div>
    </div>
  );
}

export function PaperRedBox({ lines, onShowLogged }: { lines: string[]; onShowLogged?: () => void }) {
  if (!lines.length) return null;
  const logged = lines[0]?.startsWith("This bill is already logged");
  return (
    <div role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100" data-testid="paper-red-box">
      <ul className="space-y-1.5">
        {lines.map((t) => (
          <li key={t} className="flex items-start gap-2 text-sm font-medium">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
      {logged && onShowLogged ? (
        <button type="button" onClick={onShowLogged} className="mt-3 min-h-[44px] rounded-lg border border-red-300 bg-white px-4 text-sm font-medium text-red-900 dark:bg-transparent dark:text-red-100">
          Show me the logged service
        </button>
      ) : null}
    </div>
  );
}

const CHOICE = "min-h-[44px] rounded-lg border px-4 text-sm font-medium transition-colors";
const ON = "border-[#1a1b22] bg-[#1a1b22] text-white dark:border-white dark:bg-white dark:text-[#1a1b22]";
const OFF = "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container";

/** "Who paid?" and, when the driver logged an expense near that day, the one question. */
export function PaperMoneyBlock({
  paper,
  who,
  amountText,
  onWho,
  onAmount,
  expenseAnswer,
  onExpenseAnswer,
  busy,
}: {
  paper: PaperCheck;
  who: WhoPaid;
  amountText: string;
  onWho: (w: WhoPaid) => void;
  onAmount: (t: string) => void;
  expenseAnswer: "same" | "different" | null;
  onExpenseAnswer: (a: "same" | "different") => void;
  busy: boolean;
}) {
  const expense = paper.expenses[0];
  return (
    <div className="mt-6 space-y-4" data-testid="paper-money-block">
      <section className="rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-4">
        <h4 className="font-semibold text-on-surface">Who paid?</h4>
        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Who paid?">
          {(
            [
              ["fleet", "The fleet paid the shop"],
              ["all", "The driver paid all of it"],
              ["part", "The driver paid part of it"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={who === k} onClick={() => onWho(k)} className={`${CHOICE} ${who === k ? ON : OFF}`}>
              {label}
            </button>
          ))}
        </div>
        {who === "part" ? (
          <label className="mt-4 block">
            <span className="text-sm text-on-surface-variant">Amount the driver paid</span>
            <input
              inputMode="decimal"
              value={amountText}
              onChange={(e) => onAmount(e.target.value)}
              placeholder="J$0.00"
              className="mt-1 block h-11 w-full max-w-xs rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-mono tabular-nums"
              data-testid="paper-driver-paid"
            />
          </label>
        ) : null}
        {who !== "fleet" ? <p className="mt-2 text-xs text-on-surface-variant">This pays the driver back in their next settlement.</p> : null}
      </section>
      {expense ? (
        <section className="rounded-xl bg-surface-container-low p-4" data-testid="paper-expense-question">
          <p className="flex items-start gap-2 text-sm text-on-surface">
            <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden />
            {expenseQuestion(expense, paper.currency)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => onExpenseAnswer("same")} className={`${CHOICE} ${expenseAnswer === "same" ? ON : OFF}`}>
              Same bill — use it
            </button>
            <button type="button" disabled={busy} onClick={() => onExpenseAnswer("different")} className={`${CHOICE} ${expenseAnswer === "different" ? ON : OFF}`}>
              It's a different bill
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** Inline, never a pop-up. "Reject papers" stays disabled until a reason is typed. */
export function PaperRejectBox({ busy, onKeep, onReject }: { busy: boolean; onKeep: () => void; onReject: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/60 p-4 dark:border-red-900 dark:bg-red-950/30" data-testid="paper-reject-box">
      <label className="block">
        <span className="text-sm font-medium text-on-surface">Why reject these papers? The driver sees this.</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={300}
          className="mt-1 block w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm"
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onKeep} className="min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium">
          Keep it
        </button>
        <button
          type="button"
          disabled={busy || reason.trim().length < 2}
          onClick={() => onReject(reason.trim())}
          className="min-h-[44px] rounded-lg bg-red-700 px-4 text-sm font-medium text-white disabled:opacity-50"
        >
          Reject papers
        </button>
      </div>
    </div>
  );
}
