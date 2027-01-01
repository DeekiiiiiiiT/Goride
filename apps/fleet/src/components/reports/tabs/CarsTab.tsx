/** Reports — Cars tab (Stitch Screen 2 + review fixes). */
import { Car, Gauge, TrendingUp, Wrench } from 'lucide-react';
import { carRows, carTotals } from '@roam/finance-core';
import { useBusinessReport, useCarOps, useOpsTrend } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import {
  Card,
  CardError,
  CHART,
  Chip,
  cx,
  EmptyLine,
  HBars,
  HeroCard,
  HeroSkeleton,
  jmd,
  LineChart,
  num,
  Plate,
  plural,
  QueryBody,
  r,
} from '../reportsUi';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneRow, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { useProfit } from '../../../plan/useProfit';
import { AllNumbersRow, ReportList, ReportMore, ReportNumbers, type ReportNumber } from '../phoneReport';

export function CarsTab({ ctx }: { ctx: ReportCtx }) {
  const q = useCarOps(ctx.period, ctx.compare);
  const profit = useProfit();
  const trend = useOpsTrend(ctx.period);
  const biz = useBusinessReport(ctx.period, ctx.compare);
  const phone = usePhoneFrame() !== null;
  const spark = (pick: (t: NonNullable<typeof trend.data>['points'][number]['totals']) => number) =>
    trend.data?.points.map((p) => pick(p.totals));

  const costPerKm = (
    <QueryBody q={trend} title="Cost per km" tall>
      {(d) => {
        const ids = [...new Set(d.points.flatMap((p) => p.cars.filter((c) => c.costPerKm !== null).map((c) => c.id)))];
        if (!ids.length) return <EmptyLine>No km logged yet, so cost per km can't be worked out.</EmptyLine>;
        return (
          <LineChart
            labels={d.points.map((p) => p.label)}
            format={(v) => jmd(v, true)}
            series={ids.map((id, i) => ({
              name: d.points.flatMap((p) => p.cars).find((c) => c.id === id)?.plate || id,
              colour: CHART[i % CHART.length],
              values: d.points.map((p) => p.cars.find((c) => c.id === id)?.costPerKm ?? null),
            }))}
          />
        );
      }}
    </QueryBody>
  );
  if (phone) {
    const t = q.data ? carTotals(q.data.current) : null;
    const p = q.data ? carTotals(q.data.compare) : null;
    const numbers: ReportNumber[] = t && p ? [
      ...(profit.show ? [{ label: 'Profit per car', value: jmd(t.profitPerCar), tone: t.profitPerCar >= 0 ? 'good' : 'bad', current: t.profitPerCar, previous: p.profitPerCar, before: jmd(p.profitPerCar), note: `average of ${plural(t.activeCars, 'car')}` } as ReportNumber] : []),
      { label: 'Cost per km', value: t.costPerKm === null ? '—' : jmd(t.costPerKm, true), current: t.costPerKm ?? undefined, previous: p.costPerKm ?? undefined, before: p.costPerKm === null ? undefined : jmd(p.costPerKm, true), higherIsBetter: false },
      { label: 'Km driven', value: `${num(t.km)} km`, current: t.km, previous: p.km, before: `${num(p.km)} km` },
      { label: 'Days off the road', value: num(t.offRoadDays), tone: t.offRoadDays ? 'bad' : undefined, current: t.offRoadDays, previous: p.offRoadDays, before: num(p.offRoadDays), higherIsBetter: false },
    ] : [];
    const out = biz.data?.current.moneyOut;
    const notTied = out ? Math.round(out.fixed + out.other) : 0;
    return (
      <div className="space-y-3">
        {numbers.length ? <ReportNumbers items={numbers} /> : null}
        {profit.show ? <PhoneHelp>
          <p>
            Profit here is money in minus the car's own fuel, tolls and maintenance, before driver pay. Fuel is the fuel the business paid, shared by what each car logged.
            {notTied > 0 ? ` ${jmd(notTied)} of costs are not tied to a car (fixed costs, bank fees and other).` : ''}
          </p>
        </PhoneHelp> : null}
        <ReportList q={q} title="Every car" rows={q.data && carRows(q.data)} empty="No cars in this period.">
          {(c) => (
            <PhoneRow
              key={c.id}
              title={c.plate}
              sub={`${c.driverName || 'No driver'} · ${num(c.km)} km`}
              value={jmd(profit.show ? c.profit : c.moneyIn)}
              valueTone={profit.show && c.profit < 0 ? 'bad' : 'good'}
              chip={c.offRoadDays > 0 ? <Chip tone="red">Off the road {c.offRoadDays}d</Chip> : <span className={cx(r.xs, r.muted)}>{profit.show ? 'profit' : 'money in'}</span>}
              onClick={() => ctx.openCar(c.id)}
            />
          )}
        </ReportList>
        <ReportMore>
          <AllNumbersRow items={numbers} ctx={ctx} />
          <PhoneSheetRow title="Cost per km over time" sub="A line for each car" sheetTitle="Cost per km over time">
            {costPerKm}
          </PhoneSheetRow>
        </ReportMore>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {q.isLoading ? (
          <HeroSkeleton />
        ) : q.isError || !q.data ? (
          <div className={cx(r.card, 'p-6 sm:col-span-2 lg:col-span-4')}>
            <CardError title="The car numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          (() => {
            const t = carTotals(q.data.current);
            const p = carTotals(q.data.compare);
            return (
              <>
                {profit.show ? <HeroCard
                  label="Profit per car"
                  tone="green"
                  icon={<TrendingUp className="w-5 h-5" />}
                  value={jmd(t.profitPerCar)}
                  valueClass={t.profitPerCar >= 0 ? r.green : r.red}
                  current={t.profitPerCar}
                  previous={p.profitPerCar}
                  note={`average of ${plural(t.activeCars, 'car')}`}
                  vsText={`vs ${jmd(p.profitPerCar)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.profitPerCar)}
                  sparkColour="#006e4c"
                /> : null}
                <HeroCard
                  label="Cost per km"
                  tone="indigo"
                  icon={<Gauge className="w-5 h-5" />}
                  value={t.costPerKm === null ? '—' : jmd(t.costPerKm, true)}
                  current={t.costPerKm ?? 0}
                  previous={p.costPerKm ?? 0}
                  higherIsBetter={false}
                  vsText={p.costPerKm === null ? undefined : `vs ${jmd(p.costPerKm, true)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare && t.costPerKm !== null && p.costPerKm !== null}
                  spark={spark((x) => x.costPerKm)}
                />
                <HeroCard
                  label="Km driven"
                  tone="blue"
                  icon={<Car className="w-5 h-5" />}
                  value={`${num(t.km)} km`}
                  current={t.km}
                  previous={p.km}
                  vsText={`vs ${num(p.km)} km in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.km)}
                  sparkColour="#2563eb"
                />
                <HeroCard
                  label="Days off the road"
                  tone={t.offRoadDays ? 'red' : 'grey'}
                  icon={<Wrench className="w-5 h-5" />}
                  value={`${num(t.offRoadDays)} ${t.offRoadDays === 1 ? 'day' : 'days'}`}
                  current={t.offRoadDays}
                  previous={p.offRoadDays}
                  higherIsBetter={false}
                  vsText={`vs ${num(p.offRoadDays)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.offRoadDays)}
                  sparkColour="#ba1a1a"
                />
              </>
            );
          })()
        )}
      </section>

      {profit.show ? <Card title="Profit by car">
        <QueryBody q={q} title="Profit by car" lines={3}>
          {(d) => {
            const rows = carRows({ current: d.current, compare: d.compare });
            if (!rows.length) return <EmptyLine>No cars in this period.</EmptyLine>;
            const out = biz.data?.current.moneyOut;
            const notTied = out ? Math.round(out.fixed + out.other) : 0;
            return (
              <>
                <HBars
                  rows={rows.map((c) => ({
                    key: c.id,
                    value: c.profit,
                    colour: c.profit < 0 ? '#ba1a1a' : c === rows[0] ? '#4f46e5' : '#c3c0ff',
                    label: (
                      <div className="flex items-center gap-2 min-w-0">
                        <Plate plate={c.plate} />
                        <span className={cx(r.small, r.muted, 'truncate hidden sm:inline')}>{c.name}</span>
                      </div>
                    ),
                  }))}
                />
                <p className={cx(r.small, r.muted, 'mt-5')}>
                  Profit here is money in minus the car's own fuel, tolls and maintenance, before driver pay. Fuel is the fuel the business paid, shared by what each car logged.
                  {notTied > 0 ? ` ${jmd(notTied)} of costs are not tied to a car (fixed costs, bank fees and other).` : ''}
                </p>
              </>
            );
          }}
        </QueryBody>
      </Card> : null}

      <Card title="Every car" testId="reports-every-car">
        <QueryBody q={q} title="Every car" lines={4}>
          {(d) => {
            const rows = carRows({ current: d.current, compare: d.compare });
            if (!rows.length) return <EmptyLine>No cars in this period.</EmptyLine>;
            return (
              <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[880px]">
                  <thead>
                    <tr>
                      {['Car', 'Driver', 'Money in', 'Costs', ...(profit.show ? ['Profit'] : []), 'Km', 'Cost per km', 'Days off the road', ''].map((h, i) => (
                        <th key={h || i} className={cx(r.th, i >= 2 && h && 'text-right')}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} className={r.row}>
                        <td className={r.td}>
                          <div className="flex items-center gap-3">
                            <Plate plate={c.plate} />
                            <span className="whitespace-nowrap">{c.name}</span>
                          </div>
                        </td>
                        <td className={cx(r.td, 'whitespace-nowrap')}>{c.driverName || <span className={r.muted}>No driver</span>}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(c.moneyIn)}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(c.costs)}</td>
                        {profit.show ? <td className={cx(r.td, 'text-right font-semibold', c.profit >= 0 ? r.green : r.red)}>{jmd(c.profit)}</td> : null}
                        <td className={cx(r.td, 'text-right')}>{num(c.km)}</td>
                        <td className={cx(r.td, 'text-right')}>{c.costPerKm === null ? '—' : jmd(c.costPerKm, true)}</td>
                        <td className={cx(r.td, 'text-right')}>
                          {c.offRoadDays > 0 ? <Chip tone="red">Off the road {c.offRoadDays}d</Chip> : '0'}
                        </td>
                        <td className={cx(r.td, 'text-right')}>
                          <button type="button" className={r.btn} onClick={() => ctx.openCar(c.id)}>
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </QueryBody>
      </Card>

      <Card title={`Cost per km by car, last ${trend.data?.points.length || 6} ${ctx.period.kind === 'custom' ? 'periods' : `${ctx.period.kind}s`}`}>
        {costPerKm}
      </Card>
    </div>
  );
}
