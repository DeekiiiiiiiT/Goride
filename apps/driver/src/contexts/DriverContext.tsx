import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '../utils/supabase/client';
import { loadIdentity, saveIdentity, type SavedAuthUser } from '../services/offline/savedIdentity';
import { useSignalStatus } from '../services/offline/signal';
import { ROAM_RECONNECTED_EVENT } from '../utils/networkReconnect';

export type DriverMode = 'fleet' | 'independent';

export interface DriverProfile {
  id: string;
  userId: string;
  mode: DriverMode;
  fleetId?: string;
  fleetName?: string;
  fleetJoinedAt?: string;
  vehicleOwnership?: 'owned' | 'rented' | 'financed' | 'leased';
  insuranceProvider?: string;
  businessLicenseNumber?: string;
  status: 'active' | 'pending' | 'suspended' | 'deactivated';
  onboardingComplete: boolean;
  /** Google extended signup progress (`g_phone`, `g_archetype`) or null when complete / legacy. */
  onboardingStep?: string | null;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: 'male' | 'female' | 'other' | null;
  phone?: string;
  profilePhotoUrl?: string;
  /** Temporary Start Trip bridge — default true for fleet. */
  manualStartTripEnabled?: boolean;
  /** Staged rideshare dispatch for fleet drivers when independent_only_matching is on. */
  dispatchPilot?: boolean;
}

export interface FleetInfo {
  id: string;
  name: string;
  logoUrl?: string;
}

export interface DriverPermissions {
  canAccessEquipment: boolean;
  canAccessFuelCard: boolean;
  canAccessReimbursements: boolean;
  canAccessWeeklyCheckin: boolean;
  canAccessTaxCenter: boolean;
  canAccessInsurance: boolean;
  canAccessVehicleManagement: boolean;
}

interface DriverContextType {
  profile: DriverProfile | null;
  mode: DriverMode;
  isFleetDriver: boolean;
  isIndependentDriver: boolean;
  /** False for non-pilot fleet drivers under independent-only matching. */
  canGoOnlineForDispatch: boolean;
  fleet: FleetInfo | null;
  permissions: DriverPermissions;
  /** True only while there is no saved profile and the server has not answered yet. */
  loading: boolean;
  /**
   * P0.3: no saved profile on this phone and the server could not be reached. Never treated as
   * "new driver" (plan 4.2 step 5/6).
   */
  needsSignal: boolean;
  /** The phone has no saved profile for this driver (checked), and none has come from the server yet. */
  noSavedCopy: boolean;
  /** When the profile was last read from the server (for "Last updated …"), or null. */
  profileUpdatedAt: number | null;
  refreshProfile: () => Promise<void>;
}

const defaultPermissions: DriverPermissions = {
  canAccessEquipment: false,
  canAccessFuelCard: false,
  canAccessReimbursements: false,
  canAccessWeeklyCheckin: false,
  canAccessTaxCenter: false,
  canAccessInsurance: false,
  canAccessVehicleManagement: false,
};

const DriverContext = createContext<DriverContextType>({
  profile: null,
  mode: 'independent',
  isFleetDriver: false,
  isIndependentDriver: true,
  canGoOnlineForDispatch: true,
  fleet: null,
  permissions: defaultPermissions,
  loading: true,
  needsSignal: false,
  noSavedCopy: false,
  profileUpdatedAt: null,
  refreshProfile: async () => {},
});

export const DriverProvider = ({ children }: { children: React.ReactNode }) => {
  const { user, session } = useAuth();
  const signal = useSignalStatus();
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [fleet, setFleet] = useState<FleetInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSignal, setNeedsSignal] = useState(false);
  const [profileUpdatedAt, setProfileUpdatedAt] = useState<number | null>(null);
  const [copyCheckedFor, setCopyCheckedFor] = useState<string | null>(null);
  /** The saved copy (or a server answer) is on screen for this driver. */
  const hasCopyFor = useRef<string | null>(null);
  const userId = user?.id ?? null;
  /** Only a session the server accepted may read the profile: an anonymous read finds no row. */
  const verified = Boolean(session?.user && userId && session.user.id === userId);

  // 1. The saved copy first (plan 4.2 step 1): no server wait in front of the shell.
  useEffect(() => {
    let cancelled = false;
    hasCopyFor.current = null;
    setNeedsSignal(false);
    setProfile(null);
    setFleet(null);
    setProfileUpdatedAt(null);
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadIdentity<DriverProfile, FleetInfo>(userId).then((saved) => {
      if (cancelled) return;
      setCopyCheckedFor(userId);
      if (hasCopyFor.current === userId) return;
      if (saved?.data.profile) {
        hasCopyFor.current = userId;
        setProfile(saved.data.profile);
        setFleet(saved.data.fleet);
        setProfileUpdatedAt(saved.updatedAt);
        setNeedsSignal(false);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // 2. Refresh from the server in the background once the session is accepted.
  const fetchProfile = useCallback(async () => {
    if (!user || !verified) return;
    const owner = user.id;
    try {
      const { data, error } = await supabase
        .from('driver_profiles')
        .select('*')
        .eq('user_id', owner)
        .single();

      if (error && error.code !== 'PGRST116') {
        // Cannot read: keep whatever is on screen (plan 4.2 step 3).
        console.error('Error fetching driver profile:', error);
        if (hasCopyFor.current !== owner) setNeedsSignal(true);
        return;
      }

      if (!data) {
        // A real, successful "no profile": only now is this a new driver (step 5).
        hasCopyFor.current = owner;
        setProfile(null);
        setFleet(null);
        setNeedsSignal(false);
        return;
      }

      const next: DriverProfile = {
        id: data.id,
        userId: data.user_id,
        mode: data.mode as DriverMode,
        fleetId: data.fleet_id,
        fleetJoinedAt: data.fleet_joined_at,
        vehicleOwnership: data.vehicle_ownership,
        insuranceProvider: data.insurance_provider,
        businessLicenseNumber: data.business_license_number,
        status: data.status,
        onboardingComplete: data.onboarding_complete,
        onboardingStep: data.onboarding_step ?? null,
        displayName: data.display_name,
        firstName: data.first_name ?? undefined,
        lastName: data.last_name ?? undefined,
        dateOfBirth: data.date_of_birth ?? undefined,
        gender: (data.gender as DriverProfile['gender']) ?? undefined,
        phone: data.phone,
        profilePhotoUrl: data.profile_photo_url,
        manualStartTripEnabled: data.manual_start_trip_enabled !== false,
        dispatchPilot: data.dispatch_pilot === true,
      };

      let nextFleet: FleetInfo | null = null;
      let fleetRead = true;
      if (data.fleet_id) {
        const { data: fleetData, error: fleetError } = await supabase
          .from('organizations')
          .select('id, name')
          .eq('id', data.fleet_id)
          .single();
        if (fleetData) nextFleet = { id: fleetData.id, name: fleetData.name };
        else if (fleetError && fleetError.code !== 'PGRST116') fleetRead = false;
      }

      hasCopyFor.current = owner;
      setProfile(next);
      // A failed fleet read keeps the fleet name already on screen instead of blanking it.
      if (fleetRead) setFleet(nextFleet);
      setNeedsSignal(false);
      const now = Date.now();
      setProfileUpdatedAt(now);
      if (fleetRead) {
        void saveIdentity(owner, { user: user as unknown as SavedAuthUser, profile: next, fleet: nextFleet }, now).catch(
          () => undefined,
        );
      }
    } catch (error) {
      console.error('Error in fetchProfile:', error);
      if (hasCopyFor.current !== owner) setNeedsSignal(true);
    } finally {
      if (hasCopyFor.current === owner) setLoading(false);
    }
  }, [user, verified]);

  useEffect(() => {
    if (verified) void fetchProfile();
  }, [verified, userId, fetchProfile]);

  // No saved copy and no way to reach the server: say so instead of a spinner or setup (step 6).
  useEffect(() => {
    if (!userId || hasCopyFor.current === userId) return;
    if (signal === 'offline') setNeedsSignal(true);
  }, [signal, userId, profile]);

  // Back online: refresh in the background (the copy stays until the new answer is in).
  useEffect(() => {
    const onReconnected = () => void fetchProfile();
    window.addEventListener(ROAM_RECONNECTED_EVENT, onReconnected);
    return () => window.removeEventListener(ROAM_RECONNECTED_EVENT, onReconnected);
  }, [fetchProfile]);

  const noSavedCopy = Boolean(userId && copyCheckedFor === userId && hasCopyFor.current !== userId);

  const mode: DriverMode = profile?.mode || 'independent';
  const isFleetDriver = mode === 'fleet';
  const isIndependentDriver = mode === 'independent';
  // Mirror server isDriverEligibleForDispatch: fleet needs dispatch_pilot when independent-only matching is on.
  const canGoOnlineForDispatch = isIndependentDriver || profile?.dispatchPilot === true;

  const permissions: DriverPermissions = {
    canAccessEquipment: isFleetDriver,
    canAccessFuelCard: isFleetDriver,
    canAccessReimbursements: isFleetDriver,
    canAccessWeeklyCheckin: isFleetDriver,
    canAccessTaxCenter: isIndependentDriver,
    canAccessInsurance: isIndependentDriver,
    canAccessVehicleManagement: isIndependentDriver,
  };

  return (
    <DriverContext.Provider
      value={{
        profile,
        mode,
        isFleetDriver,
        isIndependentDriver,
        canGoOnlineForDispatch,
        fleet,
        permissions,
        loading,
        needsSignal,
        noSavedCopy,
        profileUpdatedAt,
        refreshProfile: fetchProfile,
      }}
    >
      {children}
    </DriverContext.Provider>
  );
};

export const useDriver = () => useContext(DriverContext);
