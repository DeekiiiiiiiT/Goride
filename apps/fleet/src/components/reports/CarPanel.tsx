/** Reports — car side panel (Stitch Screen 12). */
import { useProfit } from '../../plan/useProfit';
import { carRows, dayLabel } from '@roam/finance-core';
import { useCarOps, useOpsTrend } from './reportsApi';
import type { ReportCtx } from './reportsContext';
import { SidePanel } from './Overlay';
import { NotOnPhone, OnPhone } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { CardSkeleton, cx, EmptyLine, jmd, LineChart, num, Plate, r } from './reportsUi';

/** One car's numbers. */
export function CarPanel({ ctx, vehicleId, onClose }: { ctx: ReportCtx; vehicleId: string; onClose: () => void }) {
  const q = useCarOps(ctx.period, ctx.compare);
  const profit = useProfit();
  const trend = useOpsTrend(ctx.period);
  const car = q.data ? carRows({ current: q.data.current, compare: q.data.compare }).find((c) => c.id === vehicleId) : undefined;
  const jobs = q.data?.current.maintenance.jobs.filter((j) => j.vehicleId === vehicleId) || [];
  const offJobs = jobs.filter((j) => j.offRoadDays > 0);

  return (
    <SidePanel
      testId="reports-car-panel"
      onClose={onClose}
      title={
        car ? (
          <span className="flex items-center gap-3">
            <Plate plate={car.plate} />
            <span className="truncate">{car.name}</span>
          </span>
        ) : (
          'Car'
        )
      }
      subtitle={car ? `${car.driverName ? `Driver: ${car.driverName} · ` : ''}${dayLabel(ctx.period.from)} – ${dayLabel(ctx.period.to)}` : undefined}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className={r.btn} onClick={() => ctx.onNavigate('vehicles')}>
            Open vehicle
          </button>
          {profit.line('maintenance', 0) ? <button type="button" className={r.btn} onClick={() => ctx.onNavigate('maintenance-hub')}>
            Open Maintenance
          </button> : null}
        </div>
      }
    >
      {q.isLoading ? (
        <CardSkeleton lines={6} tall />
      ) : !car ? (
        <EmptyLine>This car has no numbers in this period.</EmptyLine>
      ) : (
        <div className="space-y-6">
          <NotOnPhone><div className="grid grid-cols-3 gap-3">
            {[
              profit.show ? { label: 'Profit', value: jmd(car.profit), tone: car.profit >= 0 ? r.green : r.red } : { label: 'Money in', value: jmd(car.moneyIn), tone: r.green },
              { label: 'Cost per km', value: car.costPerKm === null ? '—' : jmd(car.costPerKm, true) },
              { label: 'Days off the road', value: num(car.offRoadDays), tone: car.offRoadDays ? r.red : undefined },
            ].map((x) => (
              <div key={x.label} className={cx(r.card, 'p-4')}>
                <div className={cx(r.xs, r.muted)}>{x.label}</div>
                <div className={cx('text-[18px] sm:text-[20px] font-semibold tabular-nums mt-1 truncate', x.tone)}>{x.value}</div>
              </div>
            ))}
          </div></NotOnPhone>
          <OnPhone>
            <PhoneStats
              still={false}
              label="This car"
              items={[
                profit.show ? { label: 'Profit', value: jmd(car.profit), tone: car.profit >= 0 ? 'good' : 'bad' } : { label: 'Money in', value: jmd(car.moneyIn), tone: 'good' },
                { label: 'Cost per km', value: car.costPerKm === null ? '—' : jmd(car.costPerKm, true) },
                { label: 'Km', value: num(car.km) },
                { label: 'Days off the road', value: num(car.offRoadDays), tone: car.offRoadDays ? 'bad' : undefined },
              ]}
            />
          </OnPhone>

          {profit.show ? <div className={cx(r.card, 'p-4')}>
            <h3 className={cx(r.h3, 'mb-2')}>Profit, last {trend.data?.points.length || 6} periods</h3>
            {trend.isLoading ? (
              <CardSkeleton lines={1} tall />
            ) : trend.data ? (
              <LineChart
                height={200}
                labels={trend.data.points.map((p) => p.label)}
                series={[
                  {
                    name: 'Profit',
                    colour: '#4f46e5',
                    values: trend.data.points.map((p) => p.cars.find((c) => c.id === vehicleId)?.profit ?? null),
                  },
                ]}
              />
            ) : null}
          </div> : null}

          <div>
            <h3 className={cx(r.h3, 'mb-2')}>Where this car's money went</h3>
            <div className="divide-y divide-[#c7c4d8]/60 dark:divide-[#2a2a35]">
              {[
                ['Money in', car.moneyIn, r.green],
                ...(profit.line('fuel', car.fuel) ? [['Fuel', -car.fuel, undefined]] : []),
                ...(profit.line('tolls', car.tolls) ? [['Tolls', -car.tolls, undefined]] : []),
                ...(profit.line('maintenance', car.maintenance) ? [['Maintenance', -car.maintenance, undefined]] : []),
              ].map(([label, v, tone]) => (
                <div key={label as string} className="flex items-center justify-between py-2.5">
                  <span className={r.body}>{label as string}</span>
                  <span className={cx(r.label, 'tabular-nums', tone as string | undefined)}>{jmd(v as number)}</span>
                </div>
              ))}
              {profit.show ? <div className="flex items-center justify-between py-2.5 font-semibold">
                <span className={r.body}>Profit</span>
                <span className={cx(r.label, 'tabular-nums', car.profit >= 0 ? r.green : r.red)}>{jmd(car.profit)}</span>
              </div> : null}
            </div>
            <p className={cx(r.small, r.muted, 'mt-2')}>
              {num(car.trips)} trips · {num(car.km)} km.{profit.show ? ' Profit is before driver pay and fixed costs.' : ''}
            </p>
            {offJobs.map((j) => (
              <p key={j.id} className={cx(r.small, r.red, 'mt-2')}>
                Off the road {j.offRoadDays} {j.offRoadDays === 1 ? 'day' : 'days'} from {dayLabel(String(j.date).slice(0, 10))} for {j.title.toLowerCase()}.
              </p>
            ))}
          </div>
        </div>
      )}
    </SidePanel>
  );
}
