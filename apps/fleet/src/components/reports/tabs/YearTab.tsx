/** Reports — Year end tab (Stitch Screen 7 + review fixes). */
import { ArrowDownLeft, ArrowUpRight, FileText, TrendingUp } from 'lucide-react';
import { moneyInParts, moneyOutLines } from '@roam/finance-core';
import { useYearReport } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import { Bars, Card, CardError, cx, HeroCard, HeroSkeleton, IconCircle, jmd, QueryBody, r } from '../reportsUi';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFacts, PhoneRowList, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { useProfit } from '../../../plan/useProfit';
import { NotCounted } from './BusinessTab';
import { ReportNumbers } from '../phoneReport';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function YearTab({ ctx, canExport }: { ctx: ReportCtx; canExport: boolean }) {
  const phone = usePhoneFrame() !== null;
  const year = ctx.period.to.slice(0, 4);
  const q = useYearReport(year);
  const profit = useProfit();
  const y = q.data;

  if (phone) {
    return (
      <div className="space-y-3">
        <PhoneHelp>
          <p>Made for your accountant. Download it as a PDF or CSV with the Export button.</p>
        </PhoneHelp>
        {y ? (
          <ReportNumbers
            items={[
              { label: 'Money in', value: jmd(y.total.moneyIn.total), tone: 'good' },
              { label: 'Money out', value: jmd(y.total.moneyOut.total), tone: 'bad' },
              ...(profit.show ? [{ label: profit.name, value: jmd(y.total.profit.fleetProfit), tone: y.total.profit.fleetProfit >= 0 ? 'good' as const : 'bad' as const }] : []),
              ...(profit.show && profit.full ? [{ label: 'Margin', value: y.total.profit.marginPercent !== null ? `${y.total.profit.marginPercent}%` : '—' }] : []),
            ]}
          />
        ) : null}
        {y && profit.show ? (
          <PhoneRowList label="More in this report">
            <PhoneSheetRow title={`${profit.name} by month`} sub={y.running ? `${year} so far` : year} sheetTitle={`${profit.name} by month`}>
              <PhoneFacts
                items={y.months.map((m, i) => ({
                  label: MONTHS[i],
                  note: m.running ? 'So far' : undefined,
                  value: jmd(m.profit),
                  tone: m.profit < 0 ? 'bad' : undefined,
                }))}
              />
            </PhoneSheetRow>
          </PhoneRowList>
        ) : null}
        <Card>
          <QueryBody q={q} title="The statement" lines={6}>
            {(d) => <Statement y={d} />}
          </QueryBody>
        </Card>
      </div>
    );
  }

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
            {profit.show ? <HeroCard
              label={profit.name}
              tone="indigo"
              icon={<TrendingUp className="w-5 h-5" />}
              value={jmd(y.total.profit.fleetProfit)}
              valueClass={y.total.profit.fleetProfit >= 0 ? r.green : r.red}
              note={profit.full && y.total.profit.marginPercent !== null ? `${y.total.profit.marginPercent}% margin` : undefined}
              showCompare={false}
              spark={y.months.map((m) => m.profit)}
            /> : null}
          </>
        )}
      </section>

      {profit.show ? <Card title={`${profit.name} by month`}>
        <QueryBody q={q} title={`${profit.name} by month`} tall>
          {(d) => {
            const all = Array.from({ length: 12 }, (_, i) => {
              const label = MONTHS[i];
              const m = d.months[i];
              return m
                ? { label, value: m.profit, colour: m.profit < 0 ? '#ba1a1a' : '#4f46e5', striped: m.running, sub: m.running ? 'So far' : undefined }
                : { label, value: 0, colour: '#eaedff' };
            });
            return <Bars points={all} height={260} format={(v) => (v ? jmd(Math.round(v / 100) * 100) : '')} />;
          }}
        </QueryBody>
      </Card> : null}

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
  const profit = useProfit();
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
          {moneyOutLines(t).map((l) => line(l.name, l.amount))}
          {line('Total money out', t.moneyOut.total, { bold: true })}
        </div>
      </div>
      {profit.show ? <div className="rounded-2xl bg-[#f2f3ff] dark:bg-[#1f1f2a] px-4 divide-y divide-[#c7c4d8]/50 dark:divide-[#2a2a35]">
        {line(profit.name, t.profit.fleetProfit, { bold: true, tone: t.profit.fleetProfit >= 0 ? r.green : r.red })}
      </div> : <NotCounted words={profit.notCounted} />}
    </div>
  );
}
