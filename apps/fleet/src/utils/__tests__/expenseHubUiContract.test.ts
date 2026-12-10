import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');

describe('Expense Hub accessibility & UI contract', () => {
  // Review §5 / §8 Round 2: the Hub is 3 tabs (Expenses · Approvals · Recurring). The old
  // "Register" tab and "Recurring expenses" label were dropped with the simple Stitch Hub.
  it('hub uses min 44px touch targets and the 3 tabs', () => {
    const hub = readFileSync(
      resolve(ROOT, 'components/business-finance/simple/hub/ExpenseHub.tsx'),
      'utf8',
    );
    expect(hub).toMatch(/min-h-\[44px\]/);
    expect(hub).toContain("['expenses', 'Expenses']");
    expect(hub).toContain("['approvals', 'Approvals']");
    expect(hub).toContain("['recurring', 'Recurring']");
    expect(hub).not.toMatch(/'Register'/);
    expect(hub).not.toMatch(/'settings'/);
  });

  it('hub components exist for full workflow', () => {
    const files = [
      'ExpenseHubShell.tsx',
      'ExpenseHubPage.tsx',
      'ExpenseHubOverview.tsx',
      'ExpenseHubSpendOverTime.tsx',
      'ExpenseHubRegister.tsx',
      'ExpenseHubNewExpenseWizard.tsx',
      'ExpenseHubRules.tsx',
      'ExpenseHubRuleBuilder.tsx',
      'ExpenseHubApprovals.tsx',
      'ExpenseHubDetail.tsx',
      'ExpenseHubVendors.tsx',
    ];
    for (const f of files) {
      expect(existsSync(resolve(ROOT, `components/business-finance/expense-hub/${f}`))).toBe(true);
    }
  });

  it('exposes Expense Hub (with Recurring expenses) in Business Finance nav', () => {
    const navModel = readFileSync(resolve(ROOT, 'components/layout/fleetNavModel.ts'), 'utf8');
    const app = readFileSync(resolve(ROOT, 'App.tsx'), 'utf8');
    const hub = readFileSync(
      resolve(ROOT, 'components/business-finance/simple/hub/ExpenseHub.tsx'),
      'utf8',
    );
    const page = readFileSync(
      resolve(ROOT, 'components/business-finance/expense-hub/ExpenseHubPage.tsx'),
      'utf8',
    );
    expect(navModel).toContain("id: 'expense-hub'");
    expect(navModel).toContain("label: 'Expense Hub'");
    expect(navModel).not.toContain("id: 'expense-accounting'");
    expect(app).toContain("currentPage === 'expense-hub'");
    expect(app).toContain('<ExpenseHubPage');
    expect(page).toContain('<ExpenseHub');
    expect(hub).toContain("['recurring', 'Recurring']");
    expect(hub).toContain('<RecurringTab');
  });

  it('Stitch inventory documents all 18 screens', () => {
    const md = readFileSync(resolve(ROOT, 'docs/expense-hub-stitch-screens.md'), 'utf8');
    const required = [
      'Expense Hub — Overview (Mobile)',
      'Expense Hub — Overview (Desktop)',
      'Expense Hub — Expense Register (Mobile)',
      'Expense Hub — Expense Register (Desktop)',
      'Expense Hub — New Expense: Details (Mobile)',
      'Expense Hub — New Expense: Details (Desktop)',
      'Expense Hub — New Expense: Allocate & Review (Mobile)',
      'Expense Hub — New Expense: Allocate & Review (Desktop)',
      'Expense Hub — Recurring Rules (Mobile)',
      'Expense Hub — Recurring Rules (Desktop)',
      'Expense Hub — Rule Builder: Assign Vehicles (Mobile)',
      'Expense Hub — Rule Builder: Assign Vehicles (Desktop)',
      'Expense Hub — Approvals Queue (Mobile)',
      'Expense Hub — Approvals Queue (Desktop)',
      'Expense Hub — Expense Detail & Payment (Mobile)',
      'Expense Hub — Expense Detail & Payment (Desktop)',
      'Expense Hub — Categories & Vendors (Mobile)',
      'Expense Hub — Categories & Vendors (Desktop)',
    ];
    for (const title of required) {
      expect(md).toContain(title);
    }
  });
});
