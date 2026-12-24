import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, CalendarClock, CircleCheck, Wrench } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import type { MaintenanceAlert } from '../../../hooks/useVehicleAnalytics';
import type { MaintenanceLog } from '../../../types/maintenance';
import { formatMaintenanceLineLabel, sumMaintenanceLogLines } from '../../../types/maintenance';
import type { Vehicle } from '../../../types/vehicle';
import { formatJMD } from './AnalyticsKpiGrid';
import { PhoneFooter, PhoneSearch, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters, PhoneStats } from '../../phone/PhoneStats';
import { PhoneMore } from '../../phone/PhoneMore';
import { btn } from '../../money/moneyLook';
import { PhoneChoice, PhoneRows } from '../../trips/analytics/phoneAnalytics';

type Props = {
  alerts: MaintenanceAlert[];
  logs: MaintenanceLog[];
  vehicles: Vehicle[];
  onNavigate?: (page: string) => void;
  onSelectVehicle?: (id: string) => void;
  /** Phone: what is due, or what was done. Both on tablet and desktop. */
  part?: 'due' | 'log';
};

/** Prefer structured lines; fall back to legacy itemCosts (avoid double-count with header cost). */
function partsLinesTotal(log: MaintenanceLog): number {
  const fromLines = sumMaintenanceLogLines(log.lines);
  if (fromLines > 0) return fromLines;
  if (!log.itemCosts) return 0;
  return Object.values(log.itemCosts).reduce(
    (s, row) => s + (Number(row.material) || 0) + (Number(row.labor) || 0),
    0,
  );
}

function logDisplayCost(log: MaintenanceLog): number {
  const header = Number(log.cost) || 0;
  if (log.lines?.length) return header > 0 ? header : sumMaintenanceLogLines(log.lines);
  const parts = partsLinesTotal(log);
  // Legacy logs sometimes stored parts only in itemCosts while cost was also set — prefer header if present.
  return header > 0 ? header : parts;
}

export function AnalyticsMaintenanceSection({
  alerts,
  logs,
  vehicles,
  onNavigate,
  onSelectVehicle,
  part = 'due',
}: Props) {
  const phone = usePhoneFrame() !== null;
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [inMaintenanceOnly, setInMaintenanceOnly] = useState(false);

  const plateById = useMemo(() => {
    const m = new Map<string, string>();
    vehicles.forEach((v) => m.set(v.id, v.licensePlate || v.id));
    return m;
  }, [vehicles]);

  const maintenanceVehicleIds = useMemo(
    () => new Set(vehicles.filter((v) => v.status === 'Maintenance').map((v) => v.id)),
    [vehicles],
  );

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (inMaintenanceOnly && !maintenanceVehicleIds.has(log.vehicleId)) return false;
      if (statusFilter !== 'all' && (log.status || 'Completed') !== statusFilter) return false;
      if (search) {
        const plate = plateById.get(log.vehicleId) || '';
        const hay = `${plate} ${log.type} ${log.provider}`.toLowerCase();
        if (!hay.includes(search.toLowerCase())) return false;
      }
      return true;
    });
  }, [logs, inMaintenanceOnly, maintenanceVehicleIds, statusFilter, search, plateById]);

  const totalCost = useMemo(
    () => filteredLogs.reduce((s, l) => s + logDisplayCost(l), 0),
    [filteredLogs],
  );

  if (phone && part === 'due') {
    return (
      <>
        <PhoneRows
          label="Service due"
          empty="No service is due."
          rows={alerts.map((a, i) => ({
            id: `${a.vehicleId}-${a.severity}-${i}`,
            title: `${a.plate} · ${a.title}`,
            sub: a.detail,
            chip: a.severity === 'high' ? { text: 'Overdue', tone: 'bad' as const } : { text: 'Due soon', tone: 'warn' as const },
            onOpen: onSelectVehicle ? () => onSelectVehicle(a.vehicleId) : undefined,
          }))}
        />
        {onNavigate ? (
          <PhoneFooter>
            <button type="button" className={`${btn.secondary} w-full`} onClick={() => onNavigate('maintenance-hub')}>
              <Wrench className="h-5 w-5" aria-hidden />
              Open Maintenance
            </button>
          </PhoneFooter>
        ) : null}
      </>
    );
  }
  if (phone) {
    return (
      <>
        <PhoneSearch value={search} onChange={setSearch} label="Search plate, type, provider" />
        <PhoneFilters
          active={statusFilter !== 'all' || inMaintenanceOnly}
          onClear={() => {
            setStatusFilter('all');
            setInMaintenanceOnly(false);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {['all', 'Completed', 'Scheduled', 'In Progress'].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                className={`min-h-12 rounded-xl border px-3 text-[15px] font-semibold ${statusFilter === s ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-[#e2e8f0] bg-white text-slate-700'}`}
              >
                {s === 'all' ? 'All statuses' : s === 'In Progress' ? 'In progress' : s}
              </button>
            ))}
          </div>
          <PhoneChoice
            label="Which cars"
            value={inMaintenanceOnly ? 'in' : 'all'}
            onChange={(v) => setInMaintenanceOnly(v === 'in')}
            items={[
              { id: 'all', label: 'All cars' },
              { id: 'in', label: 'In maintenance' },
            ]}
          />
        </PhoneFilters>
        <PhoneStats
          items={[
            { label: 'Services', value: String(filteredLogs.length) },
            { label: 'Cost', value: formatJMD(totalCost) },
          ]}
        />
        <PhoneMore rows={filteredLogs} step={12}>
          {(rows) => (
            <PhoneRows
              label="Services done"
              empty={logs.length ? 'No service matches.' : 'No services yet.'}
              rows={rows.map((log) => ({
                id: log.id,
                title: `${plateById.get(log.vehicleId) || 'Car not known'} · ${log.type}`,
                sub: [
                  log.date ? format(new Date(log.date), 'MMM d, yyyy') : null,
                  log.provider,
                  log.odo ? `${log.odo.toLocaleString()} km` : null,
                  log.lines?.length ? log.lines.filter((l) => !l.declined).map(formatMaintenanceLineLabel).join(', ') : null,
                ].filter(Boolean).join(' · '),
                value: formatJMD(logDisplayCost(log)),
                valueSub: log.status || undefined,
                onOpen: onSelectVehicle ? () => onSelectVehicle(log.vehicleId) : undefined,
              }))}
            />
          )}
        </PhoneMore>
      </>
    );
  }
  return (
    <div className="space-y-4 md:space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-lg">Maintenance Alerts</CardTitle>
            <CardDescription>
              Fleet-wide (not period-filtered) — overdue and upcoming service from schedules.
            </CardDescription>
          </div>
          {onNavigate && (
            <Button
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              onClick={() => onNavigate('maintenance-hub')}
            >
              <Wrench className="h-4 w-4 mr-2" />
              Open Maintenance Hub
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {alerts.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
              <CircleCheck className="h-4 w-4 text-emerald-500" />
              No maintenance alerts — schedules look clear.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.map((alert, i) => (
                <button
                  key={`${alert.vehicleId}-${alert.severity}-${i}`}
                  type="button"
                  className="w-full px-4 md:px-6 py-4 flex items-start gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 min-h-11"
                  onClick={() => onSelectVehicle?.(alert.vehicleId)}
                >
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      alert.severity === 'high'
                        ? 'bg-rose-100 text-rose-600'
                        : 'bg-amber-100 text-amber-600'
                    }`}
                  >
                    {alert.severity === 'high' ? (
                      <AlertTriangle className="h-5 w-5" />
                    ) : (
                      <CalendarClock className="h-5 w-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{alert.title}</h4>
                      <Badge
                        className={`text-[10px] uppercase font-black border-0 ${
                          alert.severity === 'high' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                        }`}
                      >
                        {alert.severity === 'high' ? 'Overdue' : 'Due Soon'}
                      </Badge>
                    </div>
                    <p className="text-sm text-slate-500">
                      <span className="font-bold text-slate-700 dark:text-slate-300">{alert.plate}</span> —{' '}
                      {alert.detail}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-lg">Maintenance Log</CardTitle>
              <CardDescription>
                All completed service logs (ops history) · Total {formatJMD(totalCost)}
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 flex-wrap">
            <PhoneSearch value={search} onChange={setSearch} label="Search plate, type, provider">
            <Input
              className="min-h-11 sm:max-w-xs"
              placeholder="Search plate, type, provider…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            </PhoneSearch>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="min-h-11 w-full sm:w-44">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Completed">Completed</SelectItem>
                <SelectItem value="Scheduled">Scheduled</SelectItem>
                <SelectItem value="In Progress">In Progress</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant={inMaintenanceOnly ? 'default' : 'outline'}
              className="min-h-11"
              onClick={() => setInMaintenanceOnly((v) => !v)}
            >
              Vehicles in maintenance
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredLogs.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-sm text-slate-400">
              No maintenance logs match these filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:max-h-[400px] md:overflow-y-auto">
              {filteredLogs.map((log) => {
                const displayCost = logDisplayCost(log);
                const structuredLines = log.lines?.length ? log.lines : [];
                return (
                  <button
                    key={log.id}
                    type="button"
                    className="w-full px-4 md:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 min-h-11"
                    onClick={() => onSelectVehicle?.(log.vehicleId)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold">
                          {plateById.get(log.vehicleId) || log.vehicleId}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {log.type}
                        </Badge>
                        {log.status && (
                          <Badge className="text-[10px] border-0 bg-slate-200 text-slate-700">
                            {log.status}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {log.date ? format(new Date(log.date), 'MMM d, yyyy') : '—'}
                        {log.provider ? ` · ${log.provider}` : ''}
                        {log.odo ? ` · ${log.odo.toLocaleString()} km` : ''}
                      </p>
                      {structuredLines.length > 0 ? (
                        <p className="text-[11px] text-slate-400 mt-1 truncate">
                          {structuredLines.map((l, i) => (
                            <span
                              key={`${l.categoryCode}-${i}`}
                              className={l.declined ? 'text-slate-300 line-through' : undefined}
                            >
                              {i > 0 ? ', ' : ''}
                              {formatMaintenanceLineLabel(l)}
                            </span>
                          ))}
                        </p>
                      ) : log.itemCosts && Object.keys(log.itemCosts).length > 0 ? (
                        <p className="text-[11px] text-slate-400 mt-1 truncate">
                          Parts: {Object.keys(log.itemCosts).join(', ')}
                        </p>
                      ) : null}
                    </div>
                    <div className="text-sm font-semibold tabular-nums shrink-0">
                      {formatJMD(displayCost)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
