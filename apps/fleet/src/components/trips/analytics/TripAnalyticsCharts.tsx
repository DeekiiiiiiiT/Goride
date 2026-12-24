import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatJMD } from '../../../utils/formatJMD';
import { DOW_LABELS, type HeatMeasure } from './tripAnalyticsModel';
import { measureLabel } from './TripAnalyticsToolbar';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { BarRows, EmptyNote, PhoneRows, WeekGrid } from './phoneAnalytics';

function TableToggle({ rows, headers }: { rows: (string | number)[][]; headers: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" className="min-h-11 text-sm text-indigo-700 max-md:min-h-12 max-md:w-full max-md:rounded-[14px] max-md:border-[1.5px] max-md:border-[#d7dbe8] max-md:bg-white max-md:text-[15px] max-md:font-semibold max-md:text-slate-900" onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide table' : 'View as table'}
      </button>
      {open ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr>{headers.map((h) => <th key={h} className="py-1 pr-3 font-medium text-slate-500">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="py-1 pr-3">{cell}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export function TripAnalyticsVolume({
  volume,
}: {
  volume?: {
    series?: { bucket: string; completed: number; cancelled: number }[];
    prior?: { bucket: string; completed: number }[];
    byDow?: { dow: number; completed: number; cancelled: number }[];
  };
}) {
  const series = (volume?.series || []).map((row, i) => ({
    ...row,
    label: String(row.bucket).slice(5),
    prior: volume?.prior?.[i]?.completed ?? null,
    moving: movingAverage(volume?.series || [], i),
  }));
  const dow = (volume?.byDow || []).map((row) => ({
    ...row,
    label: DOW_LABELS[(row.dow || 1) - 1] || String(row.dow),
  }));
  const phone = usePhoneFrame() !== null;
  const mostDow = Math.max(1, ...dow.map((r) => Number(r.completed) || 0));
  return (
    <section className="space-y-4 max-md:space-y-3">
      {phone ? <PhoneHelp text="The dashed line is the period before this one." /> : null}
      {phone ? <h3 className="sr-only">Demand</h3> : null}
      <h3 className="text-lg font-semibold text-slate-900 max-md:hidden">Demand</h3>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 xl:col-span-2">
          {phone ? <h4 className="mb-2 text-[16px] font-bold text-[#0b1026]">Trips a day</h4> : null}
          {phone ? (
            <p className="mb-2 flex flex-wrap gap-x-4 text-[13px] text-slate-600">
              {([['#4f46e5', 'Completed'], ['#e11d48', 'Cancelled'], ['#0f172a', '7-day average']] as const).map(([c, n]) => (
                <span key={n} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: c }} />{n}</span>
              ))}
            </p>
          ) : null}
          <p className="mb-2 text-sm text-slate-500 max-md:hidden">Completed and cancelled trips. Dashed line is the previous period.</p>
          <div className="h-64 max-md:h-52">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={phone ? { left: -28, right: 4, top: 4 } : undefined}>
                <CartesianGrid stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line dataKey="completed" name="Completed" stroke="#4f46e5" dot={false} />
                <Line dataKey="cancelled" name="Cancelled" stroke="#e11d48" dot={false} />
                <Line dataKey="moving" name="7-day average" stroke="#0f172a" dot={false} />
                <Line dataKey="prior" name="Previous period" stroke="#94a3b8" strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <TableToggle headers={['Day', 'Completed', 'Cancelled']} rows={series.map((r) => [r.bucket, r.completed, r.cancelled])} />
        </div>
        {phone ? (
          <BarRows title="By day of the week" rows={dow.map((r) => ({ label: r.label, share: (Number(r.completed) / mostDow) * 100, value: String(r.completed), note: `${r.cancelled} cancelled` }))} />
        ) : null}
        <div className="rounded-xl border border-slate-200 bg-white p-4 max-md:hidden">
          <p className="mb-2 text-sm text-slate-500">Day of week. Weekends are tinted.</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dow}>
                <CartesianGrid stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="completed" name="Completed">
                  {dow.map((row) => <Cell key={row.label} fill={row.dow >= 6 ? '#c7d2fe' : '#4f46e5'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TableToggle headers={['Day', 'Completed', 'Cancelled']} rows={dow.map((r) => [r.label, r.completed, r.cancelled])} />
        </div>
      </div>
    </section>
  );
}

function movingAverage(series: { completed: number }[], index: number): number | null {
  const slice = series.slice(Math.max(0, index - 6), index + 1);
  if (!slice.length) return null;
  return slice.reduce((sum, row) => sum + Number(row.completed || 0), 0) / slice.length;
}

export function TripAnalyticsHeatmap({
  heatmap,
  measure,
  onMeasure,
  onPick,
}: {
  heatmap?: { cells?: { dow: number; hour: number; value: number | null }[]; timeKnown?: number; timeUnknown?: number; total?: number };
  measure: HeatMeasure;
  onMeasure: (measure: HeatMeasure) => void;
  onPick: (dow: number, hour: number) => void;
}) {
  const cells = heatmap?.cells || [];
  const max = Math.max(1, ...cells.map((c) => Number(c.value) || 0));
  const lookup = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.value]));
  const phone = usePhoneFrame() !== null;
  if (phone) {
    if (!cells.length) return <EmptyNote>No trip times in this period.</EmptyNote>;
    const show = (v: number | null) => (v == null ? 'not known' : measure === 'surge_share' ? `${Math.round(v * 100)}%` : measure === 'fare_per_km' ? formatJMD(v, 2) : `${v} trips`);
    return (
      <>
        <PhoneHelp text={`Darker means more. Tap a square to see only that time.${heatmap?.timeUnknown ? ` ${heatmap.timeUnknown} trips have no time and are left out.` : ''}${measure === 'surge_share' ? ' Surge is Uber only.' : ''}`} />
        <WeekGrid
          title={`${measureLabel(measure)} by hour`}
          days={DOW_LABELS}
          rows={Array.from({ length: 24 }, (_, hour) => ({
            label: `${String(hour).padStart(2, '0')}:00`,
            cells: DOW_LABELS.map((day, i) => {
              const v = lookup.get(`${i + 1}-${hour}`);
              const value = v == null ? null : Number(v);
              return { value, name: `${day} ${hour}:00: ${show(value)}` };
            }),
          }))}
          onPick={(hour, day) => onPick(day + 1, hour)}
        />
      </>
    );
  }
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">Hour and day</h3>
        <div className="flex flex-wrap gap-2">
          {(['completed', 'cancelled', 'surge_share', 'fare_per_km'] as HeatMeasure[]).map((item) => (
            <button key={item} type="button" className={`min-h-11 rounded-lg px-3 text-sm ${measure === item ? 'bg-indigo-600 text-white' : 'bg-slate-100'}`} onClick={() => onMeasure(item)}>
              {measureLabel(item)}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-2 text-sm text-slate-500">
        {heatmap?.timeKnown ?? 0} trips have a time. {heatmap?.timeUnknown ?? 0} are missing a time and are not in this grid.
        {measure === 'surge_share' ? ' Surge share is Uber only.' : ''}
      </p>
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className="grid" style={{ gridTemplateColumns: '3.5rem repeat(24, minmax(0, 1fr))' }}>
            <div />
            {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="text-center text-[10px] text-slate-400">{hour}</div>)}
            {DOW_LABELS.map((label, index) => (
              <div key={label} className="contents">
                <div className="sticky left-0 bg-white pr-1 text-xs text-slate-600">{label}</div>
                {Array.from({ length: 24 }, (_, hour) => {
                  const value = lookup.get(`${index + 1}-${hour}`);
                  const strength = value == null ? 0 : Number(value) / max;
                  return (
                    <button
                      key={`${label}-${hour}`}
                      type="button"
                      title={`${label} ${hour}:00 · ${value == null ? 'no data' : value}`}
                      className="m-px h-6 min-h-0 rounded-sm"
                      style={{ background: value == null ? '#f8fafc' : `rgba(79, 70, 229, ${0.12 + strength * 0.88})` }}
                      onClick={() => onPick(index + 1, hour)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Lighter is lower. Darker is higher. Colour is not the only cue: each cell has a value on hover.</p>
        </div>
      </div>
    </section>
  );
}

const ACTOR_COLORS: Record<string, string> = {
  rider: '#4f46e5',
  driver: '#e11d48',
  delivery: '#d97706',
  unknown: '#94a3b8',
  system: '#0f766e',
};

export function TripAnalyticsCancellations({
  data,
  onDriver,
  part = 'why',
}: {
  data?: {
    byActor?: { actor: string; count: number }[];
    byReason?: { reason: string; count: number }[];
    trend?: { date: string; rate: number | null; spike?: boolean; cancelled: number }[];
    topDrivers?: { driverId: string; driverName?: string; trips: number; cancelled: number; rate: number }[];
    cancelled?: number;
  };
  onDriver: (driverId: string) => void;
  /** Phone: who and why, or driver by driver. Both on tablet and desktop. */
  part?: 'why' | 'drivers';
}) {
  const actors = data?.byActor || [];
  const reasons = (data?.byReason || []).map((row) => ({ ...row, label: row.reason.replace(/_/g, ' ') }));
  const trend = (data?.trend || []).map((row) => ({ ...row, ratePct: row.rate == null ? null : Number(row.rate) * 100 }));
  const phone = usePhoneFrame() !== null;
  if (phone && part === 'drivers') {
    return (
      <PhoneRows
        label="Drivers by cancelled trips"
        empty="No driver has 20 trips in this period yet."
        rows={(data?.topDrivers || []).map((row) => ({
          id: row.driverId,
          title: row.driverName || 'Driver not known',
          sub: `${row.cancelled} of ${row.trips} trips cancelled`,
          value: row.rate == null ? '—' : `${(Number(row.rate) * 100).toFixed(0)}%`,
          onOpen: () => onDriver(row.driverId),
          openLabel: `Show only ${row.driverName || 'this driver'}`,
        }))}
      />
    );
  }
  if (phone) {
    const all = Math.max(1, actors.reduce((s, r) => s + Number(r.count), 0));
    const bars = (rows: Array<{ label: string; count: number; color?: string }>) =>
      rows.map((r) => ({ label: r.label.replace(/^./, (c) => c.toUpperCase()), share: (Number(r.count) / all) * 100, value: String(r.count), note: `${Math.round((Number(r.count) / all) * 100)}%`, color: r.color }));
    const spikes = trend.filter((row) => row.spike).map((row) => new Date(`${row.date.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
    return (
      <section className="space-y-3">
        <PhoneHelp text="A spike is a day with far more cancelled trips than usual." />
        <BarRows title="Who cancelled" empty="No cancelled trips in this period." rows={bars(actors.map((r) => ({ label: r.actor === 'unknown' ? 'Not known' : r.actor, count: r.count, color: ACTOR_COLORS[r.actor] })))} />
        {reasons.length ? <BarRows title="Why" rows={bars(reasons.map((r) => ({ label: r.label === 'unknown' ? 'Not known' : r.label, count: r.count })))} /> : null}
        {trend.length ? (
          <div className="rounded-xl border bg-white p-4">
            <h3 className="mb-2">Cancelled a day</h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend} margin={{ left: -28, right: 4, top: 4 }}>
                  <CartesianGrid stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d) => String(d).slice(5, 10)} />
                  <YAxis tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip formatter={(v) => `${Number(v).toFixed(1)}%`} />
                  <Line dataKey="ratePct" name="Cancelled" stroke="#e11d48" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-[14px] text-slate-600">Spike days: {spikes.join(', ') || 'none'}</p>
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Cancellations</h3>
      <p className="text-sm text-slate-500">This chart includes delivery jobs. The rate on the card above does not. There is no estimated lost-fare figure.</p>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={actors} dataKey="count" nameKey="actor" innerRadius={50} outerRadius={80}>
                  {actors.map((row) => <Cell key={row.actor} fill={ACTOR_COLORS[row.actor] || '#64748b'} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="text-sm text-slate-700">
            {actors.map((row) => <li key={row.actor}>{row.actor}: {row.count}</li>)}
          </ul>
          <TableToggle headers={['Who', 'Trips']} rows={actors.map((r) => [r.actor, r.count])} />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={reasons} layout="vertical">
                <XAxis type="number" />
                <YAxis type="category" dataKey="label" width={110} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#4f46e5" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TableToggle headers={['Reason', 'Trips']} rows={reasons.map((r) => [r.label, r.count])} />
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="mb-2 text-sm text-slate-500">Spikes are days more than two typical jumps above the average rate.</p>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trend}>
              <CartesianGrid stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Line dataKey="ratePct" name="Cancel %" stroke="#e11d48" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          Spike days: {trend.filter((row) => row.spike).map((row) => row.date).join(', ') || 'none'}
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="text-slate-500"><th className="p-3">Driver</th><th>Trips</th><th>Cancelled</th><th>Rate</th></tr></thead>
          <tbody>
            {(data?.topDrivers || []).map((row) => (
              <tr key={row.driverId} className="border-t">
                <td className="p-3">
                  <button type="button" className="min-h-11 text-indigo-700" onClick={() => onDriver(row.driverId)}>{row.driverName || row.driverId}</button>
                </td>
                <td>{row.trips}</td>
                <td>{row.cancelled}</td>
                <td>{row.rate == null ? '—' : `${(Number(row.rate) * 100).toFixed(0)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(data?.topDrivers || []).length === 0 ? <p className="p-3 text-sm text-slate-500">No driver has 20 trips in this period yet.</p> : null}
      </div>
    </section>
  );
}

export function TripAnalyticsEconomics({
  data,
  part = 'platforms',
}: {
  data?: {
    histogram?: { bin: number; count: number }[];
    p50?: number;
    p99?: number;
    uberComposition?: Record<string, number>;
    uberGap?: number;
    uberGapWithin1Pct?: boolean;
    farePerKmByHour?: { hour: number; platform: string; farePerKm: number }[];
    fees?: { platform: string; gross: number; fee: number; net: number; feePct: number | null }[];
    cashVsDigital?: { platform: string; cash: number; digital: number }[];
  };
  /** Phone: platform by platform, or fare sizes. Both on tablet and desktop. */
  part?: 'platforms' | 'fares';
}) {
  const hist = data?.histogram || [];
  const parts = data?.uberComposition;
  const stack = parts ? [
    { name: 'Base', value: parts.base },
    { name: 'Surge', value: parts.surge },
    { name: 'Tips', value: parts.tips },
    { name: 'Wait', value: parts.wait },
    { name: 'Airport', value: parts.airport },
    { name: 'Taxes', value: parts.taxes },
    { name: 'Tolls', value: parts.tolls },
  ] : [];
  const phone = usePhoneFrame() !== null;
  if (phone && part === 'platforms') {
    const cash = new Map((data?.cashVsDigital || []).map((r) => [r.platform, r]));
    return (
      <PhoneRows
        label="Money by platform"
        empty="No fares in this period."
        rows={(data?.fees || []).map((r) => {
          const c = cash.get(r.platform);
          return {
            id: r.platform,
            title: r.platform,
            sub: [
              `Fee ${formatJMD(Number(r.fee) || 0, 0)}${r.feePct == null ? '' : ` (${(Number(r.feePct) * 100).toFixed(0)}%)`}`,
              c ? `${c.cash} cash, ${c.digital} digital` : null,
            ].filter(Boolean).join(' · '),
            value: formatJMD(Number(r.net) || 0, 0),
            valueSub: `of ${formatJMD(Number(r.gross) || 0, 0)}`,
          };
        })}
      />
    );
  }
  if (phone) {
    // Ten steps of J$500, then everything from J$5,000 up.
    const from = (bin: number) => Math.max(0, bin - 1) * 500;
    const pieces = stack.filter((r) => Number(r.value) > 0);
    const uber = Math.max(1, stack.reduce((s, r) => s + Math.max(0, Number(r.value) || 0), 0));
    return (
      <section className="space-y-3">
        <PhoneHelp text={`Half of the fares are under ${data?.p50 != null ? formatJMD(Number(data.p50), 2) : '—'}. Only 1 in 100 is over ${data?.p99 != null ? formatJMD(Number(data.p99), 2) : '—'}. Only Uber sends the parts of a fare.`} />
        <div className="rounded-xl border bg-white p-4">
          <h3 className="mb-2">Trips by fare size (J$)</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hist} margin={{ left: -28, right: 4, top: 4 }}>
                <XAxis dataKey="bin" tick={{ fontSize: 11 }} tickFormatter={(b) => (Number(b) > 10 ? '5,000+' : from(Number(b)).toLocaleString('en-US'))} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip labelFormatter={(b) => (Number(b) > 10 ? 'J$5,000 or more' : `J$${from(Number(b)).toLocaleString('en-US')} to J$${(from(Number(b)) + 500).toLocaleString('en-US')}`)} />
                <Bar dataKey="count" name="Trips" fill="#4f46e5" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        {parts && pieces.length ? (
          <BarRows title="What Uber fares are made of" rows={pieces.map((r) => ({ label: r.name, share: (Math.max(0, Number(r.value) || 0) / uber) * 100, value: formatJMD(Number(r.value) || 0, 0) }))} />
        ) : null}
        {data && data.uberGapWithin1Pct === false ? (
          <p className="px-1 text-[14px] text-amber-800">These parts are {formatJMD(Math.abs(Number(data.uberGap) || 0), 0)} away from the full Uber fares.</p>
        ) : null}
      </section>
    );
  }
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Trip economics</h3>
      <p className="text-sm text-slate-500">Platform-reported. Uber fare pieces are labelled because InDrive and Roam send zeros.</p>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-500">Median {data?.p50 != null ? formatJMD(Number(data.p50), 2) : '—'} · 99th percentile {data?.p99 != null ? formatJMD(Number(data.p99), 2) : '—'}. Fares above the usual high are listed under Anomalies.</p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hist}>
                <XAxis dataKey="bin" tick={{ fontSize: 11 }} />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" fill="#4f46e5" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TableToggle headers={['Bin', 'Trips']} rows={hist.map((r) => [r.bin, r.count])} />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-2 text-sm font-medium">Uber fare composition</p>
          {parts ? (
            <ul className="space-y-1 text-sm">
              {stack.map((row) => <li key={row.name} className="flex justify-between"><span>{row.name}</span><span>{formatJMD(Number(row.value) || 0, 0)}</span></li>)}
            </ul>
          ) : <p className="text-sm text-slate-500">—</p>}
          {data && data.uberGapWithin1Pct === false ? (
            <p className="mt-2 text-sm text-amber-800">These pieces differ from Uber gross by {formatJMD(Math.abs(Number(data.uberGap) || 0), 0)}. The gap is shown so the pieces are not treated as the full fare.</p>
          ) : null}
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="text-slate-500"><th className="p-3">Platform</th><th>Gross</th><th>Fee</th><th>Net</th><th>Fee %</th></tr></thead>
          <tbody>
            {(data?.fees || []).map((row) => (
              <tr key={row.platform} className="border-t">
                <td className="p-3">{row.platform}</td>
                <td>{formatJMD(Number(row.gross) || 0, 0)}</td>
                <td>{formatJMD(Number(row.fee) || 0, 0)}</td>
                <td>{formatJMD(Number(row.net) || 0, 0)}</td>
                <td>{row.feePct == null ? '—' : `${(Number(row.feePct) * 100).toFixed(0)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <p className="mb-2 font-medium">Cash vs digital</p>
        {(data?.cashVsDigital || []).map((row) => (
          <p key={row.platform}>{row.platform}: {row.cash} cash · {row.digital} digital</p>
        ))}
      </div>
    </section>
  );
}
