/** Reports — Tolls tab (Stitch Screen 5 + review fixes). */
import { CircleDollarSign, RotateCcw, TicketCheck, TriangleAlert, Wallet } from 'lucide-react';
import { dayLabel, tollCarRows } from '@roam/finance-core';
import { useBusinessReport, useOpsReport, useOpsTrend } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import { Card, CardError, Chip, cx, EmptyLine, HeroCard, HeroSkeleton, IconCircle, jmd, num, Plate, QueryBody, r } from '../reportsUi';
import { PhoneAlert, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFacts, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { AllNumbersRow, ReportList, ReportMore, ReportNumbers, type ReportNumber } from '../phoneReport';

export function TollsTab({ ctx }: { ctx: ReportCtx }) {
  const q = useOpsReport(ctx.period, ctx.compare);
  const trend = useOpsTrend(ctx.period);
  const biz = useBusinessReport(ctx.period, ctx.compare);
  const phone = usePhoneFrame() !== null;
  const spark = (pick: (t: NonNullable<typeof trend.data>['points'][number]['totals']) => number) =>
    trend.data?.points.map((p) => pick(p.totals));

  if (phone) {
    const t = q.data?.current.tolls;
    const p = q.data?.compare.tolls;
    const cost = biz.data?.current.moneyOut.tolls;
    const numbers: ReportNumber[] = t && p ? [
      { label: 'Toll passes', value: num(t.passes), current: t.passes, previous: p.passes, before: num(p.passes), higherIsBetter: false },
      { label: 'Tolls paid', value: jmd(t.paid), current: t.paid, previous: p.paid, before: jmd(p.paid), higherIsBetter: false },
      { label: 'Paid back', value: jmd(t.refunded), tone: 'good', current: t.refunded, previous: p.refunded, before: jmd(p.refunded) },
      { label: 'Cost to the fleet', value: jmd(cost === undefined ? Math.max(0, t.paid - t.refunded) : cost), tone: 'warn', note: 'after passengers and refunds' },
    ] : [];
    const waiting = t ? t.paid - t.refunded : 0;
    return (
      <div className="space-y-3">
        {numbers.length ? <ReportNumbers items={numbers} /> : null}
        {waiting > 0.5 ? (
          <PhoneAlert id="report-tolls" title={`${jmd(waiting)} of tolls not paid back yet`} tone="warning" actionLabel="Open Toll Management" onAction={() => ctx.onNavigate('toll-tags')} />
        ) : null}
        <ReportList q={q} title="Tolls by car" rows={q.data && tollCarRows(q.data.current)} empty="No tolls in this period.">
          {(x) => {
            const rest = Math.max(0, x.paid - x.refunded);
            return (
              <PhoneSheetRow
                key={x.id}
                title={x.plate}
                sub={[x.name, `${num(x.passes)} ${x.passes === 1 ? 'pass' : 'passes'}`].filter(Boolean).join(' · ')}
                value={jmd(x.paid)}
                chip={rest > 0 ? <Chip tone="amber">{jmd(rest)} to recover</Chip> : <Chip tone="green">Paid back</Chip>}
                sheetTitle={x.plate}
              >
                <PhoneFacts
                  items={[
                    x.name ? { label: 'Car', value: x.name } : null,
                    { label: 'Passes', value: num(x.passes) },
                    { label: 'Paid', value: jmd(x.paid) },
                    { label: 'Paid back', value: jmd(x.refunded), tone: 'good' },
                    { label: 'Still to recover', value: jmd(rest), tone: rest > 0 ? 'warn' : undefined, strong: true },
                  ]}
                />
              </PhoneSheetRow>
            );
          }}
        </ReportList>
        <ReportMore>
          <AllNumbersRow items={numbers} ctx={ctx} />
          {t && t.weeks.length ? (
            <PhoneSheetRow title="Tolls by week" sub={`${t.weeks.length} ${t.weeks.length === 1 ? 'week' : 'weeks'}`} sheetTitle="Tolls by week">
              <PhoneFacts items={[...t.weeks].reverse().map((w) => ({ label: `Week of ${dayLabel(w.weekStart)}`, note: `${jmd(Math.min(w.refunded, w.paid))} paid back`, value: jmd(w.paid) }))} />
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
            <CardError title="The toll numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          (() => {
            const t = q.data.current.tolls;
            const p = q.data.compare.tolls;
            const cost = biz.data?.current.moneyOut.tolls;
            return (
              <>
                <HeroCard
                  label="Toll passes"
                  tone="indigo"
                  icon={<TicketCheck className="w-5 h-5" />}
                  value={num(t.passes)}
                  current={t.passes}
                  previous={p.passes}
                  higherIsBetter={false}
                  vsText={`vs ${num(p.passes)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.tollPasses)}
                />
                <HeroCard
                  label="Tolls paid"
                  tone="red"
                  icon={<CircleDollarSign className="w-5 h-5" />}
                  value={jmd(t.paid)}
                  current={t.paid}
                  previous={p.paid}
                  higherIsBetter={false}
                  vsText={`vs ${jmd(p.paid)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.tollPaid)}
                  sparkColour="#ba1a1a"
                />
                <HeroCard
                  label="Paid back"
                  tone="green"
                  icon={<RotateCcw className="w-5 h-5" />}
                  value={jmd(t.refunded)}
                  valueClass={r.green}
                  current={t.refunded}
                  previous={p.refunded}
                  vsText={`vs ${jmd(p.refunded)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.tollRefunded)}
                  sparkColour="#006e4c"
                />
                <HeroCard
                  label="Cost to the fleet"
                  tone="amber"
                  icon={<Wallet className="w-5 h-5" />}
                  value={cost === undefined ? jmd(Math.max(0, t.paid - t.refunded)) : jmd(cost)}
                  valueClass={r.amber}
                  note="after passengers and refunds"
                  showCompare={false}
                />
              </>
            );
          })()
        )}
      </section>

      <Card title="Tolls by week">
        <QueryBody q={q} title="Tolls by week" tall>
          {(d) => {
            const weeks = d.current.tolls.weeks;
            if (!weeks.length) return <EmptyLine>No tolls in this period.</EmptyLine>;
            const max = Math.max(...weeks.map((w) => w.paid), 1);
            return (
              <>
                <div className="overflow-x-auto">
                  <div className="flex items-end gap-6 min-w-[420px] h-[240px]">
                    {weeks.map((w) => {
                      const back = Math.min(w.refunded, w.paid);
                      const rest = Math.max(0, w.paid - back);
                      return (
                        <div key={w.weekStart} className="flex-1 flex flex-col items-center justify-end h-full">
                          <span className={cx(r.xs, 'tabular-nums mb-1')}>{jmd(w.paid)}</span>
                          <div className="w-full max-w-[64px] flex flex-col justify-end" style={{ height: (w.paid / max) * 170 }}>
                            <div className="bg-[#d97706] rounded-t-lg" style={{ flexGrow: rest }} title={`Still to recover ${jmd(rest)}`} />
                            <div className={cx('bg-[#006e4c]', rest ? '' : 'rounded-t-lg')} style={{ flexGrow: back }} title={`Paid back ${jmd(back)}`} />
                          </div>
                          <span className={cx(r.xs, r.muted, 'mt-2 whitespace-nowrap')}>{dayLabel(w.weekStart)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 mt-4">
                  <span className={cx(r.small, r.muted, 'inline-flex items-center gap-2')}>
                    <span className="w-3 h-3 rounded-full bg-[#006e4c]" /> Paid back
                  </span>
                  <span className={cx(r.small, r.muted, 'inline-flex items-center gap-2')}>
                    <span className="w-3 h-3 rounded-full bg-[#d97706]" /> Still to recover
                  </span>
                </div>
              </>
            );
          }}
        </QueryBody>
      </Card>

      <Card title="Tolls by car">
        <QueryBody q={q} title="Tolls by car" lines={3}>
          {(d) => {
            const rows = tollCarRows(d.current);
            if (!rows.length) return <EmptyLine>No tolls in this period.</EmptyLine>;
            return (
              <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[640px]">
                  <thead>
                    <tr>
                      {['Car', 'Passes', 'Paid', 'Paid back', 'Still to recover'].map((h, i) => (
                        <th key={h} className={cx(r.th, i > 0 && 'text-right')}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => {
                      const rest = Math.max(0, x.paid - x.refunded);
                      return (
                        <tr key={x.id} className={r.row}>
                          <td className={r.td}>
                            <div className="flex items-center gap-3">
                              <Plate plate={x.plate} />
                              <span className="whitespace-nowrap">{x.name}</span>
                            </div>
                          </td>
                          <td className={cx(r.td, 'text-right')}>{num(x.passes)}</td>
                          <td className={cx(r.td, 'text-right')}>{jmd(x.paid)}</td>
                          <td className={cx(r.td, 'text-right', r.green)}>{jmd(x.refunded)}</td>
                          <td className={cx(r.td, 'text-right', rest > 0 && r.amber)}>{jmd(rest)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          }}
        </QueryBody>
      </Card>

      {q.data && q.data.current.tolls.paid - q.data.current.tolls.refunded > 0.5 ? (
        <section className="rounded-[20px] bg-[#fffbeb] border border-[#fde68a] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 dark:bg-[#2a1f06] dark:border-[#5c4210]">
          <div className="flex items-center gap-3 flex-1">
            <IconCircle tone="amber">
              <TriangleAlert className="w-5 h-5" />
            </IconCircle>
            <p className={r.body}>
              {jmd(q.data.current.tolls.paid - q.data.current.tolls.refunded)} of tolls in this period are not paid back yet.
            </p>
          </div>
          <button type="button" className={cx(r.btn, 'w-full sm:w-auto')} onClick={() => ctx.onNavigate('toll-tags')}>
            Open Toll Management
          </button>
        </section>
      ) : null}
    </div>
  );
}
