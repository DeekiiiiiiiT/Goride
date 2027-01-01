import { describe, expect, it } from 'vitest';
import { parseJaaStatementSummary } from './jaaStatementSummaryXls';

// Real Nov 2026 JAA Statement Summary layout (account renamed). [row, { column: value }]
const CELLS: Array<[number, Record<string, string | number>]> = [
  [4, { 32: 'JAA Invoice No. 01000001' }],
  [9, { 7: 46327, 12: 'TO', 14: 46356 }],
  [13, { 2: 'Account No :', 5: '00001234 - TEST FLEET' }],
  [53, { 2: 'PREVIOUS BALANCE', 4: 'VENDOR CHARGES', 10: 'FEES', 16: 'GCT', 19: 'APPLIED INTEREST', 21: 'TOTAL CHARGES', 27: 'LESS PAYMENTS', 36: 'CLOSING BALANCE' }],
  [54, { 2: -640.25, 4: 40000, 10: 352, 16: 52.8, 19: 0, 21: 34402.11, 27: -40000, 36: -235.45 }],
  [58, { 28: 'SERVICE FEES', 40: 352 }],
  [61, { 28: 'REGISTRATION FEES', 40: 0 }],
  [64, { 28: 'REPLACEMENT CARD FEES', 40: 0 }],
  [65, { 28: 'LOST CARD FEES', 40: 0 }],
  [66, { 28: 'COST MONITORING FEES', 40: 0 }],
];

function matrix(): unknown[][] {
  const rows: unknown[][] = [];
  for (let i = 0; i <= 66; i++) rows[i] = Array(42).fill('');
  for (const [i, o] of CELLS) for (const [k, v] of Object.entries(o)) rows[i][Number(k)] = v;
  return rows;
}

describe('parseJaaStatementSummary', () => {
  it("reads Roam's JAA account for the month", () => {
    expect(parseJaaStatementSummary(matrix())).toEqual({
      companyCode: '00001234',
      accountLabel: '00001234 - TEST FLEET',
      invoiceNo: '01000001',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      previousBalance: -640.25,
      vendorCharges: 40000,
      fees: 352,
      gct: 52.8,
      appliedInterest: 0,
      totalCharges: 34402.11,
      payments: -40000,
      closingBalance: -235.45,
      feeBreakdown: { service: 352, registration: 0, replacement_card: 0, lost_card: 0, cost_monitoring: 0 },
    });
  });

  it('refuses a file with no account number', () => {
    expect(() => parseJaaStatementSummary([['nothing']])).toThrow(/account number/);
  });
});
