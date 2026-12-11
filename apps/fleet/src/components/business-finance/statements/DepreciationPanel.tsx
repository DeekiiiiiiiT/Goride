/** Profit & Loss → Depreciation side panel (Stitch Screen 2): what each car lost in value this period. */
import { Car, Info } from 'lucide-react';
import { carName, depreciationBetween, type ReportPeriod } from '@roam/finance-core';
import { CardError, CardSkeleton, cx, jmd, r } from '../../reports/reportsUi';
import { SidePanel } from '../../reports/Overlay';
import { useSetup } from './statementsApi';

function minus(v: number): string {
  return Math.abs(v) < 0.005 ? jmd(0) : `−${jmd(Math.abs(v))}`;
}

export function DepreciationPanel({ period, title, onOpenSetup, onClose }: {
  period: ReportPeriod;
  title: string;
  onOpenSetup: () => void;
  onClose: () => void;
}) {
  const setup = useSetup();
  const rows = (setup.data?.assets || [])
    .map((a) => {
      const v = setup.data?.vehicles.find((x) => x.id === a.vehicleId);
      return {
        id: a.id,
        plate: v?.plate || a.label,
        name: carName(v) || (v ? '' : a.label),
        terms: `${jmd(a.price)} · ${a.lifeYears} ${a.lifeYears === 1 ? 'year' : 'years'} · sale value ${a.salvagePercent}%`,
        amount: depreciationBetween(a, period.from, period.to),
      };
    })
    .filter((x) => x.amount > 0.005);
  const total = rows.reduce((s, x) => s + x.amount, 0);

  return (
    <SidePanel
      title={`Depreciation · ${title}`}
      subtitle={setup.data ? minus(total) : undefined}
      onClose={onClose}
      testId="pnl-depreciation-panel"
      footer={
        <>
          <button type="button" className={r.btn} onClick={() => { onClose(); onOpenSetup(); }}>Change car prices</button>
          <button type="button" className={r.btnPrimary} onClick={onClose}>Done</button>
        </>
      }
    >
      <p className={cx(r.body, r.muted)}>
        Each car loses value a little every month. Roam spreads the price you paid over the years you expect to keep it.
      </p>
      {setup.isLoading ? (
        <div className="mt-4"><CardSkeleton lines={3} /></div>
      ) : setup.isError ? (
        <div className="mt-4"><CardError onRetry={() => void setup.refetch()} /></div>
      ) : rows.length === 0 ? (
        <p className={cx(r.body, 'mt-4')}>No car loses value in this period. Add car prices in Set up to see it here.</p>
      ) : (
        <ul className="mt-4 divide-y divide-[#e2e7ff] dark:divide-[#2a2a35]">
          {rows.map((x) => (
            <li key={x.id} className="py-3 flex items-start gap-3" data-testid="pnl-depreciation-car">
              <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                <Car className="w-4 h-4" />
              </span>
              <span className="flex-1 min-w-0">
                <span className={cx(r.label, 'block')}>{x.plate}</span>
                {x.name ? <span className={cx(r.small, 'block')}>{x.name}</span> : null}
                <span className={cx(r.small, r.muted, 'block')}>{x.terms}</span>
              </span>
              <span className={cx(r.label, 'whitespace-nowrap')}>{minus(x.amount)}</span>
            </li>
          ))}
          <li className="py-3 flex items-center justify-between">
            <span className={r.label}>Total</span>
            <span className={cx(r.label, 'whitespace-nowrap')}>{minus(total)}</span>
          </li>
        </ul>
      )}
      <p className={cx(r.small, r.muted, 'mt-4 flex gap-2 rounded-xl bg-[#f2f3ff] dark:bg-[#1f1f2a] p-3')}>
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <span>Depreciation is not money leaving the bank. It shows the cost of your cars wearing out, so your profit is the real profit.</span>
      </p>
    </SidePanel>
  );
}
