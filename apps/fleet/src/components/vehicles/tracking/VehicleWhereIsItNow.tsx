/** Vehicle page: loads "where is it now" for this vehicle and shows the card. No call when it has no tracker. */
import React from 'react';
import type { Vehicle } from '../../../types/vehicle';
import { WhereIsItNowCard } from './WhereIsItNowCard';
import { useTrackingNow } from './trackingNow';

export function VehicleWhereIsItNow({ vehicle, onAddTracker }: { vehicle: Vehicle; onAddTracker: () => void }) {
  const hasTracker = Boolean(vehicle.gpsTrackerId);
  const { answer, loading, error, reload } = useTrackingNow(hasTracker);
  const now = answer?.vehicles.find((v) => v.vehicleId === vehicle.id) ?? null;
  const title = [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' ') || vehicle.licensePlate || 'Vehicle';
  return (
    <WhereIsItNowCard
      plate={vehicle.licensePlate || vehicle.id}
      title={title}
      driverName={vehicle.currentDriverName ?? null}
      hasTracker={hasTracker}
      now={now}
      checkedAt={answer?.checkedAt ?? null}
      loading={loading}
      error={error}
      onRefresh={() => void reload()}
      onAddTracker={onAddTracker}
    />
  );
}
