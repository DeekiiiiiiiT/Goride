/** Roam Fleet Admin, Packages: what the server answers, and the one door every change goes through. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { withProductLineHeaders } from '../../config/productLine';
import { API_ENDPOINTS } from '../../services/apiConfig';

export type Named = { key: string; name: string };
export type WaitsFor = { openWeeks: number; driversOwing: number; driversOwed: number; owing: number; open: string[]; weeks: string[] };
export type PackageRow = {
  id: string; name: string; words: string; state: 'draft' | 'live' | 'retired'; staffOnly: boolean; isStart: boolean; version: number; wasLive: boolean;
  priceMinor: number | null; minChargeMinor: number | null; readsPerDriver: number | null; features: string[]; companies: number; everUsed: boolean;
};
export type PackagesAnswer = { mode: 'watch' | 'on'; normalReads: number; packages: PackageRow[]; asked: number; canChange: boolean };
export type ChargedBy = 'company' | 'car' | 'tracked_car' | 'card';
export type FeatureRow = {
  key: string; partOf: string | null; name: string; words: string; needs: string[]; cost: string | null; priceMinor: number | null; chargedBy: ChargedBy; version: number;
  paused: boolean; pausedAt: string | null; pausedBy: string | null; pausedWhy: string | null; takenAway: boolean; takenAwayAt: string | null; takenAwayBy: string | null; takenAwayWhy: string | null;
  packages: string[]; companies: number; stillHave: number;
};
export type FeaturesAnswer = { features: FeatureRow[]; canChange: boolean };
export type PlanTotal = {
  cars: number; trackedCars: number; cards: number; countedOn: string | null; packageMinor: number | null; readsMinor: number | null; totalMinor: number | null; unpriced: number;
  extras: ExtraLine[];
  /** Extras today's package has too: not charged now, and charged once a move takes them out of it. */
  later: ExtraLine[];
};
type ExtraLine = { key: string; name: string; priceMinor: number | null; chargedBy: ChargedBy; count: number; totalMinor: number | null };
export type CompanyRow = {
  id: string; name: string; packageId: string; package: string; staffOnly: boolean; priceMinor: number | null; extraReads: number; total: PlanTotal;
  extras: (Named & { kind: 'extra' | 'free' })[]; changes: { kind: ChangeKind; name: string; dueOn: string }[];
};
export type CompaniesAnswer = { all: { count: number; monthMinor: number | null; waiting: number }; count: number; companies: CompanyRow[]; canChange: boolean };
export type ChangeKind = 'package' | 'turn_off' | 'take_away' | 'free_ends' | 'remove';
export type WaitingChange = {
  id: string; kind: ChangeKind; feature: string | null; featureName: string | null; package: string | null; packageStaffOnly: boolean | null; packageFeatures: string[]; priceMinor: number | null; minChargeMinor: number | null;
  dueOn: string; why: string; by: string; at: string; losses: Named[]; needsWeeks: boolean;
};
export type FeatureWhy = 'always' | 'package' | 'extra' | 'free' | 'turned_off' | 'taken_away' | 'service' | 'part' | 'needs' | 'not_in_plan';
export type CompanyFeatureRow = {
  key: string; partOf: string | null; name: string; state: 'on' | 'view' | 'off'; why: FeatureWhy; paused: boolean; kind: 'extra' | 'free' | 'off' | null; priceMinor: number | null; chargedBy: ChargedBy;
  endsOn: string | null; reason: string | null; by: string | null; listPriceMinor: number | null; cost: string | null; takenAway: boolean; needs: string[];
};
export type PlanRequest = {
  id: string; organizationId: string; company: string; kind: 'package' | 'feature' | 'reads'; packageId: string | null; feature: string | null; reads: number | null; what: string; note: string | null;
  state: 'asked' | 'added' | 'declined'; answer: string | null; by: string; askedAt: string; answeredAt: string | null; answeredBy: string | null;
};
export type RequestsAnswer = { count: number; requests: PlanRequest[]; canChange: boolean };
export type CompanyPlan = {
  organizationId: string; name: string; serviceLines: string[] | null; stamp: string; package: { id: string; name: string; staffOnly: boolean; current: boolean };
  priceMinor: number | null; minChargeMinor: number | null; priceWhy: string | null; packagePriceMinor: number | null; nextPriceMinor: number | null; nextPriceOn: string | null; startsAt: string;
  extraReads: number; extraReadsPriceMinor: number | null; readsPerDriver: number | null; readsUsed: number; readsLimit: number; total: PlanTotal; features: CompanyFeatureRow[]; changes: WaitingChange[];
  losing: (Named & { due_on: string })[]; waitsFor: WaitsFor; oldWeeks: { week: string; driver: string; amount: number }[]; requests: PlanRequest[];
  history: { at: string; action: string; by: string; why: string | null; data: Record<string, unknown> }[]; canChange: boolean;
};
export type CompanyAnswer = { gains: Named[]; losses: Named[]; dueOn: string | null; endsOn: string | null; waitsFor: WaitsFor; alsoAdded: Named[]; total: PlanTotal; stamp: string };
export type Hit = { organizationId: string; name: string; gains?: Named[]; losses: Named[]; dueOn: string | null; waitsFor: WaitsFor | null };

export class PlanError extends Error {
  constructor(message: string, readonly code: string, readonly field?: string, readonly sure = true) {
    super(message);
  }
}

async function call<T>(token: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.fleetCore}/fleet-admin/packages/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: withProductLineHeaders(supabaseAnonFunctionHeaders({ Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) })),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new PlanError('No signal. Check your internet and try again.', 'offline', undefined, false);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new PlanError(String(data.error ?? data.message ?? 'That didn’t work. Try again.'), String(data.code ?? res.status), typeof data.field === 'string' ? data.field : undefined, res.status < 500);
  return data as T;
}

export const readPlans = <T,>(token: string, what: string, query: Record<string, string | number | boolean | undefined> = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '' && v !== false) q.set(k, String(v));
  return call<T>(token, `${what}${q.size ? `?${q}` : ''}`);
};

export type Read<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void };
/** One read, kept on screen while it is read again. */
export function usePlans<T>(token: string, what: string | null, query: Record<string, string | number | boolean | undefined> = {}): Read<T> {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: what !== null });
  const [n, again] = useState(0);
  const key = what === null ? null : JSON.stringify([what, query]);
  useEffect(() => {
    if (key === null) return;
    let here = true;
    const [w, q] = JSON.parse(key) as [string, Record<string, string>];
    set((x) => ({ ...x, loading: true, error: null }));
    readPlans<T>(token, w, q).then(
      (data) => here && set({ data, error: null, loading: false }),
      (e: Error) => here && set((x) => ({ ...x, error: e.message, loading: false })),
    );
    return () => {
      here = false;
    };
  }, [token, key, n]);
  return { ...s, reload: useCallback(() => again((x) => x + 1), []) };
}

/** Send a change. Pressing again after the signal dropped sends the same one, so it can't happen twice. */
export function useChange(token: string) {
  const last = useRef<{ what: string; key: string } | null>(null);
  return useCallback(
    async <T,>(action: string, data: Record<string, unknown>, organizationId?: string): Promise<T> => {
      const what = JSON.stringify([action, data, organizationId]);
      if (data.preview === true) return call<T>(token, 'change', { key: crypto.randomUUID(), action, data, organizationId });
      if (last.current?.what !== what) last.current = { what, key: crypto.randomUUID() };
      try {
        const out = await call<T>(token, 'change', { key: last.current.key, action, data, organizationId });
        last.current = null;
        return out;
      } catch (e) {
        if (e instanceof PlanError && e.sure) last.current = null; // refused: nothing was done
        throw e;
      }
    },
    [token],
  );
}
export type Change = ReturnType<typeof useChange>;

/** What a company would pay with this package and price, from the same count as its bill today. */
export function totalWith(now: PlanTotal, price: number | null, min: number | null, packageFeatures: string[]): PlanTotal {
  const extras = [...now.extras, ...now.later].filter((e) => !packageFeatures.includes(e.key));
  const packageMinor = price === null ? null : Math.max(price * now.cars, min ?? 0);
  const added = extras.reduce((a, e) => a + (e.totalMinor ?? 0), 0) + (now.readsMinor ?? 0);
  return { ...now, extras, later: [], packageMinor, unpriced: extras.filter((e) => e.priceMinor === null).length, totalMinor: packageMinor === null ? null : packageMinor + added };
}
export const WEEK_FEATURES = ['fuel', 'tolls', 'driver_pay'];
export const waitsForWeeks = (losses: Named[]) => losses.some((l) => WEEK_FEATURES.includes(l.key));
