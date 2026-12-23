/** Reports — Fuel tab (Stitch Screen 4 + review fixes). */
import { Droplets, Fuel, Gauge, PieChart, TriangleAlert } from 'lucide-react';
import { fuelCarRows, fuelTotals, sharePct } from '@roam/finance-core';
import { useBusinessReport, useOpsReport, useOpsTrend } from '../reportsApi';
import type { ReportCtx } from '../reportsContext';
import {
  Card,
  CardError,
  Chip,
  cx,
  Donut,
  EmptyLine,
  HBars,
  HeroCard,
  HeroSkeleton,
  IconCircle,
  jmd,
  Legend,
  num,
  Plate,
  QueryBody,
  r,
} from '../reportsUi';
import { btn } from '../../money/moneyLook';
import { PhoneAlertSheet } from '../../phone/PhoneAlertSheet';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFacts, PhoneSheetRow } from '../../drivers/look/PhoneRows';
import { AllNumbersRow, ReportList, ReportMore, ReportNumbers, type ReportNumber } from '../phoneReport';

/** What needs a look in this period's fuel. */
function fuelToLookAt(current: Parameters<typeof fuelTotals>[0]): string[] {
  const t = fuelTotals(current);
  const rows = fuelCarRows(current).filter((x) => x.kmPerLitre !== null);
  const low = t.kmPerLitre ? rows.filter((x) => (x.kmPerLitre || 0) < t.kmPerLitre! * 0.85) : [];
  const openWeeks = Math.max(0, t.weeks - t.checkedWeeks);
  const items = low.map((x) => `${x.plate} gets ${x.kmPerLitre} km per litre, below the fleet's ${t.kmPerLitre}.`);
  if (openWeeks) items.push(`${openWeeks} fuel ${openWeeks === 1 ? 'week is' : 'weeks are'} not closed yet.`);
  return items;
}

export function FuelTab({ ctx }: { ctx: ReportCtx }) {
  const q = useOpsReport(ctx.period, ctx.compare);
  const trend = useOpsTrend(ctx.period);
  const biz = useBusinessReport(ctx.period, ctx.compare);
  const phone = usePhoneFrame() !== null;
  const spark = (pick: (t: NonNullable<typeof trend.data>['points'][number]['totals']) => number) =>
    trend.data?.points.map((p) => pick(p.totals));

  const howPaid = (
    <QueryBody q={q} title="How fuel was paid" lines={3}>
      {(d) => {
        const t = fuelTotals(d.current);
        const parts = [
          { name: 'Gas card', amount: t.gasCard, colour: '#4f46e5' },
          { name: 'Cash from earnings', amount: t.cash, colour: '#006a61' },
          { name: 'Paid by driver', amount: t.driverPaid, colour: '#c3c0ff' },
        ].filter((x) => x.amount > 0.005);
        if (!parts.length) return <EmptyLine>No fuel logged in this period.</EmptyLine>;
        return (
          <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
            <Donut parts={parts} centreLabel="Fuel" centreValue={jmd(t.spend)} />
            <Legend parts={parts} total={t.spend} />
          </div>
        );
      }}
    </QueryBody>
  );
  if (phone) {
    const t = q.data ? fuelTotals(q.data.current) : null;
    const p = q.data ? fuelTotals(q.data.compare) : null;
    const out = biz.data?.current.moneyOut;
    const look = q.data ? fuelToLookAt(q.data.current) : [];
    const numbers: ReportNumber[] = t && p ? [
      { label: 'Fuel logged', value: jmd(t.spend), current: t.spend, previous: p.spend, before: jmd(p.spend), higherIsBetter: false, note: 'every fill, whoever paid' },
      { label: 'Litres', value: `${num(t.litres)} L`, current: t.litres, previous: p.litres, before: `${num(p.litres)} L`, higherIsBetter: false, note: t.pricePerLitre ? `${jmd(t.pricePerLitre, true)} a litre` : undefined },
      { label: 'Km per litre', value: t.kmPerLitre === null ? '—' : `${t.kmPerLitre} km/L`, current: t.kmPerLitre ?? undefined, previous: p.kmPerLitre ?? undefined, before: p.kmPerLitre === null ? undefined : `${p.kmPerLitre} km/L` },
      { label: 'Share of money out', value: out && out.total > 0 ? `${sharePct(out.fuel, out.total)}%` : '—', note: out ? `${jmd(out.fuel)} fuel in the business money out` : undefined },
    ] : [];
    return (
      <div className="space-y-3">
        {numbers.length ? <ReportNumbers items={numbers} /> : null}
        {look.length ? (
          <PhoneAlertSheet id="report-fuel" title="Fuel to look at" tone="warning" body={look.length === 1 ? look[0] : `${look.length} things to check`}>
            <ul className="m-0 mb-5 list-none space-y-2 p-0">
              {look.map((s) => <li key={s} className="text-[15px] leading-[22px] text-[#0b1026]">{s}</li>)}
            </ul>
            <div className="flex flex-col gap-3">
              <button type="button" className={btn.primary} onClick={() => ctx.onNavigate('fuel-reimbursements')}>Open Review Queue</button>
              <button type="button" className={btn.secondary} onClick={() => ctx.onNavigate('fuel-analytics')}>Open Fuel Analytics</button>
            </div>
          </PhoneAlertSheet>
        ) : null}
        <ReportList q={q} title="Fuel by car" rows={q.data && fuelCarRows(q.data.current)} empty="No fuel logged in this period.">
          {(x) => (
            <PhoneSheetRow
              key={x.id}
              title={x.plate}
              sub={[x.name, `${num(x.litres)} L`].filter(Boolean).join(' · ')}
              value={jmd(x.spend)}
              chip={<Chip tone={x.kmPerLitre !== null && t?.kmPerLitre && x.kmPerLitre < t.kmPerLitre * 0.85 ? 'amber' : 'grey'}>{x.kmPerLitre === null ? 'No km yet' : `${x.kmPerLitre} km/L`}</Chip>}
              sheetTitle={x.plate}
            >
              <PhoneFacts
                items={[
                  x.name ? { label: 'Car', value: x.name } : null,
                  { label: 'Spend', value: jmd(x.spend) },
                  { label: 'Litres', value: `${num(x.litres)} L` },
                  { label: 'Km', value: num(x.km) },
                  { label: 'Km per litre', value: x.kmPerLitre ?? '—' },
                  { label: 'Fuel cost per km', value: x.costPerKm === null ? '—' : jmd(x.costPerKm, true) },
                ]}
              />
            </PhoneSheetRow>
          )}
        </ReportList>
        <ReportMore>
          <AllNumbersRow items={numbers} ctx={ctx} />
          <PhoneSheetRow title="How fuel was paid" sub="Gas card, cash or the driver" sheetTitle="How fuel was paid">
            {howPaid}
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
            <CardError title="The fuel numbers" error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          (() => {
            const t = fuelTotals(q.data.current);
            const p = fuelTotals(q.data.compare);
            const out = biz.data?.current.moneyOut;
            return (
              <>
                <HeroCard
                  label="Fuel logged"
                  tone="red"
                  icon={<Fuel className="w-5 h-5" />}
                  value={jmd(t.spend)}
                  current={t.spend}
                  previous={p.spend}
                  higherIsBetter={false}
                  note="every fill, whoever paid"
                  vsText={`vs ${jmd(p.spend)} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.fuelSpend)}
                  sparkColour="#ba1a1a"
                />
                <HeroCard
                  label="Litres"
                  tone="blue"
                  icon={<Droplets className="w-5 h-5" />}
                  value={`${num(t.litres)} L`}
                  current={t.litres}
                  previous={p.litres}
                  higherIsBetter={false}
                  note={t.pricePerLitre ? `${jmd(t.pricePerLitre, true)} a litre` : undefined}
                  vsText={`vs ${num(p.litres)} L in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare}
                  spark={spark((x) => x.litres)}
                  sparkColour="#2563eb"
                />
                <HeroCard
                  label="Km per litre"
                  tone="green"
                  icon={<Gauge className="w-5 h-5" />}
                  value={t.kmPerLitre === null ? '—' : `${t.kmPerLitre} km/L`}
                  current={t.kmPerLitre ?? 0}
                  previous={p.kmPerLitre ?? 0}
                  note="Higher is better"
                  vsText={p.kmPerLitre === null ? undefined : `vs ${p.kmPerLitre} in ${ctx.vsLabel}`}
                  showCompare={ctx.showCompare && t.kmPerLitre !== null && p.kmPerLitre !== null}
                  spark={spark((x) => x.kmPerLitre)}
                  sparkColour="#006e4c"
                />
                <HeroCard
                  label="Share of money out"
                  tone="indigo"
                  icon={<PieChart className="w-5 h-5" />}
                  value={out && out.total > 0 ? `${sharePct(out.fuel, out.total)}%` : '—'}
                  note={out ? `${jmd(out.fuel)} fuel in the business money out` : undefined}
                  showCompare={false}
                />
              </>
            );
          })()
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <Card title="Km per litre by car">
          <QueryBody q={q} title="Km per litre" lines={3}>
            {(d) => {
              const rows = fuelCarRows(d.current).filter((x) => x.kmPerLitre !== null);
              if (!rows.length) return <EmptyLine>No km and litres logged together yet.</EmptyLine>;
              const sorted = [...rows].sort((a, b) => (b.kmPerLitre || 0) - (a.kmPerLitre || 0));
              const worst = sorted[sorted.length - 1];
              return (
                <>
                  <HBars
                    format={(v) => `${v} km/L`}
                    rows={sorted.map((x) => ({
                      key: x.id,
                      value: x.kmPerLitre || 0,
                      colour: sorted.length > 1 && x === worst ? '#d97706' : '#4f46e5',
                      label: <Plate plate={x.plate} />,
                    }))}
                  />
                  <p className={cx(r.small, r.muted, 'mt-4')}>Higher is better.</p>
                </>
              );
            }}
          </QueryBody>
        </Card>
        <Card title="How fuel was paid">
          {howPaid}
        </Card>
      </section>

      <Card title="Fuel by car">
        <QueryBody q={q} title="Fuel by car" lines={3}>
          {(d) => {
            const rows = fuelCarRows(d.current);
            if (!rows.length) return <EmptyLine>No fuel logged in this period.</EmptyLine>;
            return (
              <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[720px]">
                  <thead>
                    <tr>
                      {['Car', 'Litres', 'Spend', 'Km', 'Km per litre', 'Fuel cost per km'].map((h, i) => (
                        <th key={h} className={cx(r.th, i > 0 && 'text-right')}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.id} className={r.row}>
                        <td className={r.td}>
                          <div className="flex items-center gap-3">
                            <Plate plate={x.plate} />
                            <span className="whitespace-nowrap">{x.name}</span>
                          </div>
                        </td>
                        <td className={cx(r.td, 'text-right')}>{num(x.litres)} L</td>
                        <td className={cx(r.td, 'text-right')}>{jmd(x.spend)}</td>
                        <td className={cx(r.td, 'text-right')}>{num(x.km)}</td>
                        <td className={cx(r.td, 'text-right')}>{x.kmPerLitre ?? '—'}</td>
                        <td className={cx(r.td, 'text-right')}>{x.costPerKm === null ? '—' : jmd(x.costPerKm, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </QueryBody>
      </Card>

      {q.data
        ? (() => {
            const items = fuelToLookAt(q.data.current);
            if (!items.length) return null;
            return (
              <section className="rounded-[20px] bg-[#fffbeb] border border-[#fde68a] p-5 sm:p-6 dark:bg-[#2a1f06] dark:border-[#5c4210]">
                <div className="flex items-start gap-3">
                  <IconCircle tone="amber">
                    <TriangleAlert className="w-5 h-5" />
                  </IconCircle>
                  <div className="flex-1 min-w-0">
                    <h2 className={cx(r.h2, 'mb-2')}>Fuel to look at</h2>
                    <ul className="space-y-1.5 mb-4">
                      {items.map((s) => (
                        <li key={s} className={r.body}>
                          {s}
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button type="button" className={r.btn} onClick={() => ctx.onNavigate('fuel-reimbursements')}>
                        Open Review Queue
                      </button>
                      <button type="button" className={r.btn} onClick={() => ctx.onNavigate('fuel-analytics')}>
                        Open Fuel Analytics
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            );
          })()
        : null}
    </div>
  );
}
