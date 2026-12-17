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
    `h-11 px-3.5 rounded-lg ${LT.labelMd} font-semibold border transition-colors ${
      active
        ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
        : `${LS.lowest} ${LS.text} border-[#e2e8f0] dark:border-[#32333e] ${LS.hoverLow}`
    }`;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent hideCloseButton className="sm:max-w-[440px] rounded-xl p-6 gap-4 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="warranty-dialog">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#e2dfff] dark:bg-[#3323cc]/40 flex items-center justify-center text-[#4b41e1] dark:text-[#c3c0ff]">
              <Sym name="verified_user" size={18} />
            </div>
            <DialogTitle className={`${LT.headlineMd} ${LS.text}`}>{C.title}</DialogTitle>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onCancel}
            className={`w-8 h-8 -mr-1 -mt-1 rounded-full flex items-center justify-center ${LS.muted} ${LS.hoverMid}`}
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
              className={`w-24 h-11 px-3 rounded-lg border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#4b41e1]`}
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
          <p className={`flex items-center gap-1.5 ${LT.bodyMd} ${LS.text}`} data-testid="warranty-until">
            <Sym name="event_available" size={18} className="text-[#059669] dark:text-[#34d399]" />
            {C.until(shortUntil(until))}
          </p>
        ) : null}

        {extras ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className={`${LT.labelMd} ${LS.muted}`}>{C.from}</span>
              <input
                value={from}
                maxLength={120}
                data-testid="warranty-from"
                onChange={(e) => setFrom(e.target.value)}
                className={`w-full h-11 px-3 rounded-lg border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#4b41e1]`}
              />
            </label>
            <label className="block space-y-1">
              <span className={`${LT.labelMd} ${LS.muted}`}>{C.terms}</span>
              <input
                value={terms}
                maxLength={300}
                placeholder={C.termsHint}
                data-testid="warranty-terms"
                onChange={(e) => setTerms(e.target.value)}
                className={`w-full h-11 px-3 rounded-lg border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#4b41e1]`}
              />
            </label>
          </div>
        ) : null}

        {error ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert" data-testid="warranty-error">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {onRemove && initial ? (
            <button
              type="button"
              disabled={busy}
              data-testid="warranty-remove"
              onClick={onRemove}
              className={`h-11 px-4 mr-auto rounded-lg ${LT.labelMd} font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 ${LS.lowest} disabled:opacity-40`}
            >
              {C.remove}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onCancel}
            className={`h-11 px-4 rounded-lg ${LT.labelMd} border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LS.hoverLow} shadow-sm`}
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
            className={`h-11 px-5 rounded-lg ${LT.labelMd} font-semibold bg-black text-white dark:bg-white dark:text-black disabled:opacity-40`}
          >
            {C.save}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
