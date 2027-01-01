/** The company's own side of its plan: what works now, the whole plan, and asking Roam for more. */
import { API_ENDPOINTS } from '../services/apiConfig';
import { getHeaders } from '../utils/authHeaders';
import type { PlanState } from './pageFeatures';

export type PlanStates = Record<string, { state: PlanState; paused?: boolean }>;
export type PlanNow = { mode: 'watch' | 'on'; features: PlanStates; sure: boolean };
export type MineFeature = { key: string; partOf: string | null; name: string; words: string; state: PlanState; why: 'always' | 'package' | 'extra' | 'free' | 'not_in_plan'; priceMinor?: number | null; chargedBy?: string; offered: boolean };
export type MineRequest = { id: string; kind: 'package' | 'feature' | 'reads'; packageId: string | null; feature: string | null; what: string; note: string | null; state: 'asked' | 'added' | 'declined' | 'team'; answer: string | null; by: string; askedAt: string };
export type MinePackage = { id: string; name: string; words: string; priceMinor: number | null; minChargeMinor: number | null; features: string[] };
export type MineTotal = {
  cars: number; packageMinor: number | null; readsMinor: number | null; totalMinor: number | null;
  extras: MineExtra[];
  /** Extras their package has too: not charged while they are on it. */
  later?: MineExtra[];
};
type MineExtra = { key: string; name: string; priceMinor: number | null; chargedBy: string; count: number; totalMinor: number | null };
export type Mine = {
  isOwner: boolean; package: { name: string; words: string }; features: MineFeature[]; packages: MinePackage[]; losing: { key: string; name: string; dueOn: string }[]; requests: MineRequest[]; team: MineRequest[];
  priceMinor?: number | null; minChargeMinor?: number | null; extraReads?: number; total?: MineTotal;
};
export type AskWhat = { kind: 'feature'; feature: string } | { kind: 'package'; packageId: string } | { kind: 'reads' };

async function send<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.fleetCore}/your-plan${path}`, { method: body === undefined ? 'GET' : 'POST', headers: await getHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('No signal. Check your internet and try again.');
  }
  const out = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(out.error || 'That didn’t work. Try again.');
  return out as T;
}
export const readPlanNow = () => send<PlanNow>('/state');
export const readMine = () => send<Mine>('');
export const askPlan = (key: string, action: 'ask' | 'team_ask' | 'team_forward' | 'team_dismiss', data: Record<string, unknown>) => send<{ already?: boolean }>('/ask', { key, action, data });
