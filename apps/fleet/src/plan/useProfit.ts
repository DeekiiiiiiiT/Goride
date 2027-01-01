import { useMemo } from 'react';
import { COST_FEATURE, profitWords } from '@roam/finance-core';
import { useServiceLineScope } from '../contexts/ServiceLineScopeContext';
import { usePlan } from './PlanContext';

/** How profit is named on every money page, and which cost lines belong there. */
export function useProfit() {
  const plan = usePlan();
  const { rentalVisible, rideshareVisible, rushVisible } = useServiceLineScope();
  const rentalOnly = rentalVisible && !rideshareVisible && !rushVisible;
  return useMemo(() => ({
    ...profitWords(plan.on, rentalOnly),
    /** Old money from before a change still counts in the totals, so its line stays. */
    line: (cost: string, amount: number) => Math.abs(amount) > 0.005 || plan.has(COST_FEATURE[cost] ?? '') || !COST_FEATURE[cost],
  }), [plan, rentalOnly]);
}
