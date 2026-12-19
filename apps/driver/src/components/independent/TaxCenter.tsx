import React from 'react';
import { AlertCircle, FileText } from 'lucide-react';
import { cn } from '@roam/ui';
import { useSavedTaxSummary } from '../../hooks/useSavedProfileBits';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';

const cardClass =
  'rounded-2xl border border-slate-200 bg-white shadow-[0_4px_20px_rgba(0,0,0,0.05)] dark:border-slate-700 dark:bg-slate-900';

/** Driver offline L5 (G2-15): amounts in the server's currency — a JMD amount is never shown as US$. */
function formatMoney(amount: number, currency: string) {
  if (currency === 'JMD') {
    return `J$${amount.toLocaleString('en-JM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  try {
    return new Intl.NumberFormat('en-JM', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function TaxCenter() {
  const year = new Date().getFullYear();
  // One saved summary for the year (30 days) — never the transaction list itself.
  const block = useSavedTaxSummary(year);
  const s = block.data;
  const loading = block.state === 'loading';
  const known = hasFigures(block) && s;
  const money = (n: number) => (known ? formatMoney(n, s.currency) : '—');
  const totalDeductions = s ? s.fuel + s.tolls + s.maintenance + s.other : 0;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Tax Center</h1>
      <SavedCopyNote blocks={[block]} />

      <div
        className={cn(
          cardClass,
          'border-indigo-200 bg-gradient-to-br from-indigo-50 to-violet-50 p-5 dark:from-indigo-950/40 dark:to-violet-950/30 dark:border-indigo-900',
        )}
      >
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-100 dark:bg-indigo-950/60">
            <FileText className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">{year} Tax Summary</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {loading ? 'Loading…' : 'Records helper — not a tax filing'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">Roam trip income</p>
            <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-white" data-testid="tax-income">
              {money((s?.incomeMinor ?? 0) / 100)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">All-time in Roam</p>
          </div>
          <div>
            <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">{year} expenses logged</p>
            <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-white" data-testid="tax-expenses">
              {money(totalDeductions)}
            </p>
          </div>
        </div>
      </div>

      <section>
        <h2 className="mb-3 px-1 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Expense categories ({year})
        </h2>
        <div className={cn(cardClass, 'divide-y divide-slate-100 overflow-hidden dark:divide-slate-800')}>
          <DeductionRow label="Fuel" amount={money(s?.fuel ?? 0)} />
          <DeductionRow label="Tolls" amount={money(s?.tolls ?? 0)} />
          <DeductionRow label="Maintenance" amount={money(s?.maintenance ?? 0)} />
          <DeductionRow label="Other" amount={money(s?.other ?? 0)} />
        </div>
      </section>

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">Not tax advice</p>
            <p className="mt-1 text-xs text-amber-800/80 dark:text-amber-300/80">
              These totals come from your Roam trip earnings and logged expenses. Consult a tax
              professional for filing.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeductionRow({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <p className="text-sm font-medium text-slate-900 dark:text-white">{label}</p>
      <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{amount}</span>
    </div>
  );
}
