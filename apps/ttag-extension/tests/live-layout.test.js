import { describe, expect, it } from 'vitest';
import '../src/parse.js';
import { optionForTag } from '../src/core.js';

const P = globalThis.RoamTtagParse;

// Layouts copied from the live T-Tag site (20 Dec 2026), numbers changed.
describe('live T-Tag layouts', () => {
  it('reads tag cards from the /etc-tag page text', () => {
    const page = [
      'Hi test user', 'Logout', 'Dashboard', 't-Tag', 'Version : 2.3.0',
      'List of Products and Swipe Cards',
      'Toyota CHR 2018', 'Preloaded Tag', 'ACTIVE', 'Last Updated', '20 Dec 2026 08:01 PM',
      'Balance', 'JMD 830.00', 'Product A/C No: 212100236430',
      'Toyota Roomy - 5179KZ', 'Preloaded Tag', 'ACTIVE', 'Last Updated', '20 Dec 2026 08:01 PM',
      'Balance', 'JMD 2,179.00', 'Product A/C No: 212100286450',
      'Quick Action', 'Auto Topup', '2 Swipe Cards', 'Swipe Card Number',
    ].join('\n');
    const out = P.parseTagCardsText(page);
    expect(out.ok).toBe(true);
    expect(out.tags).toEqual([
      { tagNumber: '212100236430', tagName: 'Toyota CHR 2018', status: 'ACTIVE', balanceMinor: 83000, balanceAt: '2026-12-20T20:01:00-05:00' },
      { tagNumber: '212100286450', tagName: 'Toyota Roomy - 5179KZ', status: 'ACTIVE', balanceMinor: 217900, balanceAt: '2026-12-20T20:01:00-05:00' },
    ]);
  });

  it('refuses a page with no tag cards or an unreadable balance', () => {
    expect(P.parseTagCardsText('Dashboard\nQuick Action').ok).toBe(false);
    expect(P.parseTagCardsText('Car\nACTIVE\nBalance\nsoon\nProduct A/C No: 1').ok).toBe(false);
  });

  it('reads passages with the live "Topup Amount" heading and skips the no-records row', () => {
    const head = ['Plaza Name', 'Plaza Lane ID', 'Date & Time', 'Topup Amount'];
    const empty = P.parsePassagesTable([head, ['No records found !']]);
    expect(empty).toEqual({ ok: true, rows: [], noRecords: true });
    const rows = P.parsePassagesTable([head, ['Spanish Town', 'L03', '15 Dec 2026 07:12 AM', 'JMD 390.00']]);
    expect(rows.ok).toBe(true);
    expect(rows.rows[0]).toEqual({ plazaName: 'Spanish Town', laneId: 'L03', occurredAt: '2026-12-15T07:12:00-05:00', amountMinor: 39000 });
  });

  it('reads top-ups with the live headings', () => {
    const head = ['Product Account Number', 'Transactions ID', 'Payment', 'Top Up Status', 'Top Up Type',
      'Date & Time', 'Discount / Bonus', 'Payment After Discount / Bonus', 'Topup Amount'];
    expect(P.parseTopupsTable([head, ['No records found !']])).toEqual({ ok: true, topups: [], noRecords: true });
    const out = P.parseTopupsTable([head, ['212100286450', 'TX123', 'JMD 2,000.00', 'Success', 'Online',
      '18 Dec 2026 09:30 AM', 'JMD 0.00', 'JMD 2,000.00', 'JMD 2,000.00']]);
    expect(out.ok).toBe(true);
    expect(out.topups[0]).toEqual({ transactionId: 'TX123', tagNumber: '212100286450', occurredAt: '2026-12-18T09:30:00-05:00', amountMinor: 200000, status: 'Success' });
  });

  it('finds the tag in the live history drop-down ("212100286450 : Active")', () => {
    const options = [{ value: '11', text: '212100236430 : Active' }, { value: '22', text: '212100286450 : Active' }];
    expect(optionForTag(options, '212100286450')).toBe('22');
  });

  it('reads top-ups exactly as the live page gives them (two-line heading and date, "-" bonus)', () => {
    const head = ['Product\nAccount Number', 'Transactions ID', 'Payment', 'Top Up Status', 'Top Up Type',
      'Date & Time', 'Discount / Bonus', 'Payment After\nDiscount / Bonus', 'Topup Amount'];
    const out = P.parseTopupsTable([
      head,
      ['212100286450', 'B6A0FC79F7', 'Success', 'Success', '', '14 Dec 2026\n10:58 AM', '-', ' JMD 0.00', ' JMD 5,000.00'],
      ['212100286450', 'FD6175576F', 'Failure', 'Failure', '', '14 Dec 2026\n10:57 AM', '-', ' JMD 0.00', ' JMD 5,000.00'],
    ]);
    expect(out.ok).toBe(true);
    expect(out.topups.map((t) => [t.transactionId, t.status, t.amountMinor, t.occurredAt])).toEqual([
      ['B6A0FC79F7', 'Success', 500000, '2026-12-14T10:58:00-05:00'],
      ['FD6175576F', 'Failure', 500000, '2026-12-14T10:57:00-05:00'],
    ]);
  });

  it('reads the live passage rows once the hidden tag cell is left out', () => {
    const out = P.parsePassagesTable([
      ['Plaza Name', 'Plaza Lane ID', 'Date & Time', 'Topup Amount'],
      ['Portmore West', 'R04', '14 Dec 2026 10:03 AM', ' JMD -390.00'],
      ['Vineyards East', 'E06', '14 Dec 2026 06:28 AM', ' JMD -840.00'],
    ]);
    expect(out.ok).toBe(true);
    expect(out.rows.map((r) => r.amountMinor)).toEqual([-39000, -84000]);
  });

  it('reads rebates from the real headings: one tag, Virtual plaza, JMD 39.00 and local date', () => {
    const head = ['Product\nAccount Number', 'Plaza Name', 'Rebate Amount', 'Rebate Date & Time'];
    const out = P.parseRebatesTable([
      head,
      ['212100286450', 'Virtual plaza', 'JMD 39.00', '18 Dec 2026 01:45 PM'],
    ]);
    expect(out).toEqual({
      ok: true,
      rebates: [{
        tagNumber: '212100286450',
        plazaName: 'Virtual plaza',
        occurredAt: '2026-12-18T13:45:00-05:00',
        amountMinor: 3900,
      }],
      noRecords: false,
    });
  });

  it('reads the empty rebate page ("No records found !") and refuses a changed heading', () => {
    const head = ['Product Account Number', 'Plaza Name', 'Rebate Amount', 'Rebate Date & Time'];
    expect(P.parseRebatesTable([head, ['No records found !']])).toEqual({ ok: true, rebates: [], noRecords: true });
    const changed = P.parseRebatesTable([['Account', 'Plaza', 'Amount', 'Date'], ['x', 'y', 'JMD 39.00', '18 Dec 2026 01:45 PM']]);
    expect(changed.ok).toBe(false);
    expect(changed.missing).toContain('Product Account Number');
    expect(changed.missing).toContain('Rebate Date & Time');
  });
});
