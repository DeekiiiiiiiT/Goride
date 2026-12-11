/** Reports — Maintenance tab (Stitch Screen 6 + review fixes). */
import { CalendarClock, ClipboardCheck, TriangleAlert, Wrench } from 'lucide-react';
import { dayLabel, maintenanceCarRows } from '@roam/finance-core';
import { useOpsReport, useOpsTrend } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import {
  Card,
  CardError,
  CHART,
  Chip,
  cx,
  Donut,
  EmptyLine,
  HBars,
  HeroCard,
  HeroSkeleton,
  jmd,
  Legend,
  num,
  Plate,
  plural,
  QueryBody,
  r,
} from '../reportsUi';

export function MaintenanceTab({ ctx }: { ctx: ReportCtx }) {
  const q = useOpsReport(ctx.period, ctx.compare);
  const trend = useOpsTrend(ctx.period);
  const spark = (pick: (t: NonNullable<typeof trend.data>['points'][number]['totals']) => number) =>
    trend.data?.points.map((p) => pick(p.totals));
  const kindWord = ctx.period.kind === 'custom' ? 'this period' : ctx.period.kind === 'year' ? 'this year' : `this ${ctx.period.kind}`;

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {q.isLoading ? (
          <HeroSkeleton />
        ) : q.isError || !q.data ? (
          <div className={cx(r.card, 'p-6 sm:col-span-2 lg:col-span-4')}>
            <CardError title="The maintenance numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          (() => {
            const m = q.data.current.maintenance;
            const p = q.data.compare.maintenance;
            return (
              <>
                <HeroCard
                  label="Maintenance spend"
                  tone="red"
                  icon={<Wrench className="w-5 h-5" />}
                  value={jmd(m.spend)}
                  current={m.spend}
                  previous={p.spend}
                  higherIsBetter={false}
                  vsText={`vs ${jmd(p.spend)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.maintenance)}
                  sparkColour="#ba1a1a"
                />
                <HeroCard
                  label="Jobs done"
                  tone="green"
                  icon={<ClipboardCheck className="w-5 h-5" />}
                  value={num(m.jobsDone)}
                  current={m.jobsDone}
                  previous={p.jobsDone}
                  note={`${plural(m.jobsDone, 'completed job')}`}
                  vsText={`vs ${num(p.jobsDone)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.jobsDone)}
                  sparkColour="#006e4c"
                />
                <HeroCard
                  label="Days off the road"
                  tone={m.offRoadDays ? 'red' : 'grey'}
                  icon={<CalendarClock className="w-5 h-5" />}
                  value={`${num(m.offRoadDays)} ${m.offRoadDays === 1 ? 'day' : 'days'}`}
                  current={m.offRoadDays}
                  previous={p.offRoadDays}
                  higherIsBetter={false}
                  vsText={`vs ${num(p.offRoadDays)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.offRoadDays)}
                  sparkColour="#ba1a1a"
                />
                <HeroCard
                  label="Overdue now"
                  tone={m.overdueNow ? 'amber' : 'grey'}
                  icon={<TriangleAlert className="w-5 h-5" />}
                  value={num(m.overdueNow)}
                  valueClass={m.overdueNow ? r.amber : undefined}
                  note={`${plural(m.due.length, 'scheduled item')} coming up`}
                  showCompare={false}
                />
              </>
            );
          })()
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <Card title="Spend by car">
          <QueryBody q={q} title="Spend by car" lines={3}>
            {(d) => {
              const rows = maintenanceCarRows(d.current);
              if (!rows.length) return <EmptyLine>No maintenance spend {kindWord}.</EmptyLine>;
              return (
                <HBars
                  rows={rows.map((x, i) => ({
                    key: x.id,
                    value: x.spend,
                    colour: i === 0 ? '#4f46e5' : '#c3c0ff',
                    label: <Plate plate={x.plate} />,
                  }))}
                />
              );
            }}
          </QueryBody>
        </Card>
        <Card title="Spend by type">
          <QueryBody q={q} title="Spend by type" lines={3}>
            {(d) => {
              const parts = d.current.maintenance.byType
                .filter((x) => x.amount > 0.005)
                .map((x, i) => ({ ...x, colour: CHART[i % CHART.length] }));
              if (!parts.length) return <EmptyLine>No maintenance spend {kindWord}.</EmptyLine>;
              return (
                <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
                  <Donut parts={parts} centreLabel={plural(parts.length, 'category', 'categories')} centreValue={jmd(d.current.maintenance.spend)} />
                  <Legend parts={parts} total={d.current.maintenance.spend} />
                </div>
              );
            }}
          </QueryBody>
        </Card>
      </section>

      <Card title={`Work done ${kindWord}`}>
        <QueryBody q={q} title="Work done" lines={4}>
          {(d) => {
            const jobs = d.current.maintenance.jobs;
            if (!jobs.length) return <EmptyLine>No jobs were finished {kindWord}.</EmptyLine>;
            return (
              <div className="divide-y divide-[#c7c4d8]/60 dark:divide-[#2a2a35]">
                {jobs.map((j) => (
                  <div key={j.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center gap-3">
                    <span className={cx(r.small, r.muted, 'w-20 shrink-0 tabular-nums')}>{dayLabel(String(j.date).slice(0, 10))}</span>
                    <Plate plate={j.vehicleId} />
                    <span className={cx(r.body, 'flex-1 min-w-[160px]')}>{j.title}</span>
                    {j.offRoadDays > 0 ? <Chip tone="red">{plural(j.offRoadDays, 'day')} off the road</Chip> : null}
                    <span className={cx(r.label, 'tabular-nums')}>{jmd(j.cost)}</span>
                  </div>
                ))}
              </div>
            );
          }}
        </QueryBody>
      </Card>

      <Card title="Coming up">
        <QueryBody q={q} title="Coming up" lines={3}>
          {(d) => {
            const due = d.current.maintenance.due;
            if (!due.length) return <EmptyLine>Nothing is due soon.</EmptyLine>;
            return (
              <div className="divide-y divide-[#c7c4d8]/60 dark:divide-[#2a2a35]">
                {due.map((x, i) => (
                  <div key={`${x.vehicleId}-${x.name}-${i}`} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <Plate plate={x.vehicleId} />
                      <span className={cx(r.body, 'truncate')}>{x.name}</span>
                    </div>
                    <Chip tone={x.status === 'overdue' ? 'red' : 'amber'}>
                      {x.status === 'overdue'
                        ? x.nextDueDate
                          ? `Overdue since ${dayLabel(String(x.nextDueDate).slice(0, 10))}`
                          : x.kmOverdue
                            ? `Overdue by ${num(x.kmOverdue)} km`
                            : 'Overdue'
                        : x.nextDueDate
                          ? `Due ${dayLabel(String(x.nextDueDate).slice(0, 10))}`
                          : x.kmLeft !== null
                            ? `Due in ${num(Math.max(0, x.kmLeft))} km`
                            : 'Coming up'}
                    </Chip>
                    <button type="button" className={cx(r.btn, 'w-full sm:w-auto')} onClick={() => ctx.onNavigate('maintenance-hub')}>
                      Open Maintenance
                    </button>
                  </div>
                ))}
              </div>
            );
          }}
        </QueryBody>
      </Card>
    </div>
  );
}
