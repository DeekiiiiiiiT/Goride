import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { RideRequestRow } from '@roam/types/rides';
import { ridesDriverActiveRide, ridesDriverGetRequest } from '../services/ridesDriverEdge';
import {
  isDriverActiveRideStatus,
  isActiveTripUiSuppressed,
  clearSuppressActiveTripUi,
  persistActiveRideId,
  persistActiveRideSnapshot,
  readPersistedActiveRideId,
  readPersistedActiveRideSnapshot,
} from '../utils/driverActiveRideSession';
import { ROAM_EXIT_TRIP_UI_EVENT, ROAM_RECONNECTED_EVENT } from '../utils/networkReconnect';
import { loadActiveRide } from '../services/offline/rideSavedCopy';

type ActiveRideRecoveryContextValue = {
  activeRide: RideRequestRow | null;
  setActiveRide: (ride: RideRequestRow | null) => void;
  recoveryLoaded: boolean;
  hasActiveRide: boolean;
  refreshActiveRide: () => Promise<void>;
};

const ActiveRideRecoveryContext = createContext<ActiveRideRecoveryContextValue>({
  activeRide: null,
  setActiveRide: () => {},
  recoveryLoaded: false,
  hasActiveRide: false,
  refreshActiveRide: async () => {},
});

async function savedActiveRide(): Promise<RideRequestRow | null> {
  const saved = await loadActiveRide();
  const ride = saved?.ride ?? null;
  if (!ride || !isDriverActiveRideStatus(ride.status) || isActiveTripUiSuppressed()) return null;
  return ride;
}

async function fetchActiveRideFromServer(): Promise<RideRequestRow | null> {
  // Single active-ride call per recovery (was two — burned launch traffic on every boot).
  let serverRide: RideRequestRow | null = null;
  let serverFailed = false;
  try {
    const { ride } = await ridesDriverActiveRide();
    serverRide = ride ?? null;
  } catch {
    /* fall through to cache */
    serverFailed = true;
  }

  if (
    serverRide &&
    serverRide.status === 'awaiting_cash_settlement' &&
    isDriverActiveRideStatus(serverRide.status)
  ) {
    clearSuppressActiveTripUi();
    persistActiveRideId(serverRide.id);
    persistActiveRideSnapshot(serverRide);
    return serverRide;
  }

  if (isActiveTripUiSuppressed()) {
    return null;
  }

  if (serverRide && isDriverActiveRideStatus(serverRide.status)) {
    persistActiveRideId(serverRide.id);
    persistActiveRideSnapshot(serverRide);
    return serverRide;
  }

  const cachedId = readPersistedActiveRideId();
  if (cachedId) {
    try {
      const { ride } = await ridesDriverGetRequest(cachedId);
      if (isDriverActiveRideStatus(ride.status)) {
        persistActiveRideId(ride.id);
        persistActiveRideSnapshot(ride);
        return ride;
      }
      persistActiveRideId(null);
      persistActiveRideSnapshot(null);
    } catch {
      /* use local snapshot below */
    }
  }

  const snapshot = readPersistedActiveRideSnapshot();
  if (snapshot && isDriverActiveRideStatus(snapshot.status)) {
    return snapshot;
  }

  // Driver offline L5 (G2-19): no answer at all → the ride saved on this phone (12 hours), read-only.
  if (serverFailed) {
    const saved = await savedActiveRide();
    if (saved) return saved;
  }

  persistActiveRideId(null);
  persistActiveRideSnapshot(null);
  return null;
}

export function ActiveRideRecoveryProvider({ children }: { children: React.ReactNode }) {
  const [activeRide, setActiveRideState] = useState<RideRequestRow | null>(null);
  const [recoveryLoaded, setRecoveryLoaded] = useState(false);

  const setActiveRide = useCallback((ride: RideRequestRow | null) => {
    setActiveRideState(ride);
    persistActiveRideId(ride?.id ?? null);
    persistActiveRideSnapshot(ride);
  }, []);

  const refreshActiveRide = useCallback(async () => {
    const ride = await fetchActiveRideFromServer();
    setActiveRideState(ride);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let answered = false;

    // P0.3: the saved trip is on screen at once; the server check runs behind it (plan 4.2).
    try {
      const snapshot = readPersistedActiveRideSnapshot();
      if (snapshot && isDriverActiveRideStatus(snapshot.status) && !isActiveTripUiSuppressed()) {
        setActiveRideState(snapshot);
      } else if (!snapshot) {
        // The app was closed: the ride saved on this phone shows until the server answers.
        void savedActiveRide().then((ride) => {
          if (ride && !cancelled && !answered) setActiveRideState((cur) => cur ?? ride);
        });
      }
    } catch (e) {
      console.warn('saved active ride could not be read', e);
    }
    setRecoveryLoaded(true);

    void (async () => {
      try {
        const ride = await fetchActiveRideFromServer();
        answered = true;
        if (!cancelled) setActiveRideState(ride);
      } catch (e) {
        console.warn('active ride recovery failed', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let removeCapListener: (() => void) | undefined;
    void (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return;
        const { App } = await import('@capacitor/app');
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) void refreshActiveRide();
        });
        removeCapListener = () => void handle.remove();
      } catch {
        /* web / optional */
      }
    })();
    return () => removeCapListener?.();
  }, [refreshActiveRide]);

  useEffect(() => {
    const onReconnected = () => {
      void refreshActiveRide();
    };
    const onExitTripUi = () => {
      const snapshot = readPersistedActiveRideSnapshot();
      if (snapshot?.status === 'awaiting_cash_settlement') return;
      setActiveRideState(null);
      persistActiveRideId(null);
      persistActiveRideSnapshot(null);
    };
    window.addEventListener(ROAM_RECONNECTED_EVENT, onReconnected);
    window.addEventListener(ROAM_EXIT_TRIP_UI_EVENT, onExitTripUi);
    return () => {
      window.removeEventListener(ROAM_RECONNECTED_EVENT, onReconnected);
      window.removeEventListener(ROAM_EXIT_TRIP_UI_EVENT, onExitTripUi);
    };
  }, [refreshActiveRide]);

  return (
    <ActiveRideRecoveryContext.Provider
      value={{
        activeRide,
        setActiveRide,
        recoveryLoaded,
        hasActiveRide: activeRide != null,
        refreshActiveRide,
      }}
    >
      {children}
    </ActiveRideRecoveryContext.Provider>
  );
}

export function useActiveRideRecovery() {
  return useContext(ActiveRideRecoveryContext);
}
