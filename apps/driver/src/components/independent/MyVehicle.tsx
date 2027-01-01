// Section 05 (Stitch P2 my_vehicle_vehicle_status_panel): My Vehicle in the Cockpit look.
import { useFleetPlan } from '../../hooks/useFleetPlan';
import React, { useState } from 'react';
import { AlertTriangle, Car, Check, ChevronRight, Wrench } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { api } from '../../services/api';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { useDriverInventoryPhase3Enabled } from '../../hooks/useDriverInventoryPhase3';
import { CockpitEmpty, Skeleton } from '../cockpit/CockpitState';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { Screen } from '../frame/Screen';
import { ReportProblemSheet } from '../car-kit/service/ReportProblemSheet';

/** P1.2: where the hand-over stands on this phone (shown in the bell). */
export type HandoverRowState = 'due' | 'draft' | 'waiting' | 'review' | null;

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3">
      <p className="text-[13px] ck-muted">{label}</p>
      <p className="mt-1 truncate text-[17px] font-medium ck-text ck-num">{value}</p>
    </div>
  );
}

export function MyVehicle({ onOpenCarKit }: { onOpenCarKit?: () => void }) {
  const plan = useFleetPlan();
  const kitSwitch = useDriverInventoryPhase3Enabled();
  const carKitEnabled = kitSwitch && (plan.has('driver_car_kit') || plan.has('maintenance'));
  const { user } = useAuth();
  const { driverRecord } = useCurrentDriver();
  const [reportOpen, setReportOpen] = useState(false);
  // Driver offline L3 (G2-08): the car and its mileage each have a saved copy on this phone.
  const { vehicle, loading, known, block } = useDriverProfileExtras(driverRecord, user);
  const vid = String(vehicle?.id || vehicle?.licensePlate || '');
  const mileage = useSavedBlock<number | null>({
    screen: 'vehicle-mileage',
    params: { vehicle: vid },
    org: useSavedBlockOrg(),
    maxAgeMs: 30 * DAYS,
    enabled: Boolean(vid),
    fetcher: async () => {
      const current = await api.getOdometerCurrent(vid);
      return current?.km > 0 ? Number(current.km) : null;
    },
  });
  const ledgerKm = mileage.data ?? null;

  const title = vehicle
    ? `${vehicle.make ?? ''} ${vehicle.model ?? ''} ${vehicle.year ?? ''}`.replace(/\s+/g, ' ').trim() || 'Assigned vehicle'
    : null;
  const plate = (vehicle?.licensePlate as string | undefined) || (vehicle?.plateNumber as string | undefined) || '';
  const color = (vehicle?.color as string | undefined) || '—';
  const km =
    ledgerKm ??
    (vehicle?.odometer != null
      ? Number(vehicle.odometer)
      : vehicle?.currentOdometer != null
        ? Number(vehicle.currentOdometer)
        : vehicle?.metrics && typeof vehicle.metrics === 'object' && (vehicle.metrics as any).odometer != null
          ? Number((vehicle.metrics as any).odometer)
          : null);
  const kmKnown = km != null && Number.isFinite(km) ? km : null;
  const odometer = kmKnown != null ? `${kmKnown.toLocaleString()} km` : '—';

  const carKitRow =
    onOpenCarKit && carKitEnabled ? (
      <button
        type="button"
        onClick={onOpenCarKit}
        className="ck-glass flex min-h-[64px] w-full items-center gap-4 rounded-3xl px-5 text-left"
      >
        <Wrench className="h-6 w-6 shrink-0 ck-accent" aria-hidden />
        <span className="flex-1 text-[17px] font-medium ck-text">{plan.has('driver_car_kit') ? 'My car kit' : 'Car service'}</span>
        <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
      </button>
    ) : null;
  const vehicleId = vehicle?.id ? String(vehicle.id) : null;
  const reportButton =
    carKitEnabled && vehicleId && plan.on('inspections') ? (
      <button type="button" onClick={() => setReportOpen(true)} className="ck-btn ck-btn-secondary w-full gap-2">
        <AlertTriangle className="h-5 w-5 ck-gold" aria-hidden />
        Report a car problem
      </button>
    ) : null;

  return (
    <Screen title="My Vehicle" bodyClassName="gap-3">
      {/* With no car on this phone the page still has the car kit row: the words go to the bell. */}
      <SavedCopyNote blocks={[block]} bellOnly={Boolean(carKitRow)} />
      {loading ? (
        <div className="ck-glass space-y-4 rounded-3xl p-5" role="status" aria-label="Loading">
          <div className="flex items-center gap-4">
            <Skeleton className="h-20 w-24 rounded-2xl" />
            <Skeleton className="h-7 w-40" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        </div>
      ) : !known ? (
        carKitRow
      ) : !vehicle ? (
        <>
          <CockpitEmpty title="No vehicle on file" icon={Car} />
          {carKitRow}
        </>
      ) : (
        <>
          <section className="ck-glass rounded-3xl p-4" aria-label="Assigned vehicle">
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
                {vehicle.image ? (
                  <img src={String(vehicle.image)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Car className="h-10 w-10 ck-accent" strokeWidth={1.75} aria-hidden />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="ck-head text-[20px] font-bold leading-tight ck-text">{title}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {plate ? (
                    <span className="rounded-lg border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-2.5 py-1 text-[14px] font-medium ck-text">{plate}</span>
                  ) : null}
                  <Chip tone="mint" icon={Check}>
                    Assigned
                  </Chip>
                </div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Tile label="Colour" value={color} />
              <Tile label="Odometer" value={odometer} />
            </div>
          </section>
          {carKitRow}
          {reportButton}
        </>
      )}
      {reportOpen && vehicleId ? (
        <ReportProblemSheet
          plate={plate || vehicleId}
          vehicleId={vehicleId}
          odometer={kmKnown}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
    </Screen>
  );
}
