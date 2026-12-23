import { formatInFleetTz } from '../../../utils/timezoneDisplay';
import { formatJMD } from '../../../utils/formatJMD';
import { Download } from 'lucide-react';
import { BarIcon, NotOnPhone, OnPhone, PhoneActions, PhoneHelp } from '../../phone/PhoneFrame';
import { PhoneRows } from './phoneAnalytics';
import { btn } from '../../money/moneyLook';
import { ListSkeleton, PlainTableSkeletonRows } from '../../ui/LoadingSkeletons';

const LABELS: Record<string, string> = {
  zero_fare: 'Zero fare',
  zero_km: 'Zero km',
  zero_distance: 'Zero km',
  speed_high: 'Too fast',
  speed_low: 'Too slow',
  fare_outlier: 'High fare',
  long_distance: 'Very long',
  long_duration: 'Long duration',
  speed: 'Speed',
  fare_per_km: 'Fare/km',
  amount_floor: 'High fare',
  amount_p99: 'Outlier',
  missing_time: 'Time missing',
  missing_vehicle: 'No vehicle',
  gps_equal: 'Same pin',
  gps_vs_median: 'Distance outlier',
  duplicate: 'Duplicate',
};

export function TripAnalyticsTable({
  trips,
  total,
  page,
  pageSize,
  loading,
  onPage,
  onOpen,
  onExport,
  exporting,
}: {
  trips: Record<string, unknown>[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  onPage: (page: number) => void;
  onOpen: (trip: Record<string, unknown>) => void;
  onExport: () => void;
  exporting: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="space-y-3">
      <PhoneActions><BarIcon label={exporting ? 'Exporting…' : 'Export'} icon={Download} disabled={exporting} onClick={onExport} /></PhoneActions>
      <PhoneHelp text="Export gives you up to 10,000 of the trips that match your filters." />
      <NotOnPhone>
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-slate-900 max-md:sr-only">Trips</h3>
        <button type="button" className="min-h-11 max-md:min-h-12 rounded-lg bg-slate-900 px-3 text-sm text-white" disabled={exporting} onClick={onExport}>
          {exporting ? 'Exporting…' : 'Export'}
        </button>
      </div>
      <p className="text-sm text-slate-500">
        {loading && trips.length === 0 ? (
          <span aria-hidden className="inline-block h-4 w-12 animate-pulse rounded-md bg-accent align-middle" />
        ) : (
          total.toLocaleString()
        )}{' '}
        trips match these filters. Export includes up to 10,000.
      </p>
      </NotOnPhone>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>
              <th className="p-3">Time</th><th>Driver</th><th>Route</th><th>km</th><th>min</th><th>Fare</th><th>Payment</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && trips.length === 0 ? <PlainTableSkeletonRows rows={8} colSpan={8} /> : null}
            {trips.map((trip) => (
              <tr key={String(trip.id)} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => onOpen(trip)}>
                <td className="p-3">{timeLabel(trip)}</td>
                <td>{String(trip.driverName || trip.driverId || '—')}</td>
                <td>{routeLabel(trip)}</td>
                <td>{trip.distance == null ? '—' : Number(trip.distance).toFixed(1)}</td>
                <td>{trip.duration == null ? '—' : Math.round(Number(trip.duration))}</td>
                <td>{trip.amount == null ? '—' : formatJMD(Number(trip.amount), 2)}</td>
                <td>{String(trip.paymentMethod || '—')}</td>
                <td>
                  {String(trip.status || '—')}
                  {trip.cancelActor ? ` · ${String(trip.cancelActor)}` : ''}
                  <Flags flags={trip.anomalyFlags} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 md:hidden">
        {loading && trips.length === 0 ? <ListSkeleton rows={5} itemClassName="h-20" /> : null}
        {loading && trips.length === 0 ? null : (
          <PhoneRows
            label="Trips"
            empty="No trips match these filters."
            rows={trips.map((trip) => {
              const flags = Array.isArray(trip.anomalyFlags) ? trip.anomalyFlags.map(String) : [];
              const route = [trip.pickupArea || trip.pickupAddress, trip.dropoffArea || trip.dropoffAddress].filter(Boolean).join(' → ');
              return {
                id: String(trip.id),
                title: String(trip.driverName || 'Driver not known'),
                sub: [timeLabel(trip), route].filter(Boolean).join(' · '),
                value: trip.amount == null ? '—' : formatJMD(Number(trip.amount), 2),
                valueSub: String(trip.status || ''),
                chip: flags.length ? { text: flags.map(flagLabel).join(' · '), tone: 'warn' as const } : undefined,
                onOpen: () => onOpen(trip),
              };
            })}
          />
        )}
      </div>
      {!loading && trips.length === 0 ? <p className="text-sm text-slate-500 max-md:hidden">No trips match these filters.</p> : null}
      <OnPhone>
        {pages > 1 ? (
          <div className="flex items-center justify-between gap-3 pt-1">
            <button type="button" className={btn.secondary} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
            <span className="text-[14px] text-slate-600">Page {page} of {pages}</span>
            <button type="button" className={btn.secondary} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
          </div>
        ) : null}
      </OnPhone>
      <div className="flex items-center gap-2 max-md:hidden">
        <button type="button" className="min-h-11 max-md:min-h-12 rounded-lg bg-slate-100 px-3" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="text-sm">Page {page} of {pages}</span>
        <button type="button" className="min-h-11 max-md:min-h-12 rounded-lg bg-slate-100 px-3" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </section>
  );
}

function timeLabel(trip: Record<string, unknown>): string {
  const raw = trip.requestTime || trip.date;
  if (!raw) return '—';
  return formatInFleetTz(String(raw), 'America/Jamaica', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function routeLabel(trip: Record<string, unknown>): string {
  const from = trip.pickupArea || trip.pickupAddress || '—';
  const to = trip.dropoffArea || trip.dropoffAddress || '—';
  return `${from} → ${to}`;
}

const flagLabel = (flag: string) => LABELS[flag] || flag.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function Flags({ flags }: { flags: unknown }) {
  const list = Array.isArray(flags) ? flags.map(String) : [];
  if (!list.length) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {list.map((flag) => <span key={flag} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{flagLabel(flag)}</span>)}
    </span>
  );
}
