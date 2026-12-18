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
  not_read: "bg-[#eef0f6] text-[#475569]",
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
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] bg-[#eef0f6]">
          <ImageIcon className="h-4 w-4 text-[#475569]" aria-hidden />
        </span>
        <p className="font-medium text-[#0b1026]" data-testid="paper-bill-banner">{text}</p>
        {partLabel ? (
          <span className="rounded-full bg-[#eef0f6] px-3 py-1 text-[15px] font-semibold text-[#0b1026]" data-testid="paper-split-part">
            {partLabel}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
      {onPickCar ? (
        <button
          type="button"
          onClick={onPickCar}
          className="min-h-[48px] rounded-[14px] border border-[#d7dbe8] px-4 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe]"
        >
          Which car is this for?
        </button>
      ) : null}
      <button
        type="button"
        onClick={onTypeInstead}
        className="min-h-[44px] text-[15px] font-semibold text-[#0b1026] underline underline-offset-4"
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
    <aside className="space-y-6 rounded-2xl border border-[#d7dbe8]/60 bg-white p-5 lg:sticky lg:top-0" data-testid="paper-side-panel">
      <section>
        <h3 className="text-[15px] font-semibold text-[#475569]">Pages · {pages.length}</h3>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[...pages, ...(mileage ? [mileage] : [])].map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setBig(p.file_url)}
              className="relative aspect-[4/3] overflow-hidden rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#eef0f6]"
              aria-label={p.kind === "mileage" ? "Mileage photo" : `Page ${i + 1}`}
            >
              <img src={p.file_url} alt="" className="h-full w-full object-cover" loading="lazy" />
              <span className="absolute bottom-1.5 left-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#0b1026] px-1.5 text-xs font-semibold text-white">
                {p.kind === "mileage" ? "km" : i + 1}
              </span>
            </button>
          ))}
        </div>
        {big ? (
          <div className="mt-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#eef0f6] p-2">
            <img src={big} alt="Paper page" className="max-h-[70vh] w-full rounded object-contain" />
            <button type="button" onClick={() => setBig(null)} className="mt-2 min-h-[44px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] text-[15px] font-semibold">
              Close
            </button>
          </div>
        ) : null}
      </section>

      <section>
        <h3 className="text-[15px] font-semibold text-[#475569]">Read from the paper</h3>
        <dl className="mt-2 divide-y divide-outline-variant/50">
          {readRows(paper).map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-sm text-[#475569]">{r.label}</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <span
                  className={`truncate text-right ${r.mono ? "font-bold tabular-nums" : ""} ${r.strong ? "text-lg font-semibold" : "text-sm"} ${r.value ? "text-[#0b1026]" : "italic text-[#475569]"}`}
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
          <h3 className="text-[15px] font-semibold text-[#475569]">Lines on the paper</h3>
          <ul className="mt-2 space-y-2">
            {linesInPlay(paper).map((l) => {
              const m = lineMatch(l, jobNames);
              return (
                <li key={l.id} className="rounded-[14px] border-[1.5px] border-[#d7dbe8]/60 bg-[#f5f6fe] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[15px] font-semibold text-[#0b1026]">{l.raw_text}</span>
                    <span className="shrink-0 font-bold text-sm tabular-nums text-[#0b1026]">
                      {l.qty != null ? `×${l.qty} ` : ""}
                      {l.amount != null ? paperMoney(l.amount, paper.currency) : ""}
                    </span>
                  </div>
                  <span
                    className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      m.tone === "green" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200" : "bg-[#eef0f6] text-[#475569]"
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
    <div className="mb-4 rounded-[20px] border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" data-testid="paper-twin-banner">
      <p className="text-[15px] font-semibold">{twinBanner(paper.twin, paper.currency)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onJoin} className="min-h-[48px] rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]">
          Same bill — join them
        </button>
        <button type="button" disabled={busy} onClick={onDifferent} className="min-h-[44px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold disabled:opacity-50">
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
    <div role="alert" className="mt-4 rounded-[20px] border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100" data-testid="paper-red-box">
      <ul className="space-y-1.5">
        {lines.map((t) => (
          <li key={t} className="flex items-start gap-2 text-[15px] font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
      {logged && onShowLogged ? (
        <button type="button" onClick={onShowLogged} className="mt-3 min-h-[44px] rounded-[14px] border border-red-300 bg-white px-4 text-[15px] font-semibold text-red-900 dark:bg-transparent dark:text-red-100">
          Show me the logged service
        </button>
      ) : null}
    </div>
  );
}

const CHOICE = "min-h-[44px] rounded-[14px] border px-4 text-[15px] font-semibold transition-colors";
const ON = "border-transparent bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]";
const OFF = "border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#eef0f6]";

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
      <section className="rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4">
        <h4 className="font-semibold text-[#0b1026]">Who paid?</h4>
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
            <span className="text-sm text-[#475569]">Amount the driver paid</span>
            <input
              inputMode="decimal"
              value={amountText}
              onChange={(e) => onAmount(e.target.value)}
              placeholder="J$0.00"
              className="mt-1 block h-11 w-full max-w-xs rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 font-bold tabular-nums"
              data-testid="paper-driver-paid"
            />
          </label>
        ) : null}
        {who !== "fleet" ? <p className="mt-2 text-xs text-[#475569]">This pays the driver back in their next settlement.</p> : null}
      </section>
      {expense ? (
        <section className="rounded-[20px] bg-[#f5f6fe] p-4" data-testid="paper-expense-question">
          <p className="flex items-start gap-2 text-sm text-[#0b1026]">
            <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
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
    <div className="space-y-3 rounded-[20px] border border-red-200 bg-red-50/60 p-4 dark:border-red-900 dark:bg-red-950/30" data-testid="paper-reject-box">
      <label className="block">
        <span className="text-[15px] font-semibold text-[#0b1026]">Why reject these papers? The driver sees this.</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={300}
          className="mt-1 block w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 py-2 text-sm"
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onKeep} className="min-h-[44px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold">
          Keep it
        </button>
        <button
          type="button"
          disabled={busy || reason.trim().length < 2}
          onClick={() => onReject(reason.trim())}
          className="min-h-[44px] rounded-[14px] bg-[#e11d48] px-4 text-[15px] font-semibold text-white hover:bg-[#be123c] disabled:opacity-50"
        >
          Reject papers
        </button>
      </div>
    </div>
  );
}
