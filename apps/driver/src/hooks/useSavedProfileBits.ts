/**
 * Driver offline L5 (docs/driver-offline-plan.md 6, G2-14 / G2-15 / G2-17): the Profile's Roam Tag,
 * the Fleet invites list and the Tax Center summary, each with one saved copy on this phone.
 * Nothing here is a document, a bank detail or a full transaction list.
 */
import type { WorkforceInviteMineDto } from '@roam/types';
import { loadDriverRoamTag, loadMyFleetInvitesOrNull } from '../lib/driverRoamTagService';
import { api } from '../services/api';
import { ridesDriverMyEarnings } from '../services/ridesDriverEdge';
import type { FinancialTransaction } from '../types/data';
import { DAYS, useSavedBlock, useSavedBlockOrg, type SavedBlock } from './useSavedBlock';
import { isServerRefusal } from '../services/offline/signalState';
import { useDriver } from '../contexts/DriverContext';

/** G2-17: at most 20 invite cards are kept. */
export const SAVED_INVITE_LIMIT = 20;

export type SavedRoamTag = { tag: string; locked: boolean };

export function useSavedRoamTag(enabled = true): SavedBlock<SavedRoamTag> {
  return useSavedBlock<SavedRoamTag>({
    screen: 'roam-tag',
    org: useSavedBlockOrg(),
    maxAgeMs: 30 * DAYS,
    enabled,
    fetcher: async () => {
      const t = await loadDriverRoamTag();
      if (!t) throw new Error("Couldn't load the Roam Tag");
      return { tag: t.custom_tag_name ?? '', locked: Boolean(t.custom_tag_name && t.has_custom_tag) };
    },
  });
}

export const DRIVER_INVITES_REFRESH = 'roam-driver-invites-refresh';

/** Rideshare invites still waiting for the driver; `{ invites }` so an empty list is a real answer. */
export function useSavedInvites(enabled = true): SavedBlock<{ invites: WorkforceInviteMineDto[] }> {
  return useSavedBlock<{ invites: WorkforceInviteMineDto[] }>({
    screen: 'fleet-invites',
    org: useSavedBlockOrg(),
    maxAgeMs: 14 * DAYS,
    enabled,
    refreshEvents: [DRIVER_INVITES_REFRESH],
    fetcher: async () => {
      const rows = await loadMyFleetInvitesOrNull();
      if (rows === null) throw new Error("Couldn't load your invites");
      return { invites: rows.slice(0, SAVED_INVITE_LIMIT) };
    },
  });
}

export type TaxSummary = {
  year: number;
  /** The server's currency code for the trip income (never assumed). */
  currency: string;
  incomeMinor: number;
  fuel: number;
  tolls: number;
  maintenance: number;
  other: number;
};

function categorizeExpense(tx: FinancialTransaction): 'fuel' | 'tolls' | 'maintenance' | 'other' {
  const cat = String(tx.category || '').toLowerCase();
  if (cat.includes('fuel') || cat.includes('gas')) return 'fuel';
  if (cat.includes('toll')) return 'tolls';
  if (cat.includes('maint') || cat.includes('repair') || cat.includes('service')) return 'maintenance';
  return 'other';
}

/** One year's totals from the transaction list (the list itself is never kept). */
export function taxTotals(transactions: FinancialTransaction[], year: number) {
  const buckets = { fuel: 0, tolls: 0, maintenance: 0, other: 0 };
  for (const tx of transactions) {
    const type = String(tx.type || '').toLowerCase();
    const isExpense = type === 'expense' || Number(tx.amount) < 0;
    if (!isExpense || !String(tx.date || '').startsWith(String(year))) continue;
    buckets[categorizeExpense(tx)] += Math.abs(Number(tx.amount) || 0);
  }
  return buckets;
}

/** G2-15: the current calendar year's summary, one saved copy, 30 days. */
export function useSavedTaxSummary(year = new Date().getFullYear()): SavedBlock<TaxSummary> {
  const { isFleetDriver } = useDriver();
  return useSavedBlock<TaxSummary>({
    screen: 'tax-summary',
    params: { year: String(year) },
    org: useSavedBlockOrg(),
    maxAgeMs: 30 * DAYS,
    refreshEvents: ['roam-driver-trip-completed', 'roam-driver-earnings-refresh'],
    fetcher: async () => {
      // Tax Center is for independent drivers; the fleet server refuses them the transaction list, which
      // counts as "no expenses logged" (as before L5). A lost connection keeps the saved copy instead.
      const [earnings, txs] = await Promise.all([
        ridesDriverMyEarnings('all'),
        api.getTransactions().catch((e: unknown) => {
          if (isFleetDriver || !isServerRefusal(e)) throw e;
          return [];
        }),
      ]);
      return {
        year,
        currency: earnings?.currency || 'JMD',
        incomeMinor: earnings?.total_minor ?? 0,
        ...taxTotals(Array.isArray(txs) ? (txs as FinancialTransaction[]) : [], year),
      };
    },
  });
}
