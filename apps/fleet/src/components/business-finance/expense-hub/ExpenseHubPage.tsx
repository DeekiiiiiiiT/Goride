import { ExpenseHub } from '../simple/hub/ExpenseHub';
/** Old subview names still used in links: overview / register → Expenses. */
export type ExpenseHubSubview = 'overview' | 'register' | 'approvals' | 'recurring';

type Props = {
  onNavigate?: (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;
  initialVehicleId?: string;
  initialSubview?: ExpenseHubSubview;
  initialStart?: string;
  initialEnd?: string;
};

/**
 * Expense Hub page (App.tsx `expense-hub`). Renders the simple Stitch Hub
 * (docs/business-finance-simplify-review.md §5): Expenses · Approvals · Recurring.
 * Old subviews map in: overview / register → Expenses.
 */
export function ExpenseHubPage({ onNavigate, initialVehicleId, initialSubview, initialStart, initialEnd }: Props) {
  return (
    <ExpenseHub
      onNavigate={onNavigate}
      initialVehicleId={initialVehicleId}
      initialSubview={initialSubview}
      initialStart={initialStart}
      initialEnd={initialEnd}
    />
  );
}
