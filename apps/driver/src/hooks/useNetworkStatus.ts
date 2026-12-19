import { useEffect, useRef } from 'react';
import {
  dispatchRoamOffline,
  dispatchRoamReconnected,
  dispatchResetErrorBoundary,
} from '../utils/networkReconnect';
import { useSignalStatus } from '../services/offline/signal';

/**
 * True only when the server really answers in time (P0.2, plan 4.3), not just when the phone
 * says it has a network. "Slow" counts as not online: saves go on the phone at once and nothing
 * waits on a spinner. `_delay` is kept for old callers; recovery is by probes now.
 */
export function useNetworkStatus(_delay = 2000): boolean {
  const isOnline = useSignalStatus() === 'online';
  const wasOnlineRef = useRef(isOnline);

  useEffect(() => {
    if (isOnline && !wasOnlineRef.current) {
      dispatchRoamReconnected();
      dispatchResetErrorBoundary();
    } else if (!isOnline && wasOnlineRef.current) {
      dispatchRoamOffline();
    }
    wasOnlineRef.current = isOnline;
  }, [isOnline]);

  return isOnline;
}
