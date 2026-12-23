import React from 'react';
import { Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card';
import { Input } from '../../ui/input';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { formatJMD } from '../../vehicles/analytics/AnalyticsKpiGrid';
import { cn } from '../../ui/utils';
import type { VehicleFuelStats } from '../../../utils/fuelAnalyticsAggregates';
import { resolveEntryFuelType, isAnomalyEntry } from '../../../utils/fuelAnalyticsAggregates';
import type { FuelEntry } from '../../../types/fuel';
import type { Vehicle } from '../../../types/vehicle';
import { EFFICIENCY_ALERT_KML } from '../../../utils/fuelAnalyticsAggregates';
import { PhoneFooter, PhoneSearch, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneMore } from '../../phone/PhoneMore';
import { PhoneRows } from '../../trips/analytics/phoneAnalytics';
import { btn } from '../../money/moneyLook';

type Props = {
  tableRows: VehicleFuelStats[];
  recentLog: FuelEntry[];
  vehicleMap: Map<string, Vehicle>;
  tableSearch: string;
  onSearch: (v: string) => void;
  onViewAllLogs?: () => void;
  /** Phone: the cars, or the refuels. Both on tablet and desktop. */
  part?: 'cars' | 'log';
};

function statusBadge(status: VehicleFuelStats['status']) {
  if (status === 'optimal') {
    return <Badge className="bg-emerald-100 text-emerald-700 border-0 text-[10px] font-bold">OPTIMAL</Badge>;
  }
  if (status === 'attention') {
    return <Badge className="bg-amber-100 text-amber-800 border-0 text-[10px] font-bold">ATTENTION</Badge>;
  }
  return <Badge className="bg-slate-100 text-slate-600 border-0 text-[10px] font-bold">STANDARD</Badge>;
}

export function FuelAnalyticsTables({
  tableRows,
  recentLog,
  vehicleMap,
  tableSearch,
  onSearch,
  onViewAllLogs,
  part = 'cars',
}: Props) {
  const phone = usePhoneFrame() !== null;
  if (phone && part === 'cars') {
    return (
      <>
        <PhoneSearch value={tableSearch} onChange={onSearch} label="Search vehicles" />
        <PhoneMore rows={tableRows} step={12}>
          {(rows) => (
            <PhoneRows
              label="Vehicles"
              empty={tableSearch ? 'No vehicle matches.' : 'No fuel bought in this period.'}
              rows={rows.map((r) => ({
                id: r.vehicleId,
                title: [r.label, r.model].filter(Boolean).join(' · '),
                sub: [
                  `${r.totalLiters.toFixed(1)} L`,
                  r.distanceKm > 0 ? `${Math.round(r.distanceKm).toLocaleString()} km` : null,
                  r.costPerKm != null ? `${formatJMD(r.costPerKm, 2)} a km` : null,
                ].filter(Boolean).join(' · '),
                value: formatJMD(r.totalCost, 2),
                valueSub: r.efficiencyKmL != null ? `${r.efficiencyKmL.toFixed(1)} km/L` : undefined,
                chip: r.status === 'attention' ? { text: 'Check this car', tone: 'warn' as const } : r.status === 'optimal' ? { text: 'Good', tone: 'good' as const } : undefined,
              }))}
            />
          )}
        </PhoneMore>
      </>
    );
  }
  if (phone) {
    return (
      <>
        <PhoneRows
          label="Refuels"
          empty="No refuels in this period."
          rows={recentLog.map((e) => {
            const v = e.vehicleId ? vehicleMap.get(e.vehicleId) : null;
            const day = new Date(`${String(e.date).slice(0, 10)}T12:00:00`);
            const when = Number.isNaN(day.getTime()) ? '—' : day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
            return {
              id: e.id,
              title: [v?.licensePlate, v?.model].filter(Boolean).join(' · ') || 'Car not known',
              sub: [
                `${when}${e.time ? ` ${String(e.time).slice(0, 5)}` : ''}`,
                resolveEntryFuelType(e, v),
                e.odometer != null && Number(e.odometer) > 0 ? `${Number(e.odometer).toLocaleString()} km` : null,
                e.location,
              ].filter(Boolean).join(' · '),
              value: formatJMD(Number(e.amount) || 0, 2),
              valueSub: `${(Number(e.liters) || 0).toFixed(1)} L`,
              chip: isAnomalyEntry(e) ? { text: 'Check this fill', tone: 'warn' as const } : undefined,
            };
          })}
        />
        {onViewAllLogs ? (
          <PhoneFooter>
            <button type="button" className={cn(btn.secondary, 'w-full')} onClick={onViewAllLogs}>View all fills</button>
          </PhoneFooter>
        ) : null}
      </>
    );
  }
  return (
    <div className="space-y-4 md:space-y-6">
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 space-y-0">
          <CardTitle className="text-lg">Vehicle Cost &amp; Efficiency Breakdown</CardTitle>
          <PhoneSearch value={tableSearch} onChange={onSearch} label="Search vehicles…">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              className="min-h-11 pl-9"
              placeholder="Search vehicles…"
              value={tableSearch}
              onChange={(e) => onSearch(e.target.value)}
            />
          </div>
          </PhoneSearch>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {tableRows.length === 0 ? (
            <p className="text-sm text-slate-400 py-12 text-center">No vehicle fuel spend in this period.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehicle</TableHead>
                  <TableHead className="text-right">Fuel Cost</TableHead>
                  <TableHead className="text-right">Litres</TableHead>
                  <TableHead className="text-right">Distance</TableHead>
                  <TableHead>Efficiency (km/L)</TableHead>
                  <TableHead className="text-right">Cost/KM</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tableRows.map((r) => {
                  const kmL = r.efficiencyKmL;
                  const barPct =
                    kmL != null ? Math.min(100, Math.max(8, (kmL / (EFFICIENCY_ALERT_KML + 6)) * 100)) : 0;
                  return (
                    <TableRow key={r.vehicleId}>
                      <TableCell>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{r.label}</div>
                        {r.model ? <div className="text-[11px] text-slate-400">{r.model}</div> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {formatJMD(r.totalCost, 2)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.totalLiters.toFixed(1)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.distanceKm > 0 ? `${Math.round(r.distanceKm).toLocaleString()} km` : '—'}
                      </TableCell>
                      <TableCell>
                        {kmL != null ? (
                          <div className="flex items-center gap-2 min-w-[120px]">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  kmL < EFFICIENCY_ALERT_KML ? 'bg-rose-500' : 'bg-indigo-500',
                                )}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span className="text-xs font-bold tabular-nums w-10 text-right">{kmL.toFixed(1)}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-sm">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.costPerKm != null ? formatJMD(r.costPerKm, 2) : '—'}
                      </TableCell>
                      <TableCell>{statusBadge(r.status)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">Recent Refueling Activity Log</CardTitle>
          {onViewAllLogs && (
            <Button type="button" variant="ghost" className="min-h-11 text-indigo-600" onClick={onViewAllLogs}>
              View All
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {recentLog.length === 0 ? (
            <p className="text-sm text-slate-400 py-12 text-center">No refuels in this period.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Plate</TableHead>
                  <TableHead>Fuel Type</TableHead>
                  <TableHead className="text-right">Litres</TableHead>
                  <TableHead className="text-right">Total Cost</TableHead>
                  <TableHead className="text-right">Odometer</TableHead>
                  <TableHead>Station</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentLog.map((e) => {
                  const v = e.vehicleId ? vehicleMap.get(e.vehicleId) : null;
                  const flagged = isAnomalyEntry(e);
                  return (
                    <TableRow key={e.id} className={flagged ? 'bg-rose-50/40 dark:bg-rose-950/10' : undefined}>
                      <TableCell className="tabular-nums text-sm">
                        {String(e.date).slice(0, 10)}
                        {e.time ? ` ${String(e.time).slice(0, 5)}` : ''}
                      </TableCell>
                      <TableCell className="font-semibold">{v?.licensePlate || e.vehicleId?.slice(0, 8) || '—'}</TableCell>
                      <TableCell>{resolveEntryFuelType(e, v)}</TableCell>
                      <TableCell className="text-right tabular-nums">{(Number(e.liters) || 0).toFixed(1)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {formatJMD(Number(e.amount) || 0, 2)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {e.odometer != null && Number(e.odometer) > 0
                          ? Number(e.odometer).toLocaleString()
                          : '—'}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-slate-600">
                        {e.location || '—'}
                        {flagged ? (
                          <Badge className="ml-2 bg-rose-100 text-rose-700 border-0 text-[9px]">FLAG</Badge>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
