import React from 'react';
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, Cell,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { SafeResponsiveContainer as ResponsiveContainer } from '../../ui/SafeResponsiveContainer';
import { formatJMD } from './AnalyticsKpiGrid';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters, PhoneStats } from '../../phone/PhoneStats';
import { useProfit } from '../../../plan/useProfit';
import { PhoneChoice, PhoneRows } from '../../trips/analytics/phoneAnalytics';
import type {
  LeaderboardRow,
  CostByVehicleRow,
  CommissionRow,
  VehicleProfitRow,
  DailyCostPoint,
} from '../../../hooks/useVehicleAnalytics';

type Props = {
  leaderboard: LeaderboardRow[];
  leaderboardSort: 'revenue' | 'profit' | 'utilization';
  onSort: (s: 'revenue' | 'profit' | 'utilization') => void;
  costByVehicle: CostByVehicleRow[];
  profitScatter: VehicleProfitRow[];
  dailyCostBreakdown: DailyCostPoint[];
  commissionRows: CommissionRow[];
  onSelectVehicle?: (id: string) => void;
  /** Phone: one part at a time. Everything on tablet and desktop. */
  part?: 'money' | 'costs' | 'fees' | 'trends';
  fleetDistanceKm?: number;
};

export function AnalyticsFinancialSection({
  leaderboard,
  leaderboardSort,
  onSort,
  costByVehicle,
  profitScatter,
  dailyCostBreakdown,
  commissionRows,
  onSelectVehicle,
  part = 'money',
  fleetDistanceKm = 0,
}: Props) {
  const phone = usePhoneFrame() !== null;
  const profit = useProfit();
  const stackedData = costByVehicle.slice(0, 10).map((r) => ({
    name: r.label,
    fuel: r.costs.fuel,
    maintenance: r.costs.maintenance,
    insurance: r.costs.insurance + r.costs.fixedOther,
    operating: r.costs.operating + r.costs.cleaning,
    tolls: r.costs.tolls,
    fees: r.costs.platformFees,
  }));

  if (phone && part === 'money') {
    return (
      <>
        <PhoneFilters title="Sort" active={leaderboardSort !== 'revenue'} onClear={() => onSort('revenue')}>
          <PhoneChoice
            label="Sort by"
            value={leaderboardSort}
            onChange={onSort}
            items={[
              { id: 'revenue', label: 'Money in' },
              ...(profit.show ? [{ id: 'profit' as const, label: profit.name }] : []),
              { id: 'utilization', label: 'Time used' },
            ]}
          />
        </PhoneFilters>
        <PhoneRows
          label="Cars by money in"
          empty="No car brought in money in this period."
          rows={leaderboard.slice(0, 12).map((row) => ({
            id: row.vehicleId,
            title: row.label,
            sub: [row.driverName, row.utilizationPct != null ? `${row.utilizationPct.toFixed(0)}% on trips` : null].filter((x) => x && x !== '—').join(' · '),
            value: formatJMD(row.revenue),
            valueSub: profit.show && row.profit != null ? `${profit.name} ${formatJMD(row.profit)}` : undefined,
            onOpen: onSelectVehicle ? () => onSelectVehicle(row.vehicleId) : undefined,
          }))}
        />
      </>
    );
  }
  if (phone && part === 'costs') {
    const distance = new Map(profitScatter.map((p) => [p.vehicleId, p.distanceKm]));
    const all = costByVehicle.reduce((s, r) => s + r.costs.total, 0);
    return (
      <>
        <PhoneStats
          items={[
            { label: 'Car costs', value: formatJMD(all) },
            { label: 'Average per km', value: fleetDistanceKm > 0 ? formatJMD(all / fleetDistanceKm, 2) : '—' },
          ]}
        />
        <PhoneRows
          label="Costs by car"
          empty="No costs linked to a car in this period."
          rows={costByVehicle.filter((r) => r.costs.total > 0).slice(0, 12).map((r) => {
            const km = distance.get(r.vehicleId) ?? 0;
            return {
              id: r.vehicleId,
              title: r.label,
              sub: (
                [
                  ['Fuel', r.costs.fuel],
                  ['Maintenance', r.costs.maintenance],
                  ['Insurance and fixed', r.costs.insurance + r.costs.fixedOther],
                  ['Running', r.costs.operating + r.costs.cleaning],
                  ['Tolls', r.costs.tolls],
                  ['Platform fees', r.costs.platformFees],
                ] as Array<[string, number]>
              )
                .filter(([, v]) => v > 0)
                .map(([k, v]) => `${k} ${formatJMD(v)}`)
                .join(' · '),
              value: formatJMD(r.costs.total),
              valueSub: km > 0 ? `${formatJMD(r.costs.total / km, 2)} a km` : undefined,
              onOpen: onSelectVehicle ? () => onSelectVehicle(r.vehicleId) : undefined,
            };
          })}
        />
      </>
    );
  }
  if (phone && part === 'fees') {
    return (
      <PhoneRows
        label="Platform fees by car"
        empty="No platform fees linked to a car in this period."
        rows={commissionRows.map((r) => ({
          id: r.vehicleId,
          title: r.label,
          sub: `Money in ${formatJMD(r.gross)}`,
          value: formatJMD(r.fees),
          valueSub: r.feeRatePct != null ? `${r.feeRatePct.toFixed(1)}% fee` : undefined,
          onOpen: onSelectVehicle ? () => onSelectVehicle(r.vehicleId) : undefined,
        }))}
      />
    );
  }

  return (
    <div className="space-y-4 max-md:space-y-3 md:space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6 max-md:hidden">
        <Card className={profitScatter.length === 0 ? 'overflow-hidden max-md:hidden' : 'overflow-hidden'}>
          <CardHeader className="space-y-3">
            <div>
              <CardTitle className="text-lg">Vehicle Revenue Leaderboard</CardTitle>
              <CardDescription>{profit.show ? 'Sortable by revenue, attributed profit, or utilization.' : 'Sortable by revenue or utilization.'}</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['revenue', 'profit', 'utilization'] as const).filter((s) => s !== 'profit' || profit.show).map((s) => (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  variant={leaderboardSort === s ? 'default' : 'outline'}
                  className="min-h-11 capitalize"
                  onClick={() => onSort(s)}
                >
                  {s}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {leaderboard.length === 0 ? (
              <div className="flex items-center justify-center h-[200px] text-sm text-slate-400 px-6 text-center">
                No vehicle revenue in this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs pl-4">Vehicle</TableHead>
                      <TableHead className="text-xs">Driver</TableHead>
                      <TableHead className="text-xs text-right">Revenue</TableHead>
                      {profit.show ? <TableHead className="text-xs text-right">{profit.name}</TableHead> : null}
                      <TableHead className="text-xs text-right pr-4">Util.</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leaderboard.slice(0, 12).map((row, i) => (
                      <TableRow
                        key={row.vehicleId}
                        className={`cursor-pointer ${i === 0 ? 'bg-indigo-50 dark:bg-indigo-900/10' : ''}`}
                        onClick={() => onSelectVehicle?.(row.vehicleId)}
                      >
                        <TableCell className="text-sm font-semibold pl-4">{row.label}</TableCell>
                        <TableCell className="text-sm">{row.driverName}</TableCell>
                        <TableCell className="text-sm text-right tabular-nums">{formatJMD(row.revenue)}</TableCell>
                        {profit.show ? <TableCell className="text-sm text-right tabular-nums">
                          {row.profit != null ? formatJMD(row.profit) : '—'}
                        </TableCell> : null}
                        <TableCell className="text-right pr-4">
                          {row.utilizationPct != null ? (
                            <Badge className="bg-emerald-100 text-emerald-700 border-0 text-[11px] font-bold">
                              {row.utilizationPct.toFixed(0)}%
                            </Badge>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Cost per Vehicle</CardTitle>
            <CardDescription>
              Books (ledger). After sync, Maintenance matches completed service costs posted to finance (top 10).
            </CardDescription>
          </CardHeader>
          <CardContent className="min-h-[300px]">
            {stackedData.length === 0 ? (
              <div className="flex items-center justify-center h-[280px] text-sm text-slate-400 text-center px-4">
                No vehicle-assigned costs in this period.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stackedData} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" hide />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={90}
                    tick={{ fontSize: 10, fontWeight: 'bold' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                    formatter={(value) => formatJMD(Number(value))}
                  />
                  <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="fuel" stackId="a" fill="#f59e0b" name="Fuel" />
                  <Bar dataKey="maintenance" stackId="a" fill="#8b5cf6" name="Maintenance" />
                  <Bar dataKey="insurance" stackId="a" fill="#6366f1" name="Insurance/Fixed" />
                  <Bar dataKey="operating" stackId="a" fill="#94a3b8" name="Operating" />
                  <Bar dataKey="tolls" stackId="a" fill="#06b6d4" name="Tolls" />
                  <Bar dataKey="fees" stackId="a" fill="#ef4444" name="Platform fees" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
        {profit.full ? <Card>
          <CardHeader>
            <CardTitle className="text-lg">Profit Margin vs Revenue</CardTitle>
            <CardDescription className="max-md:hidden">Only vehicles with attributed costs — outliers stand out.</CardDescription>
          </CardHeader>
          <CardContent className="min-h-[300px]">
            {profitScatter.length === 0 ? (
              <div className="flex items-center justify-center h-[280px] text-sm text-slate-400 text-center px-4">
                <span className="md:hidden">No car has both money in and costs in this period.</span><span className="max-md:hidden">Need vehicles with both revenue and assigned ledger costs.</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis
                    type="number"
                    dataKey="revenue"
                    name="Revenue"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => `${phone ? 'J' : ''}$${(v / 1000).toFixed(0)}k`}
                  />
                  <YAxis
                    type="number"
                    dataKey="marginPct"
                    name="Margin %"
                    unit="%"
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                    formatter={(value, name) =>
                      String(name).toLowerCase().includes('revenue')
                        ? [formatJMD(Number(value)), 'Revenue']
                        : [`${Number(value).toFixed(1)}%`, 'Margin']
                    }
                    labelFormatter={(_, payload) => (payload?.[0]?.payload as VehicleProfitRow)?.label || ''}
                  />
                  <Scatter data={profitScatter} fill="#6366f1">
                    {profitScatter.map((p) => (
                      <Cell key={p.vehicleId} fill={p.marginPct >= 0 ? '#10b981' : '#ef4444'} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card> : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Daily Revenue & Costs</CardTitle>
            <CardDescription className="max-md:hidden">Trip revenue over dated ledger cost categories.</CardDescription>
          </CardHeader>
          <CardContent className="min-h-[300px]">
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={dailyCostBreakdown}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${phone ? 'J' : ''}$${(v / 1000).toFixed(0)}k`} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  formatter={(value) => formatJMD(Number(value))}
                />
                <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="revenue" stroke="#6366f1" fill="#6366f1" fillOpacity={0.15} name="Revenue" />
                <Line type="monotone" dataKey="totalCost" stroke="#ef4444" strokeDasharray="4 4" dot={false} name="Total cost" />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden max-md:hidden">
        <CardHeader>
          <CardTitle className="text-lg">Platform Fees by Vehicle</CardTitle>
          <CardDescription>
            Recognized commission from ledger events assigned to a vehicle. Fee rate is actual fees ÷ gross — not labelled leakage without a configured expected rate.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {commissionRows.length === 0 ? (
            <div className="flex items-center justify-center h-[160px] text-sm text-slate-400 px-6 text-center">
              No vehicle-assigned platform fee events in this period.
            </div>
          ) : (
            <div className="overflow-x-auto md:max-h-[320px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs pl-4">Vehicle</TableHead>
                    <TableHead className="text-xs text-right">Gross</TableHead>
                    <TableHead className="text-xs text-right">Fees</TableHead>
                    <TableHead className="text-xs text-right pr-4">Fee rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {commissionRows.map((row) => (
                    <TableRow key={row.vehicleId} className="cursor-pointer" onClick={() => onSelectVehicle?.(row.vehicleId)}>
                      <TableCell className="text-sm font-semibold pl-4">{row.label}</TableCell>
                      <TableCell className="text-sm text-right tabular-nums">{formatJMD(row.gross)}</TableCell>
                      <TableCell className="text-sm text-right tabular-nums">{formatJMD(row.fees)}</TableCell>
                      <TableCell className="text-sm text-right pr-4 tabular-nums">
                        {row.feeRatePct != null ? `${row.feeRatePct.toFixed(1)}%` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
