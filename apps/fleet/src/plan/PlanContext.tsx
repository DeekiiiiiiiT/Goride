/**
 * What this company's plan lets it do. Until the server has said so, and while packages are only being watched,
 * everything works: a slow or missing answer must never take a page away. The server refuses on its own.
 */
import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../components/auth/AuthContext';
import { IS_ENTERPRISE_PRODUCT } from '../config/productLine';
import { planOfPage, type PlanState } from './pageFeatures';
import { PlanRefused, readMine, readPlanNow, type PlanNow } from './planClient';

type Plan = { stateOf: (feature: string) => PlanState; has: (feature: string) => boolean; on: (feature: string) => boolean; pageOf: (page: string) => ReturnType<typeof planOfPage>; lookOnly: PlanNow['lookOnly']; lookAlso: PlanNow['lookAlso']; free: boolean; tells: boolean };
const make = (now: PlanNow | null | undefined): Plan => {
  const stateOf = (f: string): PlanState => (now?.mode === 'on' ? now.features[f]?.state ?? 'on' : 'on');
  return { stateOf, has: (f) => stateOf(f) !== 'off', on: (f) => stateOf(f) === 'on', pageOf: (p) => planOfPage(p, stateOf), lookOnly: now?.mode === 'on' ? now.lookOnly : undefined, lookAlso: now?.lookAlso, free: !!now?.free, tells: !!now?.tells };
};
const ALL = make(null);
const PlanContext = createContext<Plan>(ALL);
/** The state of the feature the open page belongs to, for everything drawn inside it. */
const PageContext = createContext<PlanState | null>(null);
export const PlanPage = PageContext.Provider;
export const usePlanPage = () => useContext(PageContext);
/** A page that is view only keeps its records and hides what adds or changes them. */
export const useCanChange = () => usePlanPage() !== 'view';
export const Changes = ({ children }: { children: React.ReactNode }) => (useCanChange() ? <>{children}</> : null);
/** `has` = show it (on, or old records to look at). `on` = it can be used. */
export const usePlan = () => useContext(PlanContext);

const savedKey = (user: string) => `fleet_plan:${user}`;
function saved(user: string): PlanNow | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(savedKey(user)) ?? 'null') as PlanNow | null;
    return v?.features ? v : undefined;
  } catch {
    return undefined;
  }
}

export function PlanProvider({ children }: { children: React.ReactNode }) {
  const { user, organizationId } = useAuth() as { user: { id: string } | null; organizationId?: string | null };
  const who = user && !IS_ENTERPRISE_PRODUCT ? `${user.id}:${organizationId ?? ''}` : null;
  const { data } = useQuery({
    queryKey: [...NOW_KEY, who],
    queryFn: readPlanNow,
    enabled: who !== null,
    initialData: () => (who ? saved(who) : undefined),
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (!who || !data?.sure) return;
    try {
      localStorage.setItem(savedKey(who), JSON.stringify(data));
    } catch {
      /* a full phone: it is asked again next time */
    }
  }, [who, data]);
  const plan = useMemo(() => make(who ? data : null), [who, data]);
  return <PlanContext.Provider value={plan}>{children}</PlanContext.Provider>;
}

export const MINE_KEY = ['your-plan'];
/** The stores don't let an app sell this: inside the installed app there is no price and nothing to pick. */
export const inApp = () => Capacitor.isNativePlatform();
export function useMine(enabled = true) {
  const { resolvedRole } = useAuth();
  const picks = resolvedRole === 'fleet_owner' && !inApp();
  return useQuery({ queryKey: [...MINE_KEY, picks], queryFn: () => readMine(picks), enabled: enabled && !!resolvedRole, staleTime: 30_000, retry: (n, e) => n < 1 && !(e instanceof PlanRefused && e.code) });
}
export const NOW_KEY = ['plan-now'];
