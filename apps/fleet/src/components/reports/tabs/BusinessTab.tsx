/** Reports — Business tab (Stitch Screen 1 + review fixes). */
import { ArrowDownLeft, ArrowUpRight, CalendarDays, TrendingUp, Wallet } from 'lucide-react';
import { carRows, moneyInParts, moneyOutParts, sharePct } from '@roam/finance-core';
import { useBusinessReport, useCarOps } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import {
  Card,
  CardError,
  CardSkeleton,
  ChangeChip,
  CHART,
  COST_COLOURS,
  cx,
  Donut,
  HeroCard,
  HeroSkeleton,
  IconCircle,
  jmd,
  Legend,
  LineChart,
  Plate,
  plural,
  QueryBody,
  r,
} from '../reportsUi';
import { PhoneAlert, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneRowList, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { AllNumbersRow, ReportNumbers, type ReportNumber } from '../phoneReport';

export function BusinessTab({ ctx }: { ctx: ReportCtx }) {
  const q = useBusinessReport(ctx.period, ctx.compare);
  const ops = useCarOps(ctx.period, ctx.compare);
  const b = q.data;
  const phone = usePhoneFrame() !== null;
  const vs = (v: number) => `vs ${jmd(v)} in ${ctx.vsLabel}`;

  const profitTrend = (
    <QueryBody q={q} title="Profit over time" tall>
      {(d) => (
        <LineChart
          labels={d.trend.map((t) => t.label)}
          series={[{ name: 'Profit', colour: '#4f46e5', values: d.trend.map((t) => t.profit) }]}
        />
      )}
    </QueryBody>
  );
  const cameFrom = (
    <QueryBody q={q} title="Where the money came from" lines={4}>
      {(d) => {
        const parts = moneyInParts(d.current).map((p, i) => ({ ...p, colour: CHART[i % CHART.length] }));
        return parts.length ? (
          <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
            <Donut parts={parts} centreLabel="Total in" centreValue={jmd(d.current.moneyIn.total)} />
            <Legend parts={parts} total={d.current.moneyIn.total} />
          </div>
        ) : (
          <p className={cx(r.body, r.muted)}>No money came in during this period.</p>
        );
      }}
    </QueryBody>
  );
  const went = (
    <QueryBody q={q} title="Where the money went" lines={4}>
      {(d) => {
        const parts = moneyOutParts(d.current).map((p) => ({ ...p, colour: COST_COLOURS[p.key] || '#c7c4d8' }));
        return parts.length ? (
          <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
            <Donut parts={parts} centreLabel="Total out" centreValue={jmd(d.current.moneyOut.total)} />
            <Legend parts={parts} total={d.current.moneyOut.total} />
          </div>
        ) : (
          <p className={cx(r.body, r.muted)}>No money went out during this period.</p>
        );
      }}
    </QueryBody>
  );
  const whoEarned = (
    <QueryBody q={q} title="Who earned the profit" lines={1}>
      {(d) => {
        const fleet = d.current.profit.fleetProfit;
        const drivers = d.current.profit.driverPay;
        const whole = Math.max(0, fleet) + Math.max(0, drivers);
        const fp = whole ? sharePct(Math.max(0, fleet), whole) : 50;
        return (
          <>
            <div className="w-full min-h-14 rounded-2xl sm:rounded-full overflow-hidden flex flex-col sm:flex-row">
              <div
                className="bg-[#4f46e5] text-white flex items-center px-6 py-3 sm:py-0 min-h-14 font-medium tabular-nums"
                style={{ flexBasis: `${Math.max(fp, 25)}%` }}
              >
                Fleet {jmd(fleet)} ({whole ? `${fp}%` : '—'})
              </div>
              <div
                className="bg-[#2563eb] text-white flex items-center sm:justify-end px-6 py-3 sm:py-0 min-h-14 font-medium tabular-nums sm:border-l-2 border-white"
                style={{ flexBasis: `${Math.max(100 - fp, 25)}%` }}
              >
                Drivers {jmd(drivers)} ({whole ? `${100 - fp}%` : '—'})
              </div>
            </div>
            <p className={cx(r.small, r.muted, 'mt-3')}>Profit before driver pay, split between the fleet and the drivers' share.</p>
          </>
        );
      }}
    </QueryBody>
  );
  const bestWorst = (leave?: () => void) => (
    ops.isLoading ? (
      <CardSkeleton lines={3} />
    ) : ops.isError || !ops.data ? (
      <CardError title="The cars" error={ops.error} onRetry={() => void ops.refetch()} />
    ) : (
      (() => {
        const rows = carRows(ops.data).filter((c) => c.trips > 0 || c.moneyIn > 0);
        if (!rows.length) return <p className={cx(r.body, r.muted)}>No car worked in this period.</p>;
        const best = rows[0];
        const worst = rows.length > 1 ? rows[rows.length - 1] : null;
        return (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6">
              <CarBox kind="best" car={best} showCompare={ctx.showCompare} onOpen={() => { leave?.(); ctx.openCar(best.id); }} />
              {worst ? <CarBox kind="worst" car={worst} showCompare={ctx.showCompare} onOpen={() => { leave?.(); ctx.openCar(worst.id); }} /> : null}
            </div>
            <div className="flex justify-end">
              <button type="button" className={cx(r.btn, 'w-full sm:w-auto')} onClick={() => ctx.openTab('cars')}>
                Open Cars report
              </button>
            </div>
          </>
        );
      })()
    )
  );
  if (phone) {
    const c = b?.current;
    const p = b?.compare;
    const numbers: ReportNumber[] = c && p ? [
      { label: 'Money in', value: jmd(c.moneyIn.total), tone: 'good', current: c.moneyIn.total, previous: p.moneyIn.total, before: jmd(p.moneyIn.total) },
      { label: 'Money out', value: jmd(c.moneyOut.total), tone: 'bad', current: c.moneyOut.total, previous: p.moneyOut.total, before: jmd(p.moneyOut.total), higherIsBetter: false },
      { label: 'Profit', value: jmd(c.profit.fleetProfit), tone: c.profit.fleetProfit >= 0 ? 'good' : 'bad', current: c.profit.fleetProfit, previous: p.profit.fleetProfit, before: jmd(p.profit.fleetProfit), note: c.profit.marginPercent !== null ? `${c.profit.marginPercent}% margin` : undefined },
      { label: 'Cash still with drivers', value: jmd(c.driverCash.stillHeld), tone: 'brand', note: plural(c.driverCash.drivers, 'driver') },
    ] : [];
    const cars = ops.data ? carRows(ops.data).filter((x) => x.trips > 0 || x.moneyIn > 0) : [];
    const biggest = (parts: Array<{ name: string; amount: number }>) => [...parts].sort((x, y) => y.amount - x.amount)[0];
    const topIn = c && biggest(moneyInParts(c));
    const topOut = c && biggest(moneyOutParts(c));
    if (!b) return <Card>{q.isLoading ? <CardSkeleton lines={4} /> : <CardError title="The business numbers" error={q.error} onRetry={() => void q.refetch()} />}</Card>;
    return (
      <div className="space-y-3">
        <ReportNumbers items={numbers} />
        {b.attention.map((x) => (
          <PhoneAlert key={x.key} id={`report-${x.key}`} title={x.text} tone={x.tone === 'blue' ? 'info' : 'warning'} actionLabel={x.button} onAction={() => ctx.onNavigate(x.page)} />
        ))}
        <PhoneRowList label="Business report">
          <PhoneSheetRow title="Where the money went" sub={topOut ? `Most on ${topOut.name}` : undefined} value={topOut ? jmd(topOut.amount) : undefined} sheetTitle="Where the money went" testId="reports-money-went">{went}</PhoneSheetRow>
          <PhoneSheetRow title="Where the money came from" sub={topIn ? `Most from ${topIn.name}` : undefined} value={topIn ? jmd(topIn.amount) : undefined} sheetTitle="Where the money came from">{cameFrom}</PhoneSheetRow>
          <PhoneSheetRow title="Who earned the profit" sub={`Drivers ${jmd(b.current.profit.driverPay)}`} value={jmd(b.current.profit.fleetProfit)} chip={<span className={cx(r.xs, r.muted)}>fleet</span>} sheetTitle="Who earned the profit">{whoEarned}</PhoneSheetRow>
          <PhoneSheetRow title="Best and worst car" sub={cars[0] ? `${cars[0].plate} made the most` : undefined} value={cars[0] ? jmd(cars[0].profit) : undefined} sheetTitle="Best and worst car">{(close) => bestWorst(close)}</PhoneSheetRow>
          <PhoneSheetRow title="Profit over time" sub={b.trend.length ? `${b.trend[0].label} to ${b.trend[b.trend.length - 1].label}` : undefined} sheetTitle="Profit over time" testId="reports-profit-trend">{profitTrend}</PhoneSheetRow>
          <AllNumbersRow items={numbers} ctx={ctx} />
        </PhoneRowList>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      {b && b.attention.length > 0 ? (
        <section
          className="rounded-[20px] bg-[#fffbeb] border border-[#fde68a] border-l-4 border-l-[#d97706] p-5 sm:p-6 dark:bg-[#2a1f06] dark:border-[#5c4210]"
          data-testid="reports-attention"
        >
          <h2 className={cx(r.h2, 'mb-4')}>Before this report is final</h2>
          <div className="divide-y divide-[#fde68a]/70 dark:divide-[#5c4210]">
            {b.attention.map((a) => (
              <div key={a.key} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <IconCircle tone={a.tone === 'blue' ? 'blue' : 'amber'} size={36}>
                    {a.icon === 'wallet' ? <Wallet className="w-4 h-4" /> : <CalendarDays className="w-4 h-4" />}
                  </IconCircle>
                  <span className={r.body}>{a.text}</span>
                </div>
                <button type="button" className={cx(r.btn, 'shrink-0 w-full sm:w-auto')} onClick={() => ctx.onNavigate(a.page)}>
                  {a.button}
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {q.isLoading ? (
          <HeroSkeleton />
        ) : q.isError || !b ? (
          <div className={cx(r.card, 'p-6 sm:col-span-2 lg:col-span-4')}>
            <CardError title="The business numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <>
            <HeroCard
              label="Money in"
              tone="green"
              icon={<ArrowDownLeft className="w-5 h-5" />}
              value={jmd(b.current.moneyIn.total)}
              current={b.current.moneyIn.total}
              previous={b.compare.moneyIn.total}
              vsText={vs(b.compare.moneyIn.total)}
              showCompare={ctx.showCompare}
              spark={b.trend.map((t) => t.moneyIn)}
              sparkColour="#006e4c"
            />
            <HeroCard
              label="Money out"
              tone="red"
              icon={<ArrowUpRight className="w-5 h-5" />}
              value={jmd(b.current.moneyOut.total)}
              current={b.current.moneyOut.total}
              previous={b.compare.moneyOut.total}
              higherIsBetter={false}
              vsText={vs(b.compare.moneyOut.total)}
              showCompare={ctx.showCompare}
              spark={b.trend.map((t) => t.moneyOut)}
              sparkColour="#ba1a1a"
            />
            <HeroCard
              label="Profit"
              tone="indigo"
              icon={<TrendingUp className="w-5 h-5" />}
              value={jmd(b.current.profit.fleetProfit)}
              valueClass={b.current.profit.fleetProfit >= 0 ? r.green : r.red}
              current={b.current.profit.fleetProfit}
              previous={b.compare.profit.fleetProfit}
              note={b.current.profit.marginPercent !== null ? `${b.current.profit.marginPercent}% margin` : undefined}
              vsText={vs(b.compare.profit.fleetProfit)}
              showCompare={ctx.showCompare}
              spark={b.trend.map((t) => t.profit)}
            />
            <HeroCard
              label="Cash still with drivers"
              tone="blue"
              icon={<Wallet className="w-5 h-5" />}
              value={jmd(b.current.driverCash.stillHeld)}
              valueClass={r.blue}
              note={plural(b.current.driverCash.drivers, 'driver')}
              showCompare={false}
            />
          </>
        )}
      </section>

      <Card
        title={`Profit over the last ${b?.trend.length || 6} ${ctx.period.kind === 'custom' ? 'periods' : `${ctx.period.kind}s`}`}
        right={b && b.trend.length ? <span className={cx(r.small, r.muted)}>{b.trend[0].label} – {b.trend[b.trend.length - 1].label}</span> : null}
        testId="reports-profit-trend"
      >
        {profitTrend}
      </Card>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <Card title="Where the money came from">
          {cameFrom}
        </Card>
        <Card title="Where the money went" testId="reports-money-went">
          {went}
        </Card>
      </section>

      <Card title="Who earned the profit">
        {whoEarned}
      </Card>

      <Card title={`Best and worst car this ${ctx.period.kind === 'custom' ? 'period' : ctx.period.kind}`}>
        {bestWorst()}
      </Card>
    </div>
  );
}

function CarBox({
  kind,
  car,
  showCompare,
  onOpen,
}: {
  kind: 'best' | 'worst';
  car: ReturnType<typeof carRows>[number];
  showCompare: boolean;
  onOpen: () => void;
}) {
  const best = kind === 'best';
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        'text-left rounded-2xl p-5 flex flex-col justify-between gap-4 border transition-colors',
        best
          ? 'bg-[#85f8c4]/20 border-[#68dba9]/60 hover:bg-[#85f8c4]/30 dark:bg-[#003d29]/40 dark:border-[#005338]'
          : 'bg-[#ffdad6]/30 border-[#ffdad6] hover:bg-[#ffdad6]/45 dark:bg-[#3b1414]/40 dark:border-[#5c1d1d]',
      )}
    >
      <div className="flex items-center justify-between">
        <span className={cx(r.label, best ? r.green : r.red)}>{best ? 'Most profit' : 'Least profit'}</span>
        {showCompare ? <ChangeChip change={car.profitChange} higherIsBetter /> : null}
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <Plate plate={car.plate} />
        <span className={cx(r.h3, 'truncate')}>{car.name}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={cx(r.cardNumber, best ? r.green : r.red)}>{jmd(car.profit)}</span>
        {car.offRoadDays > 0 ? <span className={cx(r.small, r.muted)}>{plural(car.offRoadDays, 'day')} off the road</span> : null}
      </div>
    </button>
  );
}
