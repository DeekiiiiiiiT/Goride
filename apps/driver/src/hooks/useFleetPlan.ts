import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { API_ENDPOINTS } from '../services/apiConfig';
import { useAuth } from '../contexts/AuthContext';
import { useDriver } from '../contexts/DriverContext';
import { supabase } from '../utils/supabase/client';

type Plan = { mode?: string; sure?: boolean; features?: Record<string, { state?: string }> | null };
const keyOf = (who: string) => `roam:driver:fleet-plan:${who}`;

function saved(who: string): Plan | undefined {
  try {
    return (JSON.parse(localStorage.getItem(keyOf(who)) ?? 'null') as Plan | null) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * What this driver's fleet uses. A button for anything else isn't shown.
 * With no answer yet, no signal and nothing saved, or no fleet, every button stays: work sent anyway is kept for the fleet.
 * `has` = show its page. `on` = new work can be sent.
 */
export function useFleetPlan() {
  const { user } = useAuth();
  const { isFleetDriver, fleet } = useDriver();
  const who = user && isFleetDriver ? `${user.id}:${fleet?.id ?? ''}` : null;
  const { data } = useQuery({
    queryKey: ['fleet-plan', who],
    enabled: who !== null,
    queryFn: async (): Promise<Plan> => {
      const { data: s } = await supabase.auth.getSession();
      const token = s.session?.access_token;
      if (!token) throw new Error('not signed in');
      const res = await fetch(`${API_ENDPOINTS.fleetCore}/your-plan/state`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`plan ${res.status}`);
      return (await res.json()) as Plan;
    },
    initialData: () => (who ? saved(who) : undefined),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
    retry: false,
  });
  useEffect(() => {
    if (!who || !data?.sure) return;
    try {
      localStorage.setItem(keyOf(who), JSON.stringify(data));
    } catch {
      /* a full phone: it is asked again next time */
    }
  }, [who, data]);
  return useMemo(() => {
    const state = (f: string) => (who && data?.mode === 'on' ? data.features?.[f]?.state ?? 'on' : 'on');
    return { has: (f: string) => state(f) !== 'off', on: (f: string) => state(f) === 'on' };
  }, [who, data]);
}
