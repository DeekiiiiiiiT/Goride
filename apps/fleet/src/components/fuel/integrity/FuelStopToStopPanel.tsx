/**
 * Fuel Integrity → Stop-to-stop tab — week/vehicle tank + odometer gap detail.
 */
import { useEffect, useMemo, useState } from 'react';
import { BucketReconciliationView } from '../BucketReconciliationView';
import { KpiRowSkeleton, ListSkeleton } from '../../ui/LoadingSkeletons';
import type { FuelEntry, MileageAdjustment } from '../../../types/fuel';
import type { Trip, FinancialTransaction } from '../../../types/data';
import type { Vehicle } from '../../../types/vehicle';
import type { DateRange } from 'react-day-picker';
import { PhoneFixed, usePhoneFrame } from '../../phone/PhoneFrame';
import { MoneyPopup } from '../../money/moneyLook';
import { PhoneRows } from '../../trips/analytics/phoneAnalytics';
import { Car, ChevronDown } from 'lucide-react';

export type FuelStopToStopPanelProps = {
  vehicles: Vehicle[];
  fuelEntries: FuelEntry[];
  trips: Trip[];
  adjustments?: MileageAdjustment[];
  transactions?: FinancialTransaction[];
  dateRange: DateRange | undefined;
  periodLocked?: boolean;
  preferredVehicleId?: string | null;
  tripsLoading?: boolean;
  onRefresh?: () => void;
};

export function FuelStopToStopPanel({
  vehicles,
  fuelEntries,
  trips,
  adjustments = [],
  transactions = [],
  dateRange,
  periodLocked = false,
  preferredVehicleId = null,
  tripsLoading = false,
  onRefresh,
}: FuelStopToStopPanelProps) {
  const [vehicleId, setVehicleId] = useState<string>(() => {
    if (preferredVehicleId && vehicles.some((v) => v.id === preferredVehicleId)) {
      return preferredVehicleId;
    }
    return vehicles[0]?.id || '';
  });

  useEffect(() => {
    if (preferredVehicleId && vehicles.some((v) => v.id === preferredVehicleId)) {
      setVehicleId(preferredVehicleId);
      return;
    }
    if (!vehicles.some((v) => v.id === vehicleId)) {
      setVehicleId(vehicles[0]?.id || '');
    }
  }, [preferredVehicleId, vehicles, vehicleId]);

  const phone = usePhoneFrame() !== null;
  const [picking, setPicking] = useState(false);

  const vehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId) || null,
    [vehicles, vehicleId],
  );

  if (vehicles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-16 text-center shadow-sm">
        <p className="text-sm font-medium text-slate-800">No vehicles in scope for this week</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {phone ? (
        <PhoneFixed order={8}>
          <button
            type="button"
            className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-[#e2e8f0] bg-white px-4 text-left text-[15px] font-semibold text-slate-900"
            aria-haspopup="dialog"
            onClick={() => setPicking(true)}
          >
            <Car className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{[vehicle?.licensePlate, vehicle?.model].filter(Boolean).join(' · ') || 'Pick a car'}</span>
            <ChevronDown className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
          </button>
        </PhoneFixed>
      ) : null}
      <MoneyPopup open={picking} onOpenChange={setPicking} title="Pick a car">
        <PhoneRows
          label="Cars"
          empty=""
          rows={vehicles.map((v) => ({ id: v.id, title: v.licensePlate || 'No plate', sub: v.model, onOpen: () => { setVehicleId(v.id); setPicking(false); } }))}
        />
      </MoneyPopup>
      <div className="flex flex-col gap-3 rounded-xl max-md:hidden border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-medium text-slate-600">
          Vehicle
          <select
            className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            aria-label="Vehicle for stop-to-stop"
          >
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.licensePlate || v.id}
                {v.model ? ` · ${v.model}` : ''}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-slate-500 sm:max-w-md">
          Tank and odometer windows for the selected week. Charge Gap stays available when the
          panel reconciles and the week is open.
        </p>
      </div>

      {tripsLoading ? (
        // Trips still loading: placeholders where the tank/odometer windows go, not an empty view.
        <div className="space-y-3" aria-busy="true" aria-live="polite">
          <KpiRowSkeleton count={4} />
          <ListSkeleton rows={4} itemClassName="h-16" />
        </div>
      ) : vehicle ? (
        <BucketReconciliationView
          vehicle={vehicle}
          fuelEntries={fuelEntries}
          trips={trips}
          transactions={transactions}
          adjustments={adjustments}
          dateRange={dateRange}
          periodLocked={periodLocked}
          phonePage
          onRefresh={onRefresh}
        />
      ) : null}
    </div>
  );
}
