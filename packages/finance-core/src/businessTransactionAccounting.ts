export type BusinessTransactionEventType =
  | 'maintenance'
  | 'operating_expense'
  | 'other_income';

export type BusinessTransactionClassification = {
  eventType: BusinessTransactionEventType;
  direction: 'inflow' | 'outflow';
};

export const EXPENSE_CATEGORIES = new Set([
  'insurance',
  'registration',
  'cash collection fees',
  'bank charges',
  'office expenses',
  'software/subscription',
  'marketing',
  'supplier payment',
  'other expenses',
]);

/**
 * Paying off a car loan or paying tax is not a running cost of the business (acct-tax TAX-04).
 * A car loan payment reduces the loan (Statements → Loans); tax paid is a tax payment, not
 * profit. These never enter the profit ledger as operating costs.
 */
export const NOT_A_COST_CATEGORIES = new Set([
  'vehicle payment',
  'tax payment',
]);

export const INCOME_CATEGORIES = new Set([
  'surge pricing',
  'bonuses',
  'other income',
]);

/**
 * Classify posted manual business transactions only. Fuel, Toll, wallet and
 * trip-derived categories return null because specialized writers own them.
 */
export function classifyPostedBusinessTransaction(
  categoryInput: unknown,
  statusInput: unknown = 'Completed',
): BusinessTransactionClassification | null {
  const status = String(statusInput ?? 'Completed').trim().toLowerCase();
  if (!['completed', 'approved', 'verified', 'reconciled'].includes(status)) return null;

  const category = String(categoryInput ?? '').trim().toLowerCase();
  // Toll tag ledger categories — canonical toll writers own P&L; never double-count top-ups.
  if (
    category === 'toll top-up' ||
    category === 'toll usage' ||
    category === 'toll refund' ||
    category === 'toll adjustment' ||
    category === 'tolls' ||
    category === 'toll'
  ) {
    return null;
  }
  if (NOT_A_COST_CATEGORIES.has(category)) return null;
  if (category === 'maintenance') {
    return { eventType: 'maintenance', direction: 'outflow' };
  }
  if (EXPENSE_CATEGORIES.has(category)) {
    return { eventType: 'operating_expense', direction: 'outflow' };
  }
  if (INCOME_CATEGORIES.has(category)) {
    return { eventType: 'other_income', direction: 'inflow' };
  }
  return null;
}
