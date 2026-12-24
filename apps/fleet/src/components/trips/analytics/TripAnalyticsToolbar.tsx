import type { TripAnalyticsState, HeatMeasure } from './tripAnalyticsModel';
import { DatesPeriodButton } from '../../reports/PeriodButton';
import { PhoneFilters } from '../../phone/PhoneStats';
import { OnPhone, PhoneFixed } from '../../phone/PhoneFrame';
import { DOW_LABELS } from './tripAnalyticsModel';
import { PhoneChoice } from './phoneAnalytics';


type Option = { id: string; label: string };

export function TripAnalyticsToolbar({
  state,
  drivers,
  vehicles,
  zones,
  onChange,
  showMeasure = false,
}: {
  state: TripAnalyticsState;
  drivers: Option[];
  vehicles: Option[];
  zones: string[];
  onChange: (next: TripAnalyticsState) => void;
  /** Phone: the Hours part also picks what its grid counts. */
  showMeasure?: boolean;
}) {
  const set = (patch: Partial<TripAnalyticsState>) => onChange({ ...state, ...patch });
  const picked = state.hour != null || state.dow != null;
  const filtersOn = picked || (showMeasure && state.measure !== 'completed') || Boolean(state.platforms.length || state.driverId || state.vehicleId || state.status || state.payment || state.zone || state.tripType);
  return (
    <PhoneFixed>
    <div className="sticky max-md:static max-md:border-0 max-md:!bg-transparent max-md:p-0 max-md:shadow-none top-0 z-20 max-md:space-y-1 space-y-3 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
      <div className="flex flex-wrap items-center gap-2">
        <DatesPeriodButton
          start={state.from}
          end={state.to}
          testId="trip-analytics-period"
          onDates={(from, to) => set({ preset: 'custom', from, to })}
        />
        <label className="ml-auto max-md:hidden flex min-h-11 items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={state.compare}
            onChange={(e) => set({ compare: e.target.checked })}
          />
          Compare to previous period
        </label>
      </div>
      <OnPhone>
        <PhoneFilters
          active={filtersOn}
          onClear={() => set({ platforms: [], driverId: '', vehicleId: '', status: '', payment: '', zone: '', tripType: '', hour: null, dow: null, measure: 'completed' })}
        >
          <div className="pan-fields">
          {showMeasure ? (
            <div className="space-y-2">
              <p className="text-[15px] font-semibold text-slate-900">Show in the grid</p>
              <PhoneChoice label="Show in the grid" value={state.measure} onChange={(measure) => set({ measure })} columns={2} items={(['completed', 'cancelled', 'surge_share', 'fare_per_km'] as HeatMeasure[]).map((id) => ({ id, label: measureLabel(id) }))} />
            </div>
          ) : null}
          {picked ? (
            <button type="button" className="min-h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-left text-[15px] font-semibold text-slate-900" onClick={() => set({ hour: null, dow: null })}>
              {[state.dow != null ? DOW_LABELS[state.dow - 1] : '', state.hour != null ? `${state.hour}:00` : ''].filter(Boolean).join(' ')} only · Show all times
            </button>
          ) : null}
          <label className="flex min-h-12 items-center gap-3 text-base text-slate-800">
            <input type="checkbox" className="h-5 w-5" checked={state.compare} onChange={(e) => set({ compare: e.target.checked })} />
            Compare to previous period
          </label>
          <FilterFields state={state} drivers={drivers} vehicles={vehicles} zones={zones} set={set} />
          </div>
        </PhoneFilters>
      </OnPhone>
      <div className="hidden md:block">
        <FilterFields state={state} drivers={drivers} vehicles={vehicles} zones={zones} set={set} />
      </div>
      {(state.hour != null || state.dow != null) ? (
        <button
          type="button"
          className="min-h-11 rounded-full bg-indigo-50 px-3 text-sm text-indigo-800 max-md:hidden"
          onClick={() => set({ hour: null, dow: null })}
        >
          {state.dow != null ? `Day ${state.dow}` : ''}{state.hour != null ? ` Hour ${state.hour}:00` : ''} ×
        </button>
      ) : null}
    </div>
    </PhoneFixed>
  );
}

export function measureLabel(measure: HeatMeasure): string {
  if (measure === 'cancelled') return 'Cancellations';
  if (measure === 'surge_share') return 'Surge share';
  if (measure === 'fare_per_km') return 'Fare per km';
  return 'Trips';
}

function FilterFields({
  state,
  drivers,
  vehicles,
  zones,
  set,
}: {
  state: TripAnalyticsState;
  drivers: Option[];
  vehicles: Option[];
  zones: string[];
  set: (patch: Partial<TripAnalyticsState>) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:gap-2 md:grid-cols-4 xl:grid-cols-7">
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.platforms[0] || ''} onChange={(e) => set({ platforms: e.target.value ? [e.target.value] : [] })}>
        <option value="">All platforms</option>
        <option>Uber</option>
        <option>InDrive</option>
        <option>Roam</option>
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.driverId} onChange={(e) => set({ driverId: e.target.value })}>
        <option value="">All drivers</option>
        {drivers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.vehicleId} onChange={(e) => set({ vehicleId: e.target.value })}>
        <option value="">All vehicles</option>
        {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.status} onChange={(e) => set({ status: e.target.value })}>
        <option value="">All statuses</option>
        <option value="completed">Completed</option>
        <option value="cancelled">Cancelled</option>
        <option value="in_progress">In progress</option>
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.payment} onChange={(e) => set({ payment: e.target.value })}>
        <option value="">All payments</option>
        <option value="cash">Cash</option>
        <option value="digital">Digital</option>
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.zone} onChange={(e) => set({ zone: e.target.value })}>
        <option value="">All zones</option>
        {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
      </select>
      <select className="min-h-11 min-w-0 max-md:min-h-12 rounded-lg border px-2 text-sm" value={state.tripType} onChange={(e) => set({ tripType: e.target.value })}>
        <option value="">Platform and manual</option>
        <option value="platform">Platform</option>
        <option value="manual">Manual</option>
      </select>
    </div>
  );
}
