/**
 * B-04: Driver Detail data hooks swallow failures into empty arrays, so a failed load
 * read as "J$0.00" / "0 hours" / "no cancellations". This watches the React Query cache
 * for the driver's own queries and reports which groups failed, plus a "Try again".
 *
 * Read-only: it never changes the queries, keys or fetch logic in the data hooks.
 */
import * as React from 'react';
import { useQueryClient, type Query, type QueryKey } from '@tanstack/react-query';

export type DriverLoadErrorGroup = 'trips' | 'overview' | 'money';

type Matcher = (key: QueryKey) => boolean;

function sameKey(a: QueryKey, b: QueryKey): boolean {
  if (a.length !== b.length) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function buildMatchers(
  driverId: string,
  txQueryKey: QueryKey | null | undefined,
): Record<DriverLoadErrorGroup, Matcher> {
  const prefix = (name: string): Matcher => (key) => key[0] === name && key[1] === driverId;
  const earnings = prefix('driverEarningsHistory');
  const payoutCashBank = prefix('ledgerPayoutCashBank');
  return {
    trips: prefix('driverDetailTrips'),
    overview: prefix('ledgerDriverOverview'),
    money: (key) =>
      (txQueryKey ? sameKey(key, txQueryKey) : false) || earnings(key) || payoutCashBank(key),
  };
}

/** Only queries a screen is using right now count — old failed ranges are ignored. */
function isActiveError(q: Query): boolean {
  return q.state.status === 'error' && q.getObserversCount() > 0;
}

export function useDriverLoadErrors(driverId: string, txQueryKey?: QueryKey | null) {
  const queryClient = useQueryClient();
  const cache = queryClient.getQueryCache();
  const txKeyJson = txQueryKey ? JSON.stringify(txQueryKey) : '';
  const matchers = React.useMemo(
    () => buildMatchers(driverId, txQueryKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [driverId, txKeyJson],
  );

  const getSnapshot = React.useCallback((): string => {
    const failed: DriverLoadErrorGroup[] = [];
    const all = cache.getAll();
    (Object.keys(matchers) as DriverLoadErrorGroup[]).forEach((group) => {
      if (all.some((q) => matchers[group](q.queryKey) && isActiveError(q))) failed.push(group);
    });
    return failed.join(',');
  }, [cache, matchers]);

  const snapshot = React.useSyncExternalStore(
    React.useCallback((cb) => cache.subscribe(() => cb()), [cache]),
    getSnapshot,
    getSnapshot,
  );

  const failed = React.useMemo(
    () => new Set((snapshot ? snapshot.split(',') : []) as DriverLoadErrorGroup[]),
    [snapshot],
  );

  const [retrying, setRetrying] = React.useState(false);
  const retry = React.useCallback(
    async (groups: DriverLoadErrorGroup[]) => {
      setRetrying(true);
      try {
        await queryClient.refetchQueries({
          predicate: (q) => groups.some((g) => matchers[g](q.queryKey)) && q.state.status === 'error',
        });
      } finally {
        setRetrying(false);
      }
    },
    [queryClient, matchers],
  );

  return { failed, retry, retrying };
}
