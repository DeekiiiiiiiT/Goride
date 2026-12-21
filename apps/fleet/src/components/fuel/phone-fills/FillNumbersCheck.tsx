/**
 * Review Queue — why a phone fill waits, and fixing its total / litres (owner, 12 Dec 2026:
 * a J$3,000 fill was read as J$300 and there was no way to correct it).
 *
 * - WhyWaiting: the checks the fill failed (server metadata.autoApproveCheck.problems).
 * - priceLooksWrong: same fixed Jamaica range the server uses when a car has no price history
 *   (fuel_auto_approve.ts PRICE_RANGE_MIN / PRICE_RANGE_MAX).
 * - FixNumbersForm: type the right total + litres → POST /fuel/fill/:id/numbers (Save numbers).
 */
import React, { useState } from 'react';
import { toast } from 'sonner';
import type { FinancialTransaction } from '../../../types/data';
import { fuelService } from '../../../services/fuelService';

type Meta = Record<string, unknown>;

export const PRICE_RANGE_MIN = 150;
export const PRICE_RANGE_MAX = 300;

/** Checks so vague they only repeat what the card already shows. */
const VAGUE = new Set(['Not ready to approve', 'Not a photo-read phone fill']);

/** Plain reasons the fill did not approve itself; empty when it passed or was never checked. */
/** Station lines are Roam's job (Station checks): the held card already says "Roam is reviewing", so they are not listed. */
const ROAM_STATION_LINES = new Set(["Not at a verified station", "Waiting for Roam to check the station"]);

export function waitingReasons(t: FinancialTransaction): string[] {
  const check = ((t.metadata || {}) as Meta).autoApproveCheck as { passed?: unknown; problems?: unknown } | undefined;
  if (!check || check.passed !== false || !Array.isArray(check.problems)) return [];
  return [...new Set(check.problems.map(String).filter((p) => p && !VAGUE.has(p) && !ROAM_STATION_LINES.has(p)))];
}

/** True when a price per litre is outside what any Jamaican pump charges. */
export function priceLooksWrong(ratePerLitre: number): boolean {
  return ratePerLitre > 0 && (ratePerLitre < PRICE_RANGE_MIN || ratePerLitre > PRICE_RANGE_MAX);
}

export function PriceWarning({ rate }: { rate: number }) {
  if (!priceLooksWrong(rate)) return null;
  return (
    <p className="flex items-center gap-1 text-[12px] font-semibold text-[#ba1a1a]">
      <span className="material-symbols-outlined text-[14px]">error</span>
      J${rate.toFixed(2)} a litre looks wrong — fuel is usually J${PRICE_RANGE_MIN} to J${PRICE_RANGE_MAX}.
    </p>
  );
}

export function WhyWaiting({ t }: { t: FinancialTransaction }) {
  const reasons = waitingReasons(t);
  if (!reasons.length) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl bg-[#fffbeb] p-3.5 ring-1 ring-[#fde68a] dark:bg-amber-950/30 dark:ring-amber-900">
      <span className="material-symbols-outlined mt-0.5 text-[18px] text-[#b45309]">info</span>
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold text-[#0d1c2e] dark:text-zinc-100">Why this fill didn&apos;t approve itself</span>
        <ul className="list-disc pl-4 text-[13px] text-[#47464c] dark:text-zinc-300">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function parseNumber(v: string): number | undefined {
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Inline form for a fill in the Ready to approve list. Starts with the numbers read from the photo. */
export function FixNumbersForm({
  t,
  onSaved,
  onCancel,
}: {
  t: FinancialTransaction;
  onSaved: (updated: FinancialTransaction) => void;
  onCancel: () => void;
}) {
  const m = (t.metadata || {}) as Meta;
  const [total, setTotal] = useState(String(Math.abs(Number(t.amount) || 0) || ''));
  const [liters, setLiters] = useState(String(Number(m.fuelVolume) || ''));
  const [busy, setBusy] = useState(false);
  const tot = parseNumber(total);
  const lit = parseNumber(liters);
  const input =
    'h-11 w-full rounded-xl bg-[#eff4ff] text-[15px] font-semibold tabular-nums text-[#0d1c2e] shadow-inner focus:bg-white focus:outline-none focus:ring-2 focus:ring-black dark:bg-zinc-900 dark:text-zinc-100';
  const save = async () => {
    if (!tot || !lit) return;
    setBusy(true);
    try {
      onSaved(await fuelService.saveFillNumbers(t.id, { total: tot, liters: lit }));
      toast.success('Numbers saved — check them, then approve');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the numbers');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-[#eff4ff]/60 p-4 dark:bg-zinc-900/50">
      <span className="text-[15px] font-semibold text-[#0d1c2e] dark:text-zinc-50">Fix the numbers</span>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] font-semibold uppercase tracking-wider text-[#47464c] dark:text-zinc-400">
          Total amount (J$)
          <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} className={`${input} px-4`} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold uppercase tracking-wider text-[#47464c] dark:text-zinc-400">
          Volume (litres)
          <input inputMode="decimal" value={liters} onChange={(e) => setLiters(e.target.value)} className={`${input} px-4`} />
        </label>
      </div>
      {tot && lit ? (
        <p className="text-[12px] font-semibold text-[#47464c] dark:text-zinc-400">J${(tot / lit).toFixed(2)} a litre</p>
      ) : null}
      {tot && lit ? <PriceWarning rate={tot / lit} /> : null}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onCancel} className="h-11 rounded-xl bg-white px-5 text-[13px] font-medium text-[#0d1c2e] shadow-sm ring-1 ring-[#c9c5cd] hover:bg-[#e6eeff]">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !tot || !lit}
          onClick={() => void save()}
          className="h-11 rounded-xl bg-black px-6 text-[13px] font-medium text-white shadow-md disabled:opacity-40"
        >
          Save numbers
        </button>
      </div>
    </div>
  );
}
