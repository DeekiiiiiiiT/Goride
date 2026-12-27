import React from 'react';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { DriverHomeDashboard } from './DriverHomeDashboard';
import { FleetStartTripLauncher } from './FleetStartTripLauncher';
import { HomeBalances } from './HomeBalances';
import { PayFleetBubble } from './PayFleetBubble';

/** Home. Every alert (no car, tolls to dispute, invites, passenger trips off) is in the bell. */
export function DriverMintHome({ onPayFleet }: { onPayFleet: () => void }) {
  const { activeRide } = useRideDispatchContext();
  const { isFleetDriver, profile } = useDriver();
  const tripFlowActive = Boolean(activeRide);
  const fleetHome = isFleetDriver && !tripFlowActive;
  return (
    <DriverHomeDashboard
      tripFlowActive={tripFlowActive}
      balancesSlot={fleetHome ? <HomeBalances /> : null}
      startTripSlot={fleetHome && profile?.manualStartTripEnabled !== false ? <FleetStartTripLauncher /> : null}
      bubble={fleetHome ? <PayFleetBubble onPay={onPayFleet} /> : null}
    />
  );
}
