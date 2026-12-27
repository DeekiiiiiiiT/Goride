import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(__dirname, '../../components/business-finance/bank-cards');
const read = (f: string) => readFileSync(resolve(DIR, f), 'utf8');

describe('Bank & Cards UI contract (docs/bank-and-cards-plan.md §6, §10)', () => {
  it('page has the 4 tabs and 44px targets', () => {
    const page = read('BankCardsPage.tsx');
    for (const t of ["['transactions', 'Transactions']", "['deposits', 'Deposits']", "['statements', 'Statements']", "['accounts', 'Accounts']"]) {
      expect(page).toContain(t);
    }
    expect(page).toMatch(/min-h-\[44px\]/);
    expect(page).toContain('Upload statement');
    expect(page).toContain("See your fleet's bank payments in one place");
  });

  it('keeps every old Bank Deposits action', () => {
    const deposits = read('DepositsTab.tsx');
    for (const label of ['Confirm', 'Enter amount', 'Edit', 'Undo', 'Show older weeks', 'How much came in?']) {
      expect(deposits).toContain(label);
    }
    expect(deposits).toContain('upsertFleetBankConfirm');
    expect(deposits).toContain('deleteFleetBankConfirm');
    const accounts = read('AccountsTab.tsx');
    expect(accounts).toContain('Save IDs');
    expect(accounts).toContain('upsertOrganizationSettings');
  });

  it('payment panel and dialogs have their buttons', () => {
    const panel = read('LinePanel.tsx');
    for (const label of ['Record expense', "It's a transfer", 'Not business', 'Link to this bill', 'Not this one', 'Unlink', 'Put back to review', "It's other business income", 'A driver paid me', 'Cash I lodged']) {
      expect(panel).toContain(label);
    }
    for (const label of ['I paid a driver', 'Change weeks', 'Link and mark cleared', 'Also matches', 'Open week']) {
      expect(panel).toContain(label);
    }
    for (const label of ['Log it and link', 'Link these', 'Which weeks', 'Left over']) {
      expect(read('DriverPaidDialog.tsx')).toContain(label);
    }
    for (const label of ['Given back', 'Open Driver Settlements', 'No payout is logged near', 'Link with this reason']) {
      expect(read('DriverPayoutDialog.tsx')).toContain(label);
    }
    expect(read('TransactionsTab.tsx')).toContain('Accept all suggested');
    const upload = read('UploadWizard.tsx');
    for (const label of ['Tell Roam how to read this file', 'Save anyway', "We couldn't read this file", 'Try another file']) {
      expect(upload).toContain(label);
    }
  });

  it('never uses browser pop-ups', () => {
    for (const f of readdirSync(DIR).filter((n) => n.endsWith('.tsx'))) {
      const src = read(f);
      expect(src, f).not.toMatch(/window\.(confirm|alert|prompt|open)\(/);
      expect(src, f).not.toMatch(/target="_blank"/);
    }
  });
});
