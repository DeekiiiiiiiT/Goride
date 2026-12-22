import React from 'react';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { DriverHomeDashboard } from './DriverHomeDashboard';
import { FleetStartTripLauncher } from './FleetStartTripLauncher';
import { HomeCarPanel } from './HomeCarPanel';

/** Home. Every alert (no car, tolls to dispute, invites, passenger trips off) is in the bell. */
export function DriverMintHome({
  onOpenVehicle,
}: {
  /** Opens My Vehicle (Home car panel). */
  onOpenVehicle?: () => void;
}) {
  const { activeRide } = useRideDispatchContext();
  const { isFleetDriver, profile } = useDriver();
  const tripFlowActive = Boolean(activeRide);
  const fleetHome = isFleetDriver && !tripFlowActive;
  return (
    <DriverHomeDashboard
      tripFlowActive={tripFlowActive}
      carSlot={fleetHome ? <HomeCarPanel onOpen={onOpenVehicle} /> : null}
      startTripSlot={fleetHome && profile?.manualStartTripEnabled !== false ? <FleetStartTripLauncher /> : null}
    />
  );
}
