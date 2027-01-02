/** The company's own side of its plan: what works now, the whole plan, and asking Roam for more. */
import { API_ENDPOINTS } from '../services/apiConfig';
import { getHeaders } from '../utils/authHeaders';
import { saveFile, type SaveResult } from '../utils/saveFile';
import type { PlanState } from './pageFeatures';

export type PlanStates = Record<string, { state: PlanState; paused?: boolean }>;
export type PlanNow = { mode: 'watch' | 'on'; features: PlanStates; sure: boolean;
  /** Staff only: they can look and change nothing, and why. */
  lookOnly?: 'pick' | 'stopped' | 'late';
  /** With a late bill: they have to pick too. */
  lookAlso?: 'pick' | 'stopped';
  /** The owner has something to hear: a bill, or a year that ends. */
  tells?: boolean;
  /** In their free days, or just after them: the owner is reminded. */
  free?: boolean };
export type MineFeature = { key: string; partOf: string | null; name: string; words: string; state: PlanState; why: 'always' | 'package' | 'extra' | 'free' | 'not_in_plan'; priceMinor?: number | null; chargedBy?: string; offered: boolean };
export type MineRequest = { id: string; kind: 'package' | 'feature' | 'reads' | 'custom'; packageId: string | null; feature: string | null; what: string; note: string | null; state: 'asked' | 'added' | 'declined' | 'team'; answer: string | null; by: string; askedAt: string };
export type MinePackage = { id: string; name: string; words: string; priceMinor: number | null; minChargeMinor: number | null; features: string[];
  /** What it comes to on their own vehicles. Nothing when they have two services, or in an installed app. */
  comesToMinor?: number | null };
export type MineTotal = {
  cars: number; packageMinor: number | null; vehiclesMinor: number | null; minMinor: number;
  /** The cars at each price, dearest first. None on one amount a month. */
  steps: { serviceLine: string | null; vehicles: number; eachMinor: number; minor: number }[]; readsMinor: number | null; totalMinor: number | null;
  extras: MineExtra[];
  /** What each service is on, its cars and its price. */
  lines?: { serviceLine: string | null; charged: string; priceMinor: number | null; vehicles: number }[];
  /** Extras their package has too: not charged while they are on it. */
  later?: MineExtra[];
};
type MineExtra = { key: string; name: string; priceMinor: number | null; chargedBy: string; count: number; totalMinor: number | null };
export type Mine = {
  isOwner: boolean; package: { name: string; words: string }; features: MineFeature[]; packages: MinePackage[]; losing: { key: string; name: string; dueOn: string }[]; requests: MineRequest[]; team: MineRequest[];
  priceMinor?: number | null; minChargeMinor?: number | null; extraReads?: number; total?: MineTotal;
  /** On a package made for them, and the number Roam has for the company. Only the owner gets these. */
  custom?: boolean; contactPhone?: string | null;
  trial?: Trial | null; stopsOn?: string | null;
} & Partial<Picking>;
export type PlanLine = 'rideshare' | 'rental';
export type PaidBy = 'month' | 'year';
/** `picked` is all an installed app is told; the website gets the pick itself. */
export type Trial = { endsOn: string; daysLeft: number; notice: string | null; picked?: boolean; until?: string; level?: string | null; paidBy?: PaidBy | null; startsOn?: string | null; total?: MineTotal | null; yearMinor?: number | null };
export type PlanLevel = { level: string; name: string; words: string; prices: { serviceLine: PlanLine; priceMinor: number }[]; monthsPaid: number; monthMinor: number; yearMinor: number; features: string[] };
/** Only the owner, only on the website. */
type Picking = {
  stamp: string; level: string; lines: PlanLine[]; canChoose: boolean; levels: PlanLevel[]; canAdd: PlanLine[];
  standing: { is: 'trial' | 'ok' | 'choose_soon' | 'look_only' | 'staff'; why: 'pick' | 'stopped' | 'late' | null; also?: 'pick' | 'stopped' | null; until: string | null } | null;
  bills: BillsShort; /** The last day of a paid year, in its last month. */ yearEnds: string | null;
  paidBy: PaidBy; yearFrom: string | null; yearTo: string | null; yearAgain: boolean;
  next: { level: string; name: string; lines: PlanLine[]; priceOn: string; dueOn: string | null; total: MineTotal } | null;
};
/** What is owed and what comes next. `oldest` is the unpaid one to pay first. */
export type BillsShort = { any: boolean; count: number; needMinor: number; late: number; lateMinor: number; /** The last day to pay all that is late before they are look only. */ lateUntil: string | null; creditMinor: number; waitingMinor: number; next: NextBill | null;
  oldest: { id: string; number: string; needMinor: number; dueOn: string; until: string; state: 'waiting' | 'late'; notice: 'bill_week' | 'bill_due' | 'bill_late' | null } | null };
export type NextBill = { on: string; kind: 'month' | 'year' | 'last'; minor: number };
export type BillRow = { id: string; number: string; kind: 'month' | 'year' | 'last'; /** "January 2027": the server's words. */ for: string; from: string; to: string; package: string; totalMinor: number; taxMinor: number; paidMinor: number; needMinor: number; madeOn: string; dueOn: string; until: string; state: 'waiting' | 'late' | 'paid' | 'cancelled' };
export type OneBill = BillRow & { rows: { what: string; small?: string; minor: number }[]; payments: { receivedOn: string; reference: string; minor: number }[] };
export type Bank = { bank: string; branch: string; name: string; number: string; type: string | null };
export type BillsAnswer = { bills: BillRow[]; count: number; next: NextBill | null; creditMinor: number };
type NamedFeature = { key: string; name: string; partOf: string | null };
export type PlanBill = { kind: 'part' | 'month' | 'year' | 'add'; on: string; to?: string; minor: number; days?: number };
/** What a change does, worked out by the server before and after it is made. */
export type PlanChange = {
  /** It only takes back something that was waiting: nothing to pay, nothing to check. */
  kept?: boolean; unpicked?: boolean; stopsOn?: string;
  level?: string; paidBy?: PaidBy; startsOn?: string | null; picked?: boolean; sumMinor?: number; monthMinor?: number; yearMinor?: number; sum?: MineTotal; bills?: PlanBill[];
  gains?: NamedFeature[]; losses?: NamedFeature[]; goesOn?: string | null; staysMinor?: number | null; staysFrom?: string | null; waitsFor?: { openWeeks: number; driversOwing: number; owing?: number } | null;
};
export type AskWhat = { kind: 'feature'; feature: string } | { kind: 'package'; packageId: string } | { kind: 'reads' };

/** Refused, and the server says which way: `changed` and `sum_changed` mean look again. */
export class PlanRefused extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}
async function send<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.fleetCore}/your-plan${path}`, { method: body === undefined ? 'GET' : 'POST', headers: await getHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('No signal. Check your internet and try again.');
  }
  const out = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new PlanRefused(out.error || 'That didn’t work. Try again.', out.code ?? '');
  return out as T;
}
export const readBills = (from: number) => send<BillsAnswer>(`/bills${from ? `?from=${from}` : ''}`);
export const readBill = (id: string) => send<{ bill: OneBill; bank: Bank | null }>(`/bills/${encodeURIComponent(id)}`);
export async function downloadBill(id: string, number: string): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetch(`${API_ENDPOINTS.fleetOps}/your-plan/bill-file/${encodeURIComponent(id)}`, { headers: await getHeaders() });
  } catch {
    throw new Error('No signal. Check your internet and try again.');
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'That didn’t work. Try again.');
  return saveFile(`Roam Fleet bill ${number}.pdf`, await res.blob());
}
export const readPlanNow = () => send<PlanNow>('/state');
/** Prices and choosing are on the website, for the owner. Everyone else, and the installed app, gets what they have. */
export const readMine = (picks: boolean) => send<Mine>(picks ? '/choices' : '');
export const changePlan = (key: string, action: 'choose' | 'line_add' | 'stop' | 'keep', data: Record<string, unknown>) => send<PlanChange>('/change', { key, action, data });
export const askPlan = (key: string, action: 'ask' | 'contact_sales' | 'team_ask' | 'team_forward' | 'team_dismiss', data: Record<string, unknown>) => send<{ already?: boolean }>('/ask', { key, action, data });
