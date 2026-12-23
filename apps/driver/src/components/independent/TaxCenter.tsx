import React from 'react';
import { InfoTip } from '../cockpit/InfoTip';
import { CockpitLoadingRows } from '../cockpit/CockpitState';
import { Screen } from '../frame/Screen';
import { useSavedTaxSummary } from '../../hooks/useSavedProfileBits';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';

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
    <Screen
      title="Tax Center"
      actions={
        <InfoTip
          label="About these totals"
          text="Not tax advice. These totals come from your Roam trips and logged expenses. Ask a tax professional before you file."
        />
      }
      fixed={
        <section className="ck-glass px-4 py-3" aria-label={`${year} summary`} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <p className="text-[13px] ck-muted">Roam trip income</p>
              <p className="ck-num [overflow-wrap:anywhere] text-[20px] font-extrabold ck-text" data-testid="tax-income">
                {money((s?.incomeMinor ?? 0) / 100)}
              </p>
              <p className="text-[13px] ck-muted">All time</p>
            </div>
            <div className="min-w-0">
              <p className="text-[13px] ck-muted">Expenses logged</p>
              <p className="ck-num [overflow-wrap:anywhere] text-[20px] font-extrabold ck-text" data-testid="tax-expenses">
                {money(totalDeductions)}
              </p>
              <p className="text-[13px] ck-muted">{year}</p>
            </div>
          </div>
        </section>
      }
    >
      <SavedCopyNote blocks={[block]} />
      {loading ? (
        <div role="status" aria-label="Loading">
          <CockpitLoadingRows rows={4} />
        </div>
      ) : known ? (
        <section className="ck-glass divide-y divide-[var(--ck-glass-border)] overflow-hidden" aria-label={`Expense categories ${year}`}>
          <DeductionRow label="Fuel" amount={money(s.fuel)} />
          <DeductionRow label="Tolls" amount={money(s.tolls)} />
          <DeductionRow label="Maintenance" amount={money(s.maintenance)} />
          <DeductionRow label="Other" amount={money(s.other)} />
        </section>
      ) : null}
    </Screen>
  );
}

function DeductionRow({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="flex min-h-14 items-center justify-between px-4">
      <p className="text-[16px] ck-text">{label}</p>
      <span className="ck-num text-[16px] font-semibold ck-text">{amount}</span>
    </div>
  );
}
