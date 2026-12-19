import React from 'react';
import { TabbedTransactionList } from '../finance/TabbedTransactionList';
import { BusinessFinanceDeskChrome } from '../business-finance/BusinessFinanceDeskChrome';
import { BusinessFinanceStrip } from '../fleet-financials/settlements/settlementsLook';
import { Skeleton } from '../ui/skeleton';

/**
 * Ledgers desk (page id transaction-list). Analytics mode removed (F-32).
 * Phone and tablet: the Business Finance pill strip at the top (Stitch file 13, screens 72–76);
 * desktop keeps the breadcrumb.
 */
export function TransactionsPage({
  onBackToBusinessFinance,
  onOpenTollRecon,
  onOpenWeekRecon,
  onNavigate,
}: {
  onBackToBusinessFinance?: () => void;
  onOpenTollRecon?: (opts: { startYmd: string; endYmd: string }) => void;
  onOpenWeekRecon?: (weekKey: string) => void;
  /** Opens another Business Finance page from the phone pill strip. */
  onNavigate?: (page: string) => void;
}) {
  return (
    <div className="space-y-4">
      <BusinessFinanceStrip current="transaction-list" onNavigate={onNavigate} />
      {onBackToBusinessFinance && (
        <BusinessFinanceDeskChrome deskLabel="Ledgers" onBack={onBackToBusinessFinance} />
      )}
      <React.Suspense
        fallback={
          <div className="space-y-4" aria-busy="true" aria-label="Loading ledgers">
            <Skeleton className="h-10 w-56" />
            <div className="grid gap-3 grid-cols-3 lg:grid-cols-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="hidden lg:block h-24 w-full" />
            </div>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
          </div>
        }
      >
        <TabbedTransactionList onOpenTollRecon={onOpenTollRecon} onOpenWeekRecon={onOpenWeekRecon} />
      </React.Suspense>
    </div>
  );
}
