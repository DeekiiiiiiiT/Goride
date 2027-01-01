/** Reports — Drivers tab (Stitch Screen 3 + review fixes). */
import { ArrowDownLeft, Route, Users, Wallet } from 'lucide-react';
import { dayLabel, driverRows, driverTotals } from '@roam/finance-core';
import { useOpsReport, useOpsTrend } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import {
  Card,
  CardError,
  ChangeChip,
  CHART,
  Chip,
  cx,
  EmptyLine,
  HeroCard,
  HeroSkeleton,
  jmd,
  num,
  Plate,
  plural,
  QueryBody,
  r,
} from '../reportsUi';
import { btn } from '../../money/moneyLook';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFacts, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { usePlan } from '../../../plan/PlanContext';
import { AllNumbersRow, ReportList, ReportMore, ReportNumbers, type ReportNumber } from '../phoneReport';

function payStatus(x: ReturnType<typeof driverRows>[number]) {
  if (x.stillOwed > 0.005) return <Chip tone="amber">Owes cash</Chip>;
  if (x.weeks > 0 && x.weeksSettled >= x.weeks) return <Chip tone="green">Settled</Chip>;
  return <Chip tone="amber">{x.weeksSettled} of {x.weeks} weeks settled</Chip>;
}

export function DriversTab({ ctx }: { ctx: ReportCtx }) {
  const q = useOpsReport(ctx.period, ctx.compare);
  const trend = useOpsTrend(ctx.period);
  const plan = usePlan();
  const paid = plan.has('driver_pay');
  const phone = usePhoneFrame() !== null;
  const spark = (pick: (t: NonNullable<typeof trend.data>['points'][number]['totals']) => number) =>
    trend.data?.points.map((p) => pick(p.totals));

  if (phone) {
    const t = q.data ? driverTotals(q.data.current) : null;
    const p = q.data ? driverTotals(q.data.compare) : null;
    const numbers: ReportNumber[] = t && p ? [
      { label: 'Trips', value: num(t.trips), current: t.trips, previous: p.trips, before: num(p.trips) },
      { label: 'Money brought in', value: jmd(t.moneyIn), tone: 'good', current: t.moneyIn, previous: p.moneyIn, before: jmd(p.moneyIn) },
      ...(paid ? [{ label: "Drivers' share", value: jmd(t.driverShare), tone: 'brand', current: t.driverShare, previous: p.driverShare, before: jmd(p.driverShare) },
      { label: 'Cash still with drivers', value: jmd(t.stillOwed), tone: t.stillOwed > 0 ? 'warn' : undefined, note: `${t.owingDrivers} of ${plural(t.drivers, 'driver')}` }] as ReportNumber[] : []),
    ] : [];
    const d = q.data;
    const weeks = d ? [...new Set(d.current.driverWeeks.map((w) => w.weekStart))].sort().reverse() : [];
    return (
      <div className="space-y-3">
        {numbers.length ? <ReportNumbers items={numbers} /> : null}
        <ReportList q={q} title="Drivers" rows={d && driverRows({ current: d.current, compare: d.compare })} empty="No driver worked in this period.">
          {(x) => (
            <PhoneSheetRow
              key={x.id}
              title={x.name}
              sub={[plural(x.trips, 'trip'), x.plate].filter(Boolean).join(' · ')}
              value={jmd(x.moneyIn)}
              chip={paid ? payStatus(x) : undefined}
              sheetTitle={x.name}
              footer={paid ? (
                <button type="button" className={btn.primary} onClick={() => ctx.onNavigate('driver-settlements')}>
                  Open settlement
                </button>
              ) : undefined}
            >
              {paid ? <div className="mb-2">{payStatus(x)}</div> : null}
              <PhoneFacts
                items={[
                  { label: 'Money brought in', value: <span className="inline-flex items-center gap-2">{ctx.showCompare ? <ChangeChip change={x.moneyInChange} higherIsBetter /> : null}{jmd(x.moneyIn)}</span> },
                  { label: 'Trips', value: num(x.trips) },
                  ...(paid ? [{ label: "Drivers' share", value: jmd(x.driverShare) }] : []),
                  ...(plan.has('fuel') ? [{ label: 'Fuel used', value: jmd(x.fuel) }] : []),
                  ...(plan.has('tolls') ? [{ label: 'Tolls', value: jmd(x.tolls) }] : []),
                  ...(paid ? [{ label: 'Cash handed in', value: jmd(x.cashHandedIn) }, { label: 'Still owed', value: jmd(x.stillOwed), tone: x.stillOwed > 0 ? 'warn' as const : undefined, strong: true }] : []),
                ]}
              />
            </PhoneSheetRow>
          )}
        </ReportList>
        <ReportMore>
          <AllNumbersRow items={numbers} ctx={ctx} />
          {d && weeks.length ? (
            <PhoneSheetRow title="Money brought in by week" sub={plural(weeks.length, 'week')} sheetTitle="Money brought in by week">
              <div className="space-y-4">
                {weeks.map((wk) => (
                  <div key={wk}>
                    <p className={cx(r.label, 'flex items-center gap-2')}>
                      Week of {dayLabel(wk)}
                      {d.status.openWeeks.includes(wk) ? <Chip tone="amber">Not closed</Chip> : null}
                    </p>
                    <PhoneFacts
                      items={d.current.driverWeeks
                        .filter((w) => w.weekStart === wk)
                        .map((w) => ({ label: d.current.drivers.find((x) => x.id === w.driverId)?.name || 'Driver', value: jmd(w.moneyIn) }))}
                    />
                  </div>
                ))}
              </div>
            </PhoneSheetRow>
          ) : null}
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
            <CardError title="The driver numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          (() => {
            const t = driverTotals(q.data.current);
            const p = driverTotals(q.data.compare);
            return (
              <>
                <HeroCard
                  label="Trips"
                  tone="indigo"
                  icon={<Route className="w-5 h-5" />}
                  value={num(t.trips)}
                  current={t.trips}
                  previous={p.trips}
                  vsText={`vs ${num(p.trips)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.trips)}
                />
                <HeroCard
                  label="Money brought in"
                  tone="green"
                  icon={<ArrowDownLeft className="w-5 h-5" />}
                  value={jmd(t.moneyIn)}
                  current={t.moneyIn}
                  previous={p.moneyIn}
                  vsText={`vs ${jmd(p.moneyIn)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.driverMoneyIn)}
                  sparkColour="#006e4c"
                />
                {paid ? <><HeroCard
                  label="Drivers' share"
                  tone="blue"
                  icon={<Users className="w-5 h-5" />}
                  value={jmd(t.driverShare)}
                  valueClass={r.blue}
                  current={t.driverShare}
                  previous={p.driverShare}
                  vsText={`vs ${jmd(p.driverShare)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.driverShare)}
                  sparkColour="#2563eb"
                />
                <HeroCard
                  label="Cash still with drivers"
                  tone={t.stillOwed > 0 ? 'amber' : 'grey'}
                  icon={<Wallet className="w-5 h-5" />}
                  value={jmd(t.stillOwed)}
                  valueClass={t.stillOwed > 0 ? r.amber : undefined}
                  note={`${t.owingDrivers} of ${plural(t.drivers, 'driver')}`}
                  showCompare={false}
                  spark={spark((x) => x.stillOwed)}
                  sparkColour="#d97706"
                /></> : null}
              </>
            );
          })()
        )}
      </section>

      <Card title="Driver ranking">
        <QueryBody q={q} title="Driver ranking" lines={3}>
          {(d) => {
            const rows = driverRows({ current: d.current, compare: d.compare });
            if (!rows.length) return <EmptyLine>No driver worked in this period.</EmptyLine>;
            const max = Math.max(...rows.map((x) => x.moneyIn), 1);
            return (
              <div className="space-y-4">
                {rows.map((x, i) => (
                  <div key={x.id} className="grid grid-cols-[32px_minmax(0,1fr)] sm:grid-cols-[32px_minmax(0,240px)_1fr_auto] items-center gap-3">
                    <span className={cx(r.label, r.muted, 'tabular-nums')}>{i + 1}</span>
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={cx('w-10 h-10 rounded-full inline-flex items-center justify-center text-[13px] font-semibold shrink-0', r.tone.indigo)}>
                        {x.initials}
                      </span>
                      <div className="min-w-0">
                        <div className={cx(r.label, 'truncate')}>{x.name}</div>
                        <div className={cx(r.xs, r.muted)}>{plural(x.trips, 'trip')}</div>
                      </div>
                      {x.plate ? <Plate plate={x.plate} /> : null}
                    </div>
                    <div className="col-span-2 sm:col-span-1 h-3 rounded-full bg-[#f2f3ff] dark:bg-[#1f1f2a] overflow-hidden">
                      <div className="h-full rounded-full bg-[#4f46e5]" style={{ width: `${(Math.max(0, x.moneyIn) / max) * 100}%` }} />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex items-center justify-end gap-2">
                      <span className={cx(r.label, 'tabular-nums')}>{jmd(x.moneyIn)}</span>
                      {ctx.showCompare ? <ChangeChip change={x.moneyInChange} higherIsBetter /> : null}
                    </div>
                  </div>
                ))}
              </div>
            );
          }}
        </QueryBody>
      </Card>

      {paid ? <Card title="Pay and cash" testId="reports-pay-cash">
        <QueryBody q={q} title="Pay and cash" lines={3}>
          {(d) => {
            const rows = driverRows({ current: d.current, compare: d.compare });
            if (!rows.length) return <EmptyLine>No driver worked in this period.</EmptyLine>;
            return (
              <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[860px]">
                  <thead>
                    <tr>
                      {['Driver', "Drivers' share", 'Fuel used', 'Tolls', 'Cash handed in', 'Still owed', 'Status', ''].map((h, i) => (
                        <th key={h || i} className={cx(r.th, i >= 1 && i <= 5 && 'text-right')}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.id} className={r.row}>
                        <td className={cx(r.td, 'whitespace-nowrap font-medium')}>{x.name}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(x.driverShare)}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(x.fuel)}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(x.tolls)}</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(x.cashHandedIn)}</td>
                        <td className={cx(r.td, 'text-right font-semibold', x.stillOwed > 0 && r.amber)}>{jmd(x.stillOwed)}</td>
                        <td className={r.td}>
                          {payStatus(x)}
                        </td>
                        <td className={cx(r.td, 'text-right')}>
                          <button type="button" className={r.btn} onClick={() => ctx.onNavigate('driver-settlements')}>
                            Open settlement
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
      </Card> : null}

      <Card title="Money brought in by week">
        <QueryBody q={q} title="Money by week" tall>
          {(d) => {
            const weeks = [...new Set(d.current.driverWeeks.map((w) => w.weekStart))].sort();
            const drivers = d.current.drivers.filter((x) => d.current.driverWeeks.some((w) => w.driverId === x.id));
            if (!weeks.length) return <EmptyLine>No weekly numbers in this period yet.</EmptyLine>;
            const open = new Set(d.status.openWeeks);
            const max = Math.max(...d.current.driverWeeks.map((w) => w.moneyIn), 1);
            return (
              <>
                <div className="overflow-x-auto">
                  <div className="flex items-end gap-6 min-w-[480px] h-[240px]">
                    {weeks.map((wk) => (
                      <div key={wk} className="flex-1 flex flex-col items-center justify-end h-full">
                        <div className="flex items-end gap-1.5 h-[180px]">
                          {drivers.map((dr, i) => {
                            const v = d.current.driverWeeks.find((w) => w.weekStart === wk && w.driverId === dr.id)?.moneyIn || 0;
                            return (
                              <div key={dr.id} className="flex flex-col items-center justify-end h-full">
                                <span className="text-[10px] tabular-nums mb-1 whitespace-nowrap">{v ? jmd(v) : ''}</span>
                                <div
                                  className="w-5 sm:w-7 rounded-t-md"
                                  style={{ height: Math.max(2, (v / max) * 150), background: CHART[i % CHART.length] }}
                                  title={`${dr.name}: ${jmd(v)}`}
                                />
                              </div>
                            );
                          })}
                        </div>
                        <span className={cx(r.xs, r.muted, 'mt-2 whitespace-nowrap')}>{dayLabel(wk)}</span>
                        {open.has(wk) ? (
                          <span className="mt-1">
                            <Chip tone="amber">Not closed</Chip>
                          </span>
                        ) : (
                          <span className="mt-1 h-5" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 mt-4">
                  {drivers.map((dr, i) => (
                    <span key={dr.id} className={cx(r.small, r.muted, 'inline-flex items-center gap-2')}>
                      <span className="w-3 h-3 rounded-full" style={{ background: CHART[i % CHART.length] }} />
                      {dr.name}
                    </span>
                  ))}
                </div>
              </>
            );
          }}
        </QueryBody>
      </Card>
    </div>
  );
}
