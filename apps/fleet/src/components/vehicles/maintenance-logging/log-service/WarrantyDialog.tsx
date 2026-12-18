/** LC-22: "How long is the warranty?" — opens when Warranty is ticked (in-app overlay, never a browser pop-up). */
import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../ui/dialog";
import { LS, LT } from "./logServiceStitch";
import { shortUntil, WARRANTY_CHOICES, warrantyLength, warrantyUntil, type Warranty } from "./warrantyPeriod";

export const WARRANTY_COPY = {
  title: "Warranty",
  body: (part: string) => `How long is the warranty on the ${part}?`,
  other: "Other",
  months: "Months",
  years: "Years",
  until: (date: string) => `Covered until ${date}`,
  cancel: "Cancel",
  save: "Save",
  from: "Warranty from (shop)",
  terms: "Claim rules (optional)",
  termsHint: "e.g. claim within 7 days, bring the invoice",
  remove: "Remove warranty",
} as const;

export type WarrantyExtras = { from: string | null; terms: string | null };

const C = WARRANTY_COPY;

function Sym({ name, size, className = "" }: { name: string; size: number; className?: string }) {
  return (
    <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }} aria-hidden>
      {name}
    </span>
  );
}

export function WarrantyDialog({
  open,
  partName,
  serviceDate,
  initial,
  onCancel,
  onSave,
  extras,
  onRemove,
  busy = false,
  error = null,
}: {
  open: boolean;
  /** "battery" */
  partName: string;
  /** The service date (YYYY-MM-DD): the warranty runs from it. */
  serviceDate: string | null;
  initial: Warranty | null;
  onCancel: () => void;
  onSave: (w: Warranty, extras: WarrantyExtras) => void;
  /** Owner 12 Dec (Service history): also ask where it's from and the claim rules. */
  extras?: WarrantyExtras;
  /** Service history: "Remove warranty" (only when there is one). */
  onRemove?: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const [months, setMonths] = useState<number | null>(null);
  const [other, setOther] = useState(false);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"months" | "years">("months");
  const [from, setFrom] = useState("");
  const [terms, setTerms] = useState("");

  useEffect(() => {
    if (!open) return;
    const m = initial?.months ?? null;
    const isChoice = m != null && (WARRANTY_CHOICES as readonly number[]).includes(m);
    setMonths(isChoice ? m : null);
    setOther(m != null && !isChoice);
    setAmount(m != null && !isChoice ? String(m) : "");
    setUnit("months");
    setFrom(extras?.from ?? "");
    setTerms(extras?.terms ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when it opens
  }, [open, initial]);

  const otherMonths = (() => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    const total = unit === "years" ? n * 12 : n;
    return total >= 1 && total <= 240 && Number.isInteger(total) ? total : null;
  })();
  const chosen = other ? otherMonths : months;
  const until = chosen ? warrantyUntil(serviceDate, chosen) : null;

  const chip = (active: boolean) =>
    `min-h-[44px] px-4 rounded-full text-[14px] font-semibold border-[1.5px] transition-colors ${
      active
        ? "border-transparent bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]"
        : `bg-white text-[#334155] border-[#d7dbe8] dark:bg-slate-900 dark:text-slate-200 dark:border-[#32333e] hover:bg-[#f5f6fe]`
    }`;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent hideCloseButton className="sm:max-w-[440px] p-7 gap-5 max-md:p-5 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="warranty-dialog">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-12 h-12 shrink-0 rounded-full bg-[#e0e7ff] dark:bg-[#3323cc]/40 flex items-center justify-center text-[#4f46e5] dark:text-[#c3c0ff]">
              <Sym name="verified_user" size={24} />
            </div>
            <DialogTitle className={`!text-[22px] !font-bold ${LS.text}`}>{C.title}</DialogTitle>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onCancel}
            className={`w-11 h-11 -mr-2 -mt-1 rounded-full flex items-center justify-center ${LS.muted} ${LS.hoverMid}`}
          >
            <Sym name="close" size={20} />
          </button>
        </div>
        <DialogDescription className={`${LT.bodyMd} ${LS.muted}`}>{C.body(partName)}</DialogDescription>

        <div className="flex flex-wrap gap-2" role="radiogroup">
          {WARRANTY_CHOICES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={!other && months === m}
              data-testid={`warranty-choice-${m}`}
              onClick={() => {
                setOther(false);
                setMonths(m);
              }}
              className={chip(!other && months === m)}
            >
              {warrantyLength(m)}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={other}
            data-testid="warranty-choice-other"
            onClick={() => setOther(true)}
            className={chip(other)}
          >
            {C.other}
          </button>
        </div>

        {other ? (
          <div className="flex items-center gap-2">
            <input
              inputMode="numeric"
              aria-label="Warranty length"
              data-testid="warranty-other-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              className={`w-24 h-12 px-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]`}
              autoFocus
            />
            <div className={`inline-flex rounded-lg p-0.5 ${LS.high}`}>
              {(["months", "years"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={`h-9 px-3 rounded-md ${LT.labelMd} font-semibold ${unit === u ? `${LS.lowest} ${LS.text} shadow-sm` : LS.muted}`}
                >
                  {u === "months" ? C.months : C.years}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {until ? (
          <p className="flex items-center gap-1.5 text-[15px] font-semibold text-[#047857] dark:text-emerald-300" data-testid="warranty-until">
            <Sym name="event_available" size={18} className="text-[#059669] dark:text-[#34d399]" />
            {C.until(shortUntil(until))}
          </p>
        ) : null}

        {extras ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className={`text-[15px] font-semibold ${LS.text}`}>{C.from}</span>
              <input
                value={from}
                maxLength={120}
                data-testid="warranty-from"
                onChange={(e) => setFrom(e.target.value)}
                className={`w-full h-12 px-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]`}
              />
            </label>
            <label className="block space-y-1">
              <span className={`text-[15px] font-semibold ${LS.text}`}>{C.terms}</span>
              <input
                value={terms}
                maxLength={300}
                placeholder={C.termsHint}
                data-testid="warranty-terms"
                onChange={(e) => setTerms(e.target.value)}
                className={`w-full h-12 px-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]`}
              />
            </label>
          </div>
        ) : null}

        {error ? (
          <p className="text-[14px] text-[#be123c] dark:text-rose-300" role="alert" data-testid="warranty-error">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          {onRemove && initial ? (
            <button
              type="button"
              disabled={busy}
              data-testid="warranty-remove"
              onClick={onRemove}
              className={`h-12 px-4 md:mr-auto rounded-[14px] text-[15px] font-semibold text-[#be123c] dark:text-rose-300 border-[1.5px] border-[#fda4af] dark:border-rose-900 bg-white dark:bg-slate-900 disabled:opacity-40 max-md:h-[52px] max-md:w-full max-md:order-last`}
            >
              {C.remove}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onCancel}
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`}
          >
            {C.cancel}
          </button>
          <button
            type="button"
            disabled={!chosen || busy}
            data-testid="warranty-save"
            onClick={() =>
              chosen && onSave({ months: chosen, until }, { from: from.trim() || null, terms: terms.trim() || null })
            }
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] disabled:opacity-40`}
          >
            {C.save}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
