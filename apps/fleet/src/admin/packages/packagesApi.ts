/** Roam Fleet Admin, Packages: what the server answers, and the one door every change goes through. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { withProductLineHeaders } from '../../config/productLine';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { saveFile } from '../../utils/saveFile';

export type Named = { key: string; name: string };
export type WaitsFor = { openWeeks: number; driversOwing: number; driversOwed: number; owing: number; open: string[]; weeks: string[] };
/** Packages are for Rideshare and Rental. Each has a Starter, a Standard and a Complete; the staff package and a custom one cover every service. */
export type ServiceLine = 'rideshare' | 'rental';
export type LineLevel = 'starter' | 'standard' | 'complete';
export type Level = LineLevel | 'custom' | 'staff';
/** From this many vehicles on, this much less for each. */
export type Band = { from: number; percent: number };
export const isLineLevel = (l: Level): l is LineLevel => l !== 'custom' && l !== 'staff';
export type PackageRow = {
  id: string; name: string; words: string; state: 'draft' | 'live' | 'retired'; serviceLine: ServiceLine | null; level: Level; forOrg: string | null; forCompany: string | null; version: number;
  /** A custom package only: the day its company starts on it, and Roam's own note. */
  startsOn: string | null; note: string | null; /** Set to start then. */ comingOn: string | null; wasLive: boolean;
  charged: 'vehicle' | 'flat'; priceMinor: number | null; minChargeMinor: number | null; readsPerDriver: number | null; readsMin: number; bands: Band[]; monthsPaid: number; sums: { vehicles: number; minor: number | null }[];
  features: string[]; companies: number; everUsed: boolean;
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
  vehicles: number; vehiclesMinor: number | null; minMinor: number;
  lines: { serviceLine: ServiceLine | null; packageId: string; name: string; charged: 'vehicle' | 'flat'; priceMinor: number | null; vehicles: number }[];
  /** The vehicles at each price, dearest first. */
  steps: { serviceLine: ServiceLine | null; vehicles: number; eachMinor: number; minor: number }[];
  cars: number; trackedCars: number; cards: number; countedOn: string | null; packageMinor: number | null; readsMinor: number | null; totalMinor: number | null; unpriced: number;
  extras: ExtraLine[];
  /** Extras today's package has too: not charged now, and charged once a move takes them out of it. */
  later: ExtraLine[];
};
type ExtraLine = { key: string; name: string; priceMinor: number | null; chargedBy: ChargedBy; count: number; totalMinor: number | null };
export type CompanyRow = {
  id: string; name: string; package: string; level: Level; staffOnly: boolean; lines: CompanyLine[]; extraReads: number; total: PlanTotal;
  extras: (Named & { kind: 'extra' | 'free' })[]; changes: { kind: ChangeKind; name: string; dueOn: string }[];
};
export type CompaniesAnswer = { all: { count: number; monthMinor: number | null; waiting: number }; count: number; companies: CompanyRow[]; canChange: boolean };
export type ChangeKind = 'package' | 'turn_off' | 'take_away' | 'free_ends' | 'remove';
export type WaitingChange = {
  id: string; kind: ChangeKind; feature: string | null; featureName: string | null; package: string | null; packageStaffOnly: boolean | null; level: Level | null; lines: ServiceLine[] | null; thenMinor: number | null;
  /** Why it can't happen yet, in words. */
  stuck: string | null;
  dueOn: string; why: string; by: string; at: string; losses: Named[]; needsWeeks: boolean;
};
export type FeatureWhy = 'always' | 'package' | 'extra' | 'free' | 'turned_off' | 'taken_away' | 'service' | 'part' | 'needs' | 'not_in_plan';
export type CompanyFeatureRow = {
  key: string; partOf: string | null; name: string; state: 'on' | 'view' | 'off'; why: FeatureWhy; paused: boolean; kind: 'extra' | 'free' | 'off' | null; priceMinor: number | null; chargedBy: ChargedBy;
  endsOn: string | null; reason: string | null; by: string | null; listPriceMinor: number | null; cost: string | null; takenAway: boolean; needs: string[];
};
export type PlanRequest = {
  id: string; organizationId: string; company: string; kind: 'package' | 'feature' | 'reads' | 'custom'; packageId: string | null; feature: string | null; reads: number | null; what: string; note: string | null;
  state: 'asked' | 'added' | 'declined'; answer: string | null; by: string; askedAt: string; answeredAt: string | null; answeredBy: string | null;
  /** Contact sales: who to call, and about how many vehicles. */
  contactName: string | null; phone: string | null; vehicles: number | null; lines: string[] | null; talkedAt: string | null; talkedBy: string | null;
};
export type RequestsAnswer = { count: number; requests: PlanRequest[]; canChange: boolean };
/** One service in a company's plan, at the price it agreed. */
export type CompanyLine = {
  serviceLine: ServiceLine | null; packageId: string; name: string; current: boolean; charged: 'vehicle' | 'flat'; priceMinor: number | null; minChargeMinor: number | null; priceWhy: string | null; packagePriceMinor: number | null;
  bands: Band[]; monthsPaid: number; readsPerDriver: number | null; readsMin: number; nextPriceMinor: number | null; nextPriceOn: string | null;
};
export type CompanyPlan = {
  organizationId: string; name: string; serviceLines: string[] | null; stamp: string; level: Level; keepFree: boolean; package: { id: string; name: string; staffOnly: boolean; current: boolean };
  lines: CompanyLine[];
  /** The levels that are live for every service they have. */
  levels: LineLevel[]; startsAt: string;
  extraReads: number; extraReadsPriceMinor: number | null; readsUsed: number; readsLimit: number; total: PlanTotal; features: CompanyFeatureRow[]; changes: WaitingChange[];
  losing: (Named & { due_on: string })[]; waitsFor: WaitsFor; oldWeeks: { week: string; driver: string; amount: number }[]; requests: PlanRequest[];
  history: { at: string; action: string; by: string; why: string | null; data: Record<string, unknown> }[]; canChange: boolean;
  standing: { is: 'trial' | 'ok' | 'choose_soon' | 'look_only' | 'staff'; why: 'pick' | 'stopped' | 'late' | null; also?: 'pick' | 'stopped' | null; from: string; until: string | null } | null;
  bills?: { any: boolean; late: number; lateMinor: number; lateUntil: string | null; needMinor: number; next: { on: string; kind: string; minor: number } | null };
  /** Their free days, until they start to pay. `free` is off when the login had its days before. */
  trial: { startedOn: string; endsOn: string; daysLeft: number; free: boolean; until: string; level: LineLevel | null; paidBy: 'month' | 'year' | null; pickedBy: string | null; startsOn: string | null } | null;
  paidBy: 'month' | 'year'; yearFrom: string | null; yearTo: string | null; yearAgain: boolean; stopsOn: string | null; priceStartsOn: string | null;
  moreTime: { until: string; why: string; by: string; at: string; /** The bill it was for; otherwise the free days. */ bill?: string | null }[];
};
export type CompanyAnswer = { gains: Named[]; losses: Named[]; dueOn: string | null; endsOn: string | null; waitsFor: WaitsFor; alsoAdded: Named[]; total: PlanTotal;
  /** What the plan will come to once the move has happened. */
  then: PlanTotal | null; stamp: string;
  /** Picked for them during the free days: it starts on this day. */
  picked?: boolean; startsOn?: string;
};
export type Hit = { organizationId: string; name: string; /** Set to start on this custom package later. */ starting?: boolean; gains?: Named[]; losses: Named[]; dueOn: string | null; waitsFor: WaitsFor | null };

/** `gone`: never paid, and the company was deleted. */
export type BillState = 'waiting' | 'late' | 'paid' | 'cancelled' | 'gone';
/** `for` and `rows` are the server's words: the same ones the owner reads. */
export type BillLine = { id: string; number: string; kind: 'month' | 'year' | 'last'; for: string; package: string; totalMinor: number; taxMinor: number; paidMinor: number; needMinor: number; madeOn: string; dueOn: string; until: string; state: BillState; organizationId: string | null; company: string };
export type BillsList = { billedMinor: number; receivedMinor: number; lateMinor: number; counts: Record<Exclude<BillState, 'gone'>, number>; count: number; started: boolean; bills: BillLine[]; canChange: boolean };
export type BillPayment = { id: string; minor: number; receivedOn: string; how: string; reference: string; by: string; /** On one bill: the whole payment, when only a part was used there. */ ofMinor?: number; freeMinor?: number; bills?: { id: string; number: string; minor: number }[]; cancelledBy?: string | null; cancelledWhy?: string | null };
export type OneBillRow = BillLine & { rows: { what: string; small?: string; minor: number }[]; cancelledWhy: string | null; again: { id: string; number: string } | null; canMonthly: boolean; canAgain: boolean; payments: BillPayment[];
  history: { at: string; what: string; minor: number | null; reference: string | null; until: string | null; by: string; why: string | null }[] };
export type CompanyMoney = { organizationId: string; company: string; creditMinor: number; owed: BillLine[]; payments: BillPayment[] };
export type BillAnswer = { bill: OneBillRow; money: CompanyMoney | null; canChange: boolean };
export type SaleBank = { bank: string; branch: string; name: string; number: string; type: string | null };
export type SaleAnswer = { selling: boolean; soldOn: string | null; mode: 'watch' | 'on'; trialDays: number; bank: SaleBank | null; paying: number; inTrial: number; canChange: boolean;
  missing: ({ what: 'package'; packageId: string | null; name: string; why: 'gone' | 'draft' | 'price' } | { what: 'bank' | 'mode' })[];
  companies: { id: string; name: string; keepFree: boolean; canStart: boolean; hadDays: boolean }[] };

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

/** Through fetch: the sign-in can't ride on a plain link. */
export async function downloadBillFile(token: string, id: string, number: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.fleetOps}/fleet-admin/packages/bill-file/${encodeURIComponent(id)}`, { headers: withProductLineHeaders(supabaseAnonFunctionHeaders({ Authorization: `Bearer ${token}` })) });
  } catch {
    throw new PlanError('No signal. Check your internet and try again.', 'offline', undefined, false);
  }
  if (!res.ok) throw new PlanError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That didn’t work. Try again.', String(res.status));
  await saveFile(`Roam Fleet bill ${number}.pdf`, await res.blob());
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

export const WEEK_FEATURES = ['fuel', 'tolls', 'driver_pay'];
export const waitsForWeeks = (losses: Named[]) => losses.some((l) => WEEK_FEATURES.includes(l.key));
