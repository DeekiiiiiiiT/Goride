/**
 * Business Finance — one simple Overview page (Stitch "business-finance-simple", Screens 1, 3–6, 20).
 * Review: docs/business-finance-simplify-review.md. The old tabs (Overview checks, Profit & Loss,
 * Cash & Bank, Expenses, Budgets, Driver Balances, Workbench) were removed there: each now lives on
 * its own page (Bank Deposits, Driver Settlements, InDrive Wallet, Expense Hub). Profit & Loss folds
 * open on this page; "Owed to owner" is a "Needs your attention" row with Mark repaid.
 */
import React from 'react';
import { BusinessFinanceOverview } from './simple/BusinessFinanceOverview';
import type { BusinessFinanceTab } from './types';

type Props = {
  onNavigate?: (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;
  onOpenDriver?: (driverId: string) => void;
  /** Kept for old links (e.g. legacy Financial Analytics); every tab now opens the one Overview. */
  initialTab?: BusinessFinanceTab;
  /** Vehicle deep links now open Expense Hub directly (App.openExpenseHubForVehicle). */
  expensesInitialVehicleId?: string;
};

export function BusinessFinancePage({ onNavigate }: Props) {
  return <BusinessFinanceOverview onNavigate={onNavigate} />;
}
