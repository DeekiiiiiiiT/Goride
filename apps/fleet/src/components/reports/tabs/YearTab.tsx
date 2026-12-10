/** Reports — Year end tab (Stitch Screen 7 + review fixes). */
import { ArrowDownLeft, ArrowUpRight, FileText, TrendingUp } from 'lucide-react';
import { moneyInParts } from '@roam/finance-core';
import { useYearReport } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import { Bars, Card, CardError, cx, HeroCard, HeroSkeleton, IconCircle, jmd, QueryBody, r } from '../reportsUi';

export function YearTab({ ctx, canExport }: { ctx: ReportCtx; canExport: boolean }) {
  const year = ctx.period.to.slice(0, 4);
  const q = useYearReport(year);
  const y = q.data;

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="rounded-[20px] bg-[#e2dfff]/50 border border-[#c3c0ff] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 dark:bg-[#1e1b4b]/50 dark:border-[#3730a3]">
        <div className="flex items-center gap-3 flex-1">
          <IconCircle tone="indigo">
            <FileText className="w-5 h-5" />
          </IconCircle>
          <p className={r.body}>Made for your accountant. Download it as a PDF or CSV with the Export button.</p>
        </div>
        {canExport ? (
          <button type="button" className={cx(r.btnPrimary, 'w-full sm:w-auto')} onClick={ctx.openExport}>
            Export for accountant
          </button>
        ) : null}
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
        {q.isLoading ? (
          <HeroSkeleton count={3} />
        ) : q.isError || !y ? (
          <div className={cx(r.card, 'p-6 sm:col-span-3')}>
            <CardError title="The year numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <>
            <HeroCard
              label="Money in"
              tone="green"
              icon={<ArrowDownLeft className="w-5 h-5" />}
              value={jmd(y.total.moneyIn.total)}
              note={y.running ? `${year} so far` : year}
              showCompare={false}
              spark={y.months.map((m) => m.moneyIn)}
              sparkColour="#006e4c"
            />
            <HeroCard
              label="Money out"
              tone="red"
              icon={<ArrowUpRight className="w-5 h-5" />}
              value={jmd(y.total.moneyOut.total)}
              note={y.running ? `${year} so far` : year}
              showCompare={false}
              spark={y.months.map((m) => m.moneyOut)}
              sparkColour="#ba1a1a"
            />
            <HeroCard
              label="Profit"
              tone="indigo"
              icon={<TrendingUp className="w-5 h-5" />}
              value={jmd(y.total.profit.beforeDriverPay)}
              valueClass={y.total.profit.beforeDriverPay >= 0 ? r.green : r.red}
              note={y.total.profit.marginPercent !== null ? `${y.total.profit.marginPercent}% margin` : undefined}
              showCompare={false}
              spark={y.months.map((m) => m.profit)}
            />
          </>
        )}
      </section>

      <Card title="Profit by month">
        <QueryBody q={q} title="Profit by month" tall>
          {(d) => {
            const all = Array.from({ length: 12 }, (_, i) => {
              const label = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i];
              const m = d.months[i];
              return m
                ? { label, value: m.profit, colour: m.profit < 0 ? '#ba1a1a' : '#4f46e5', striped: m.running, sub: m.running ? 'So far' : undefined }
                : { label, value: 0, colour: '#eaedff' };
            });
            return <Bars points={all} height={260} format={(v) => (v ? jmd(Math.round(v / 100) * 100) : '')} />;
          }}
        </QueryBody>
      </Card>

      <Card title="Income and costs for the year">
        <QueryBody q={q} title="The statement" lines={6}>
          {(d) => <Statement y={d} />}
        </QueryBody>
      </Card>
    </div>
  );
}

function Statement({ y }: { y: NonNullable<ReturnType<typeof useYearReport>['data']> }) {
  const t = y.total;
  const fixed = t.categories.filter((c) => c.kind === 'fixed' && Math.abs(c.amount) > 0.005);
  const other = t.categories.filter((c) => c.kind === 'operating' && Math.abs(c.amount) > 0.005);
  const otherSum = other.reduce((s, c) => s + c.amount, 0);
  const rest = Math.round((t.moneyOut.other - otherSum) * 100) / 100;
  const line = (label: string, amount: number, opts: { bold?: boolean; tone?: string } = {}) => (
    <div key={label} className={cx('flex items-center justify-between gap-4 py-2.5', opts.bold && 'font-semibold')}>
      <span className={cx(r.body, opts.bold && 'font-semibold')}>{label}</span>
      <span className={cx(r.body, 'tabular-nums', opts.bold && 'font-semibold', opts.tone)}>{jmd(amount, true)}</span>
    </div>
  );
  return (
    <div className="space-y-6">
      <div>
        <h3 className={cx(r.label, r.muted, 'mb-1')}>Money in</h3>
        <div className="divide-y divide-[#c7c4d8]/50 dark:divide-[#2a2a35]">
          {moneyInParts(t).map((p) => line(p.name, p.amount))}
          {line('Total money in', t.moneyIn.total, { bold: true })}
        </div>
      </div>
      <div>
        <h3 className={cx(r.label, r.muted, 'mb-1')}>Money out</h3>
        <div className="divide-y divide-[#c7c4d8]/50 dark:divide-[#2a2a35]">
          {line('Fuel', t.moneyOut.fuel)}
          {line('Maintenance', t.moneyOut.maintenance)}
          {line('Tolls', t.moneyOut.tolls)}
          {fixed.length ? fixed.map((c) => line(c.category, c.amount)) : t.moneyOut.fixed ? line('Fixed costs', t.moneyOut.fixed) : null}
          {other.map((c) => line(c.category, c.amount))}
          {Math.abs(rest) > 0.005 ? line(other.length ? 'Other' : 'Other costs', rest) : null}
          {line('Total money out', t.moneyOut.total, { bold: true })}
        </div>
      </div>
      <div className="rounded-2xl bg-[#f2f3ff] dark:bg-[#1f1f2a] px-4 divide-y divide-[#c7c4d8]/50 dark:divide-[#2a2a35]">
        {line('Profit (before driver pay)', t.profit.beforeDriverPay, { bold: true, tone: t.profit.beforeDriverPay >= 0 ? r.green : r.red })}
        {t.profit.driverPay ? line("Drivers' share", t.profit.driverPay) : null}
        {t.profit.driverPay ? line('Fleet profit', t.profit.fleetProfit, { bold: true }) : null}
      </div>
    </div>
  );
}
