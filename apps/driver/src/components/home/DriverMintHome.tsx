import React from 'react';
import { Car, ChevronRight, Mail } from 'lucide-react';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { DriverHomeDashboard } from './DriverHomeDashboard';
import { FleetStartTripLauncher } from './FleetStartTripLauncher';
import { useSavedInvites } from '../../hooks/useSavedProfileBits';
import type { VehicleCustodyStatus } from '../../hooks/useWeeklyCheckIn';
import { TollDisputesHomeCard } from '../tolls/TollDisputesPage';
import { HomeCarPanel } from './HomeCarPanel';

type Props = {
  onOpenFleetInvites?: () => void;
  /** Toll disputes (UI2): opens "Tolls to dispute". */
  onOpenTollDisputes?: () => void;
  custodyStatus?: VehicleCustodyStatus;
  /** False while the server hasn't answered (e.g. no signal): no car banner either way. */
  custodyKnown?: boolean;
  assignedVehicleId?: string | null;
  /** Opens My Vehicle (Home car panel). */
  onOpenVehicle?: () => void;
};

export function DriverMintHome({
  onOpenFleetInvites,
  onOpenTollDisputes,
  custodyStatus = 'none',
  custodyKnown = true,
  assignedVehicleId = null,
  onOpenVehicle,
}: Props) {
  const { activeRide } = useRideDispatchContext();
  const { isFleetDriver, profile } = useDriver();
  // Driver offline L5: the count comes from the saved invites list (the same copy Fleet invites shows).
  const invitesBlock = useSavedInvites(isFleetDriver);
  const pendingInviteCount = isFleetDriver ? invitesBlock.data?.invites.length ?? 0 : 0;
  const enRouteToPickup =
    activeRide?.status === 'driver_assigned' || activeRide?.status === 'driver_en_route_pickup';
  const tripFlowActive = Boolean(activeRide) || enRouteToPickup;

  // handed_over is handled by the forced Vehicle Handover modal — no empty tap confirm.
  const custodyLine =
    isFleetDriver && !tripFlowActive && custodyKnown
      ? custodyStatus === 'assigned'
        ? 'Car assigned · waiting for hand-over'
        : !assignedVehicleId || custodyStatus === 'none'
          ? 'No car assigned yet'
          : null
      : null;
  const custodyBanner = custodyLine ? (
    <div role="status" className="ck-glass mx-4 mt-2 flex min-h-12 items-center gap-3 px-3 py-2">
      <Car className="h-5 w-5 shrink-0 ck-gold" aria-hidden />
      <p className="text-sm font-medium ck-text">{custodyLine}</p>
    </div>
  ) : null;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {pendingInviteCount > 0 && !tripFlowActive && onOpenFleetInvites ? (
        <button
          type="button"
          onClick={onOpenFleetInvites}
          className="ck-glass mx-4 mt-2 flex min-h-14 items-center gap-3 px-3 py-2 text-left"
          style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 55%, transparent)' }}
        >
          <Mail className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
          <span className="min-w-0 flex-1 text-sm font-semibold ck-text">
            {pendingInviteCount === 1
              ? '1 fleet invite waiting'
              : `${pendingInviteCount} fleet invites waiting`}
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
        </button>
      ) : null}
      {custodyBanner}
      {isFleetDriver && !tripFlowActive && onOpenTollDisputes ? <TollDisputesHomeCard onOpen={onOpenTollDisputes} /> : null}
      <DriverHomeDashboard
        tripFlowActive={tripFlowActive}
        carSlot={isFleetDriver && !tripFlowActive ? <HomeCarPanel onOpen={onOpenVehicle} /> : null}
        startTripSlot={
          isFleetDriver && !tripFlowActive && profile?.manualStartTripEnabled !== false ? (
            <FleetStartTripLauncher />
          ) : null
        }
      />
    </div>
  );
}
