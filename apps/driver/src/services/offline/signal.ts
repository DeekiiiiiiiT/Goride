/**
 * The app's one signal monitor (P0.2). Started once from App.tsx; screens read it with
 * useSignalStatus() / useNetworkStatus().
 */
import { useSyncExternalStore } from 'react';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { SignalMonitor } from './signalMonitor';
import type { SignalStatus } from './signalState';

const pingUrl = `${getSupabaseFunctionsBaseUrl()}/fleet-core/ping`;

export const signalMonitor = new SignalMonitor(
  {
    fetch: typeof window !== 'undefined' ? window.fetch.bind(window) : fetch,
    pingUrl,
    headers: publicAnonKey ? { apikey: publicAnonKey, Authorization: `Bearer ${publicAnonKey}` } : {},
  },
  typeof navigator === 'undefined' ? true : navigator.onLine,
);

let stop: (() => void) | null = null;
export function startSignalMonitor(): void {
  if (stop || typeof window === 'undefined') return;
  stop = signalMonitor.start(window);
}

export function useSignalStatus(): SignalStatus {
  return useSyncExternalStore(signalMonitor.subscribe, () => signalMonitor.getState().status);
}
