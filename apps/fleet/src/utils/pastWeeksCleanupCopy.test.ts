import { describe, expect, it } from 'vitest';
import { formatMoney } from '../components/business-finance/money';
import {
  bannerLabel,
  cleanupProgress,
  openCloseWeeksFromStatus,
  CORRECTION_HISTORY_TOTAL,
  correctionHistoryNote,
  correctionLineReason,
  fuelSummaryRows,
  keptRepairCopy,
  landingWeekBlock,
  legacyFooter,
  outlookSentence,
  owesPhrase,
  payoutSummary,
  plainCorrectionBlock,
  writeOffReasonOk,
} from './pastWeeksCleanupCopy';

describe('past weeks cleanup wording', () => {
  it('says who owes whom without a bare minus', () => {
    expect(owesPhrase(-11465.32, 'Keron')).toBe(`Keron owes ${formatMoney(11465.32)}`);
    expect(owesPhrase(4701.72, 'Keron')).toBe(`You owe Keron ${formatMoney(4701.72)}`);
    expect(owesPhrase(-11465.32, 'Keron')).not.toMatch(/-/);
    expect(owesPhrase(4701.72, 'Keron')).toBe(`You owe Keron ${formatMoney(4701.72)}`);
  });

  it('summarises the audited correction buckets and the open-week outlook', () => {
    const lines = [
      ...Array.from({ length: 24 }, (_, index) => {
        const day = new Date(Date.UTC(2026, 0, 19) + index * 7 * 86400000);
        return { sourceWeek: day.toISOString().slice(0, 10), amount: 5000 };
      }),
      { sourceWeek: '2026-07-27', amount: 20293.97 },
      { sourceWeek: '2026-08-03', amount: -5925.34 },
      { sourceWeek: '2026-08-10', amount: -16672.26 },
      { sourceWeek: '2026-08-17', amount: -10197.22 },
      { sourceWeek: '2026-08-24', amount: -24180.02 },
      { sourceWeek: '2026-08-31', amount: -7910.54 },
    ];
    const summary = fuelSummaryRows(lines, -12950.60, 'Keron');
    expect(summary.buckets.early).toBe(140293.97);
    expect(summary.buckets.august).toBe(-64885.38);
    expect(summary.buckets.net).toBe(62457.99);
    expect(summary.rows[0].phrase).toBe(`You owe Keron ${formatMoney(140293.97)}`);
    expect(summary.rows[1].phrase).toBe(`Keron owes ${formatMoney(64885.38)}`);
    expect(summary.rows[2].phrase).toBe(`Keron owes ${formatMoney(12950.60)}`);
    expect(summary.rows[3].phrase).toBe(`You owe Keron ${formatMoney(62457.99)}`);
    expect(summary.rows.map((row) => row.phrase).join(' ')).not.toMatch(/-/);

    expect(outlookSentence({
      weeks: [
        { week: '2025-12-08', amount: -75098.43 },
        { week: '2025-12-15', amount: 0 },
        { week: '2025-12-22', amount: 0 },
        { week: '2025-12-29', amount: 0 },
        { week: '2026-01-05', amount: 0 },
        { week: '2026-01-12', amount: 0 },
      ],
      actions: ['carry', 'carry', 'carry', 'carry', 'carry', 'carry'],
      correctionHistoryNet: 75408.59,
      driverName: 'Keron',
    })).toBe(
      `If you keep all six older weeks, they roughly cancel the fuel corrections. The open week moves by about ${formatMoney(310.16)} that you owe Keron.`,
    );
    expect(legacyFooter({
      weeks: [{ amount: -75098.43 }],
      actions: ['carry'],
      driverName: 'Keron',
    })).toBe(`Keeping: Keron owes ${formatMoney(75098.43)} → added to this week. Writing off: ${formatMoney(0)}.`);
  });

  it('uses the driver name instead of he or his', () => {
    expect(plainCorrectionBlock(
      'The Oct 12 amount he owes is not on the open week yet.',
      'Keron',
    )).toBe('The Oct 12 amount Keron owes is not on the open week yet, so corrections cannot be posted.');
    expect(correctionLineReason(-10, 'Keron')).toBe("Credited gas-card fuel Keron didn't pay");
    expect(correctionLineReason(10, 'Keron')).toBe('Fuel charged twice');
    expect(correctionHistoryNote()).toContain(formatMoney(CORRECTION_HISTORY_TOTAL));
    expect(correctionHistoryNote()).not.toMatch(/\bhe\b|\bhis\b/i);
    expect(landingWeekBlock('2026-10-26')).toMatch(/Oct 19/);
    expect(landingWeekBlock('2026-10-26')).toMatch(/Oct 26/);
    expect(landingWeekBlock('2026-10-19')).toBeNull();
    expect(bannerLabel('Keron', 1)).toBe('Past-week clean-up for Keron · Step 1 of 4: Older weeks');
    expect(payoutSummary(8, 13225.66, 'Keron')).toContain(formatMoney(13225.66));
    expect(writeOffReasonOk('no')).toBe(false);
    expect(writeOffReasonOk('done')).toBe(true);
    expect(writeOffReasonOk('before the books')).toBe(true);
    expect(keptRepairCopy('Keron', [
      { week: '2025-12-29', keep: -11430.19 },
      { week: '2026-01-12', keep: 2538.73 },
    ], -8891.46)).toContain(`Together, Keron owes ${formatMoney(8891.46)} on the open week.`);
  });

  it('follows the server step and the server list of weeks still open', () => {
    expect(cleanupProgress(1, false)).toBe(1);
    expect(cleanupProgress(2, false)).toBe(2);
    expect(cleanupProgress('done', false)).toBe(5);
    expect(cleanupProgress(4, true)).toBe(5);
    expect(openCloseWeeksFromStatus({
      openCloseWeeks: ['2026-09-07', '2026-09-21'],
      nextCloseWeek: '2026-09-07',
    })).toEqual(['2026-09-07', '2026-09-21']);
    expect(openCloseWeeksFromStatus({ openCloseWeeks: [], nextCloseWeek: '2026-09-07' })).toEqual([]);
    expect(openCloseWeeksFromStatus({ nextCloseWeek: '2026-09-14' })).toEqual([
      '2026-09-14',
      '2026-09-21',
      '2026-09-28',
      '2026-10-05',
    ]);
  });
});
