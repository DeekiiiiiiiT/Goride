/**
 * Fleet settlement orchestration — Finalize-only writer for Enterprise_Fuel_Sync.
 * Money math comes from fuelCalculationService / @roam/fuel-core.
 * Idempotency keys: enterpriseFuelSyncIdempotencyKey from @roam/fuel-core.
 * processFuelSettlement is intentionally a no-op here (wallet posts only at Finalize).
 */
import { api, fetchWithRetry } from './api';
import { FuelEntry, FuelScenario, WeeklyFuelReport, OdometerBucket } from '../types/fuel';
import { FinancialTransaction } from '../types/data';
import { FuelCalculationService } from './fuelCalculationService';
import { API_ENDPOINTS } from './apiConfig';

import { requireAuthHeaders } from '../utils/authHeaders';
import { pickScenarioForDriverMembership, resolveActiveFuelPolicyForDriverWeek } from '../utils/fuelPolicyVersion';
import { reportWeekYmdBounds, toEntryYmd, addDaysYmd } from '../utils/fuelWeekPeriod';
import {
  countsInGasCardSpend,
  isGasCardFuelEntry,
  isJaaStatementLedgerRow,
} from '../utils/fuelPaidByDriver';
import {
  isCashStyleFuelPaymentSource,
  isCompanyCashFuelPaymentSource,
  normalizeFuelPaymentSourceEnum,
  fuelPaymentSourceToMeta,
} from '../utils/fuelPaymentSource';
import { FUEL_MONEY_EPS } from '../utils/fuelMoneyEpsilon';
import { mapPool as mapPoolIndexed } from '../utils/fuelMapPool';
import {
  enterpriseFuelSyncIdempotencyKey,
  pickLiveSettlementKey,
  reversedTransactionIds,
  fuelSettlementEntryYmd,
  unwrapFuelEntriesPayload,
} from '@roam/fuel-core';

export { enterpriseFuelSyncIdempotencyKey } from '@roam/fuel-core';

/** Calendar day YYYY-MM-DD from stored date/datetime strings. */
function toYmd(d: string | undefined | null): string {
  return toEntryYmd(d) || fuelSettlementEntryYmd(d);
}

async function mapPool<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  await mapPoolIndexed(items, concurrency, fn);
}

/**
 * Service to handle automated financial settlements for fuel and other expenses.
 * Wallet credits / fuel deductions are written ONLY at Finalize (commitWeeklyStatement).
 */
export const settlementService = {
  /**
   * Reverse Enterprise_Fuel_Sync (and related finalize posts) for a locked week
   * so re-finalize can repost all fills at current ratios.
   */
  async reverseEnterpriseFuelSyncForReport(report: WeeklyFuelReport): Promise<number> {
    const driverId = report.driverId?.trim();
    if (!driverId) return 0;

    const { start: weekKey, end: weekEnd } = reportWeekYmdBounds(report);
    const reportIdCandidates = new Set<string>([
      report.id,
      `${driverId}_${weekKey}`,
      ...(report.vehicleId ? [`${report.vehicleId}_${weekKey}`] : []),
    ].filter(Boolean));

    const txPage = await api.getTransactions(driverId, { limit: 5000 });
    const allTransactions: FinancialTransaction[] = Array.isArray(txPage) ? txPage : [];
    const toDelete: string[] = [];

    for (const tx of allTransactions) {
      if (!tx?.id) continue;
      const rid = tx.metadata?.reportId ? String(tx.metadata.reportId) : '';
      if (rid && reportIdCandidates.has(rid)) {
        toDelete.push(tx.id);
        continue;
      }
      if (tx.metadata?.settlementType === 'Enterprise_Fuel_Sync') {
        const wp = String(tx.metadata?.workPeriodStart || '').split('T')[0];
        if (wp === weekKey) toDelete.push(tx.id);
      }
    }

    for (const id of toDelete) {
      try {
        await api.deleteTransaction(id);
      } catch (e) {
        console.warn(`[SettlementService] Failed to reverse tx ${id}:`, e);
      }
    }

    // Reset fuel entries previously finalized into this statement so they can repost
    try {
      const res = await fetchWithRetry(
        `${API_ENDPOINTS.fuel}/fuel-entries?startDate=${weekKey}&endDate=${weekEnd}&limit=2000`,
        { headers: await requireAuthHeaders(null) },
      );
      if (res.ok) {
        const entries = unwrapFuelEntriesPayload<FuelEntry>(
          await res.json(),
          res.headers.get('X-Total-Count'),
        );
        for (const entry of entries || []) {
          const fbr = entry.metadata?.finalizedByReport
            ? String(entry.metadata.finalizedByReport)
            : '';
          const match =
            (fbr && reportIdCandidates.has(fbr)) ||
            (entry.reconciliationStatus === 'Verified' &&
              entry.driverId === driverId &&
              String(entry.date || '').split('T')[0] >= weekKey &&
              String(entry.date || '').split('T')[0] <= weekEnd);
          if (!match) continue;

          const meta = { ...(entry.metadata || {}) };
          delete (meta as any).finalizedAt;
          delete (meta as any).finalizedByReport;
          delete (meta as any).splitApplied;
          const updated = {
            ...entry,
            reconciliationStatus: 'Pending' as const,
            metadata: meta,
          };
          await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
            method: 'POST',
            headers: await requireAuthHeaders(),
            body: JSON.stringify(updated),
          });
        }
      }
    } catch (e) {
      console.warn('[SettlementService] Failed to reset fuel entries after reverse:', e);
    }

    return toDelete.length;
  },

  // --- Phase 4: Commit Weekly Statement ---
  async loadSettlementDeps(): Promise<{
    vehicles: Awaited<ReturnType<typeof api.getVehicles>>;
    drivers: any[];
    scenarios: FuelScenario[];
  }> {
    const [vehicles, drivers, scenariosResponse] = await Promise.all([
      api.getVehicles(),
      api.getDrivers().catch(() => []),
      fetchWithRetry(`${API_ENDPOINTS.fleetCore}/scenarios`, {
        headers: await requireAuthHeaders(null),
      }),
    ]);
    if (!scenariosResponse.ok) throw new Error('Failed to fetch scenarios');
    const scenarios: FuelScenario[] = await scenariosResponse.json();
    return { vehicles, drivers: drivers || [], scenarios };
  },

  async commitWeeklyStatement(
    report: WeeklyFuelReport,
    entries: FuelEntry[],
    preloaded?: {
      vehicles: Awaited<ReturnType<typeof api.getVehicles>>;
      drivers: any[];
      scenarios: FuelScenario[];
    },
  ): Promise<void> {
    try {
        // 1. Fetch dependencies (or reuse bulk-hoisted set)
        const deps = preloaded ?? (await settlementService.loadSettlementDeps());
        const { vehicles, drivers, scenarios } = deps;
        const vehicle = vehicles.find(v => v.id === report.vehicleId);
        
        if (!vehicle) throw new Error(`Vehicle ${report.vehicleId} not found`);

        // 2. Determine Active Scenario from driver policy (dual-read vehicle fallback)
        const weekStartYmd = reportWeekYmdBounds(report).start;
        const driver = (drivers || []).find(
          (d: any) => d.id === report.driverId || d.driverId === report.driverId,
        );
        const activeScenario =
          resolveActiveFuelPolicyForDriverWeek(
            scenarios,
            report.driverId || driver?.id,
            weekStartYmd,
          )?.scenario ||
          pickScenarioForDriverMembership(
            scenarios,
            report.driverId || driver?.id,
            weekStartYmd,
          );

        if (!activeScenario?.id) {
          throw new Error(`No fuel scenario for driver ${report.driverId} week ${weekStartYmd}`);
        }

        const driverRatio = FuelCalculationService.getBlendedDriverShareRatio(report);

        // Only genuinely pending entries — Verified/Archived/Flagged/Observing skipped.
        const toSettle = entries.filter((entry) => {
          // A statement row never moves driver money — its matched ops row does.
          if (isJaaStatementLedgerRow(entry)) return false;
          const status = entry.reconciliationStatus;
          return !(
            status === 'Verified' ||
            status === 'Archived' ||
            status === 'Flagged' ||
            status === 'Observing'
          );
        });

        const txPage = await api.getTransactions(report.driverId, { limit: 5000 }).catch(() => []);
        const existingTxs: FinancialTransaction[] = Array.isArray(txPage) ? txPage : [];
        const existingByKey = new Map<string, FinancialTransaction>();
        const reversedIds = reversedTransactionIds(existingTxs);
        for (const tx of existingTxs) {
          const key = tx.metadata?.idempotencyKey ? String(tx.metadata.idempotencyKey) : '';
          if (key) existingByKey.set(key, tx);
        }

        await mapPool(toSettle, 5, async (entry) => {
            // Normalize blank payment source before money write
            const paymentSource = normalizeFuelPaymentSourceEnum(
              entry.paymentSource || (entry.metadata as any)?.paymentSource
            );
            const entryForSettle = { ...entry, paymentSource };

            const driverAmount = entry.amount * driverRatio;
            const split = { company: entry.amount - driverAmount, driver: driverAmount };
            
            let walletPayment: Partial<FinancialTransaction> | null = null;
            let payoutDeduction: Partial<FinancialTransaction> | null = null;
            
            if (isGasCardFuelEntry(entryForSettle as FuelEntry)) {
                // Skip fees, declines, and $0 awaiting-statement anchors — no driver money move
                if (!countsInGasCardSpend(entryForSettle as FuelEntry)) {
                    return;
                }
                // Case A: Company Paid (Gas Card) — deduct driver share only
                if (split.driver > FUEL_MONEY_EPS) {
                    payoutDeduction = {
                        type: 'Expense',
                        category: 'Fuel Deduction',
                        description: `Fuel Deduction: Driver Share of ${entry.location || 'Fuel'}`,
                        amount: -Math.abs(split.driver),
                        paymentMethod: 'Cash',
                    };
                }
            } else if (isCompanyCashFuelPaymentSource(paymentSource)) {
                // Case C: Company paid (petty cash / owner's own money) — driver spent
                // nothing, so no credit back; deduct driver share only (like gas card).
                if (split.driver > FUEL_MONEY_EPS) {
                    payoutDeduction = {
                        type: 'Expense',
                        category: 'Fuel Deduction',
                        description: `Fuel Deduction: Driver Share of ${entry.location || 'Fuel'}`,
                        amount: -Math.abs(split.driver),
                        paymentMethod: 'Cash',
                    };
                }
            } else if (isCashStyleFuelPaymentSource(paymentSource)) {
                // Case B: Driver OOP / RideShare / Personal — reimburse full + deduct share
                walletPayment = {
                    type: 'Payment_Received',
                    category: 'Fuel Reimbursement',
                    description: `Fuel Credit: Spent cash on ${entry.location || 'Fuel'}`,
                    amount: Math.abs(entry.amount),
                    paymentMethod: 'Cash',
                    metadata: { isFuelCredit: true }
                };

                if (split.driver > FUEL_MONEY_EPS) {
                    payoutDeduction = {
                        type: 'Expense',
                        category: 'Fuel Deduction',
                        description: `Fuel Deduction: Driver Share of ${entry.location || 'Fuel'}`,
                        amount: -Math.abs(split.driver),
                        paymentMethod: 'Cash',
                    };
                }
            } else {
                console.warn(
                  `[SettlementService] Skipping unsettled paymentSource '${paymentSource}' for entry ${entry.id}`
                );
                return;
            }

            const processTx = async (tx: Partial<FinancialTransaction>, kind: 'credit' | 'deduction') => {
                const { key: idempotencyKey, existing } = pickLiveSettlementKey(
                    enterpriseFuelSyncIdempotencyKey(report.id, entry.id, kind),
                    existingByKey,
                    reversedIds,
                );
                if (existing) {
                    return { saved: existing, created: false };
                }
                const fullTx = {
                    ...tx,
                    id: crypto.randomUUID(),
                    date: entry.date.split('T')[0],
                    time: entry.time,
                    driverId: entry.driverId || report.driverId,
                    vehicleId: entry.vehicleId,
                    status: 'Approved',
                    isReconciled: true,
                    metadata: {
                        ...tx.metadata,
                        sourceId: entry.id,
                        scenarioId: activeScenario.id,
                        settlementType: 'Enterprise_Fuel_Sync',
                        totalCost: entry.amount,
                        companyShare: split.company,
                        driverShare: split.driver,
                        reportId: report.id,
                        workPeriodStart: report.weekStart,
                        workPeriodEnd: report.weekEnd,
                        idempotencyKey,
                    }
                };
                const saved = await api.saveTransaction(fullTx);
                existingByKey.set(idempotencyKey, saved);
                return { saved, created: true };
            };

            let savedTxId: string | undefined = undefined;
            const createdIds: string[] = [];

            try {
              if (walletPayment) {
                  const { saved, created } = await processTx(walletPayment, 'credit');
                  savedTxId = saved.id;
                  if (created && saved.id) createdIds.push(saved.id);
              }
              if (payoutDeduction) {
                  const { saved, created } = await processTx(payoutDeduction, 'deduction');
                  if (created && saved.id) createdIds.push(saved.id);
              }

              const updatedEntry = {
                  ...entry,
                  paymentSource,
                  reconciliationStatus: 'Verified',
                  transactionId: savedTxId || entry.transactionId,
                  metadata: {
                      ...entry.metadata,
                      paymentSource: fuelPaymentSourceToMeta(paymentSource),
                      finalizedAt: new Date().toISOString(),
                      finalizedByReport: report.id,
                      splitApplied: split
                  }
              };

              await fetchWithRetry(`${API_ENDPOINTS.fuel}/fuel-entries`, {
                  method: 'POST',
                  headers: await requireAuthHeaders(),
                  body: JSON.stringify(updatedEntry)
              });
            } catch (entryErr) {
              for (const id of createdIds) {
                try {
                  await api.deleteTransaction(id);
                } catch {
                  /* compensating delete best-effort */
                }
              }
              throw entryErr;
            }
        });
    } catch (error) {
        console.error("Failed to commit weekly statement:", error);
        throw error;
    }
  },

  /**
   * Discovers all financial records associated with a fuel log ID (Expense + Settlement).
   * Uses both explicit metadata IDs and "Signature Matching" (fingerprinting)
   * to catch orphans that lost their explicit links.
   */
  async getRelatedTransactions(fuelEntry: FuelEntry): Promise<FinancialTransaction[]> {
    const driverId = fuelEntry.driverId?.trim();
    const txPage = await api.getTransactions(driverId || undefined, { limit: 5000 });
    const allTransactions: FinancialTransaction[] = Array.isArray(txPage) ? txPage : [];

    // 1. Primary Match: Explicit Metadata Links
    const explicitMatches = allTransactions.filter(t => 
      t.metadata?.sourceId === fuelEntry.id || 
      t.metadata?.linkedFuelId === fuelEntry.id ||
      t.id === fuelEntry.transactionId
    );

    // 2. Secondary Match: Signature/Fingerprint Matching
    // Matches transactions by Vehicle, Date, and Amount (handling both Debit and Credit variants)
    const entryDate = toYmd(fuelEntry.date);
    const signatureMatches = allTransactions.filter(t => {
      // Skip if already found in explicit matches
      if (explicitMatches.some(em => em.id === t.id)) return false;
      // A look-alike linked to a DIFFERENT fill is not ours (repeat saves share vehicle/date/amount)
      const linkedElsewhere = [t.metadata?.sourceId, t.metadata?.linkedFuelId, t.metadata?.fuelEntryId]
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .some((linked) => linked !== '' && linked !== fuelEntry.id);
      if (linkedElsewhere) return false;

      const sameVehicle = t.vehicleId === fuelEntry.vehicleId;
      const sameDate = toYmd(t.date) === entryDate;
      
      // Look for amount matches (Expense - amount, or Settlement - coverage amount)
      const absTxAmount = Math.abs(t.amount);
      const absEntryAmount = Math.abs(fuelEntry.amount);
      
      const sameAmount = absTxAmount === absEntryAmount || 
                         (t.metadata?.totalCost && Math.abs(t.metadata.totalCost) === absEntryAmount);
      
      // We look for Fuel or Reimbursement categories for this vehicle/date/amount
      const relevantCategory = t.category?.toLowerCase().includes('fuel') || t.category?.toLowerCase().includes('reimbursement');
      
      return sameVehicle && sameDate && sameAmount && relevantCategory;
    });

    return [...explicitMatches, ...signatureMatches];
  },

  /**
   * Finds the parent FuelEntry for a given financial transaction.
   */
  async getParentFuelEntry(transaction: FinancialTransaction): Promise<FuelEntry | null> {
    const { fuelService } = await import('./fuelService');
    const sourceId = transaction.metadata?.sourceId || transaction.metadata?.linkedFuelId;
    if (sourceId) {
      const match = await fuelService.getFuelEntry(String(sourceId)).catch(() => null);
      if (match) return match;
    }

    const txDay = toYmd(transaction.date);
    const windowStart = addDaysYmd(txDay, -14);
    const fuelEntries = await fuelService.getFuelEntries({
      startDate: windowStart,
      endDate: txDay,
      limit: 500,
    });
    const absTxAmount = Math.abs(transaction.amount);
    
    return fuelEntries.find(e => {
      const sameVehicle = e.vehicleId === transaction.vehicleId;
      const sameDate = toYmd(e.date) === txDay;
      const sameAmount = Math.abs(e.amount) === absTxAmount || 
                         (transaction.metadata?.totalCost && Math.abs(e.amount) === Math.abs(transaction.metadata.totalCost));
      
      return sameVehicle && sameDate && sameAmount;
    }) || null;
  },

  /**
   * @deprecated Money posts only at Finalize via commitWeeklyStatement.
   * Kept as a no-op so portal/legacy callers do not create early RideShare_Cash_Offset rows.
   */
  async processFuelSettlement(_entryOrTx: FuelEntry | FinancialTransaction, _scenarios: FuelScenario[]): Promise<FinancialTransaction | null> {
    console.log('[SettlementService] processFuelSettlement skipped — Finalize-only settlement writer');
    return null;
  },

  /**
   * @deprecated Stop-to-stop Charge Gap is disabled (audit 2026-09-15 C-2/C-3/C-4).
   * Money must post via server recommend→approve with window driver resolution.
   * Kept as a no-op so any stale UI caller cannot write Gap_Deduction rows.
   */
  async processGapDeduction(_bucket: OdometerBucket): Promise<FinancialTransaction | null> {
    console.log('[SettlementService] processGapDeduction skipped — stop-to-stop charges disabled pending rebuild');
    return null;
  }
};