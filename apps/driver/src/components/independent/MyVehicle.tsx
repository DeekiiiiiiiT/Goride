import React, { useEffect, useState } from 'react';
import { Car, ClipboardCheck, Clock, Smartphone } from 'lucide-react';
import { cn } from '@roam/ui';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { api } from '../../services/api';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { SavedCopyNote } from '../offline/SavedCopyNote';

const cardClass =
  'rounded-2xl border border-slate-200 bg-white shadow-[0_4px_20px_rgba(0,0,0,0.05)] dark:border-slate-700 dark:bg-slate-900';

import { useDriverInventoryPhase3Enabled } from '../../hooks/useDriverInventoryPhase3';

/** P1.2 (Stitch my_vehicle_new_vehicle_hand_over_row): where the hand-over stands on this phone. */
export type HandoverRowState = 'due' | 'draft' | 'waiting' | 'review' | null;

function HandoverRow({ state, onOpen }: { state: HandoverRowState; onOpen?: () => void }) {
  if (!state) return null;
  const chip =
    state === 'review' ? (
      <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-emerald-600/60 px-2.5 text-xs font-semibold text-emerald-700 dark:border-emerald-400/60 dark:text-emerald-300">
        Sent — your fleet will check it
      </span>
    ) : state === 'waiting' ? (
      <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        <Clock className="h-3.5 w-3.5" aria-hidden /> Waiting to send
      </span>
    ) : state === 'draft' ? (
      <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
        <Smartphone className="h-3.5 w-3.5" aria-hidden /> Saved on this phone
      </span>
    ) : (
      <span className="inline-flex min-h-[28px] items-center rounded-full bg-red-50 px-2.5 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-200">
        Due now
      </span>
    );
  return (
    <div className={cn(cardClass, 'p-5')}>
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950/50">
          <ClipboardCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900 dark:text-white">Vehicle hand-over</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">Photo, odometer and kit check</p>
          <div className="mt-2">{chip}</div>
        </div>
      </div>
      {state !== 'waiting' && state !== 'review' && onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="mt-4 min-h-[48px] w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white"
        >
          {state === 'draft' ? 'Continue hand-over' : 'Start hand-over'}
        </button>
      ) : null}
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
    ? `${vehicle.year ?? ''} ${vehicle.make ?? ''} ${vehicle.model ?? ''}`.trim() || 'Assigned vehicle'
    : null;
  const plate =
    (vehicle?.licensePlate as string | undefined) ||
    (vehicle?.plateNumber as string | undefined) ||
    '—';
  const color = (vehicle?.color as string | undefined) || '—';
  const odometer =
    ledgerKm != null
      ? ledgerKm.toLocaleString()
      : vehicle?.odometer != null
        ? Number(vehicle.odometer).toLocaleString()
        : vehicle?.currentOdometer != null
          ? Number(vehicle.currentOdometer).toLocaleString()
          : vehicle?.metrics && typeof vehicle.metrics === 'object' && (vehicle.metrics as any).odometer != null
            ? Number((vehicle.metrics as any).odometer).toLocaleString()
            : null;

  const carKitButton =
    onOpenCarKit && carKitEnabled ? (
      <button
        type="button"
        onClick={onOpenCarKit}
        className="mt-4 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"
      >
        My car kit
      </button>
    ) : null;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">My Vehicle</h1>
      <HandoverRow state={handoverState} onOpen={onOpenHandover} />

      <SavedCopyNote blocks={[block]} />
      {loading ? (
        <div className={cn(cardClass, 'p-8 text-center text-sm text-slate-500 dark:text-slate-400')}>
          Loading vehicle…
        </div>
      ) : !known ? (
        carKitButton ? <div className={cn(cardClass, 'p-5')}>{carKitButton}</div> : null
      ) : !vehicle ? (
        <div className={cn(cardClass, 'p-8 text-center')}>
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
            <Car className="h-8 w-8 text-slate-400 dark:text-slate-500" />
          </div>
          <h3 className="mb-2 text-lg font-semibold text-slate-900 dark:text-white">No vehicle on file</h3>
          <p className="mx-auto max-w-xs text-sm text-slate-600 dark:text-slate-400">
            When a vehicle is assigned to your account, it will show up here.
          </p>
          {carKitButton}
        </div>
      ) : (
        <div className={cn(cardClass, 'p-5')}>
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-emerald-100 dark:bg-emerald-950/50">
              {vehicle.image ? (
                <img src={String(vehicle.image)} alt="" className="h-full w-full object-cover" />
              ) : (
                <Car className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{plate}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/80">
              <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">Color</p>
              <p className="text-sm font-medium text-slate-900 dark:text-white">{color}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/80">
              <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">Mileage</p>
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                {odometer != null ? `${odometer} km` : '—'}
              </p>
            </div>
          </div>
          {carKitButton}
        </div>
      )}
    </div>
  );
}
