// Section 05 (Stitch P2 my_vehicle_vehicle_status_panel): My Vehicle in the Cockpit look.
import React, { useState } from 'react';
import { AlertTriangle, Car, Check, ChevronRight, ClipboardCheck, Clock, Smartphone, Wrench } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { api } from '../../services/api';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { useDriverInventoryPhase3Enabled } from '../../hooks/useDriverInventoryPhase3';
import { CockpitEmpty, Skeleton } from '../cockpit/CockpitState';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { ReportProblemSheet } from '../car-kit/service/ReportProblemSheet';

/** P1.2: where the hand-over stands on this phone. */
export type HandoverRowState = 'due' | 'draft' | 'waiting' | 'review' | null;

function HandoverRow({ state, onOpen }: { state: HandoverRowState; onOpen?: () => void }) {
  if (!state) return null;
  const chip =
    state === 'review' ? (
      <Chip tone="mint" icon={Check}>Sent — your fleet will check it</Chip>
    ) : state === 'waiting' ? (
      <Chip tone="gold" icon={Clock}>Waiting to send</Chip>
    ) : state === 'draft' ? (
      <Chip tone="mint" icon={Smartphone}>Saved on this phone</Chip>
    ) : (
      <Chip tone="danger">Due now</Chip>
    );
  return (
    <section className="ck-glass rounded-3xl p-5" aria-label="Vehicle hand-over">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ck-chip-active-bg)]">
          <ClipboardCheck className="h-6 w-6 ck-accent" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold ck-text">Vehicle hand-over</p>
          <div className="mt-1.5">{chip}</div>
        </div>
      </div>
      {state !== 'waiting' && state !== 'review' && onOpen ? (
        <button type="button" onClick={onOpen} className="ck-btn ck-btn-primary mt-4 w-full">
          {state === 'draft' ? 'Continue hand-over' : 'Start hand-over'}
        </button>
      ) : null}
    </section>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3">
      <p className="text-[13px] ck-muted">{label}</p>
      <p className="mt-1 truncate text-[17px] font-medium ck-text ck-num">{value}</p>
    </div>
  );
}

export function MyVehicle({
  onOpenCarKit,
  handoverState = null,
  onOpenHandover,
}: {
  onOpenCarKit?: () => void;
  handoverState?: HandoverRowState;
  onOpenHandover?: () => void;
}) {
  const carKitEnabled = useDriverInventoryPhase3Enabled();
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
        <span className="flex-1 text-[17px] font-medium ck-text">My car kit</span>
        <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
      </button>
    ) : null;
  const vehicleId = vehicle?.id ? String(vehicle.id) : null;
  const reportButton =
    carKitEnabled && vehicleId ? (
      <button type="button" onClick={() => setReportOpen(true)} className="ck-btn ck-btn-secondary w-full gap-2">
        <AlertTriangle className="h-5 w-5 ck-gold" aria-hidden />
        Report a car problem
      </button>
    ) : null;

  return (
    <div className="w-full min-w-0 space-y-5 pb-8">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h1 className="ck-head text-[30px] font-bold leading-tight ck-text">My Vehicle</h1>
        {vehicle ? (
          <Chip tone="mint" icon={Check}>
            Assigned
          </Chip>
        ) : null}
      </div>
      <HandoverRow state={handoverState} onOpen={onOpenHandover} />

      <SavedCopyNote blocks={[block]} />
      {loading ? (
        <div className="ck-glass space-y-4 rounded-3xl p-5" role="status" aria-label="Loading">
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-7 w-2/3" />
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
          <section className="ck-glass rounded-3xl p-5" aria-label="Assigned vehicle">
            <div className="flex h-40 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
              {vehicle.image ? (
                <img src={String(vehicle.image)} alt="" className="h-full w-full object-cover" />
              ) : (
                <Car className="h-14 w-14 ck-accent" strokeWidth={1.75} aria-hidden />
              )}
            </div>
            <div className="mt-4 flex items-start justify-between gap-3">
              <p className="ck-head min-w-0 text-[24px] font-bold leading-tight ck-text">{title}</p>
              {plate ? (
                <span className="shrink-0 rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-3 py-1.5 text-[15px] font-medium ck-text">
                  {plate}
                </span>
              ) : null}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Tile label="Colour" value={color} />
              <Tile label="Odometer" value={odometer} />
            </div>
            <div
              className="mt-5 h-px w-full"
              style={{ background: 'linear-gradient(90deg, transparent, var(--ck-mint), transparent)' }}
              aria-hidden
            />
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
    </div>
  );
}
