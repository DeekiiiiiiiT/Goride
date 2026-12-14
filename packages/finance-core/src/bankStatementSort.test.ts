import { describe, expect, it } from 'vitest';
import { ruleMatches, sortStatementLines, type SortInput, type SortLine } from './bankStatementSort.ts';
import { ruleWords } from './bankStatementLines.ts';

const accounts: SortInput['accounts'] = [
  { id: 'bank', kind: 'bank', last4: '4821', nickname: 'Sagicor current account', paidFromAccountId: null },
  { id: 'visa', kind: 'card', last4: '1234', nickname: 'Sagicor Visa business', paidFromAccountId: 'bank' },
];

const empty: SortInput = { accounts, rules: [], bills: [], fuel: [], tolls: [], confirmedWeeks: [], otherLines: [] };

const line = (id: string, accountId: string, postedOn: string, amount: number, description: string): SortLine => ({
  id,
  accountId,
  postedOn,
  amount,
  description,
});

describe('sortStatementLines', () => {
  it('new spending with nothing to match is To review', () => {
    const r = sortStatementLines([line('a', 'visa', '2026-12-07', -12600, 'AMAZON MKTPLACE')], empty);
    expect(r.get('a')).toMatchObject({ kind: 'spending', status: 'to_review', suggestion: null });
  });

  it('a record rule only suggests — never records', () => {
    const r = sortStatementLines([line('a', 'visa', '2026-12-10', -3500, 'POS DIGICEL TOPUP 4410 KINGSTON')], {
      ...empty,
      rules: [{ id: 'r1', matchWords: 'DIGICEL TOPUP', action: 'record', category: 'Phone & internet', vendorId: 'v1', vendorName: 'Digicel', vehicleIds: [], transferAccountId: null }],
    });
    expect(r.get('a')).toMatchObject({ status: 'suggested', ruleId: 'r1', suggestion: { type: 'record', category: 'Phone & internet' } });
  });

  it('an ignore rule marks not business', () => {
    const r = sortStatementLines([line('a', 'visa', '2026-12-02', -2180, 'KFC NEW KINGSTON')], {
      ...empty,
      rules: [{ id: 'r2', matchWords: 'KFC', action: 'ignore', category: null, vendorId: null, vendorName: null, vehicleIds: [], transferAccountId: null }],
    });
    expect(r.get('a')).toMatchObject({ status: 'not_business', decidedByRoam: true });
  });

  it('a payout links to a week already confirmed with the same money', () => {
    const r = sortStatementLines(
      [line('p', 'bank', '2026-12-09', 48920.4, 'ACH Clearing Deposit VISA PAYMENTS U BER BV CREDIT')],
      { ...empty, confirmedWeeks: [{ weekStartYmd: '2026-11-30', platform: 'uber', amountReceived: 48920.4, bankDateYmd: '2026-12-09' }] },
    );
    expect(r.get('p')).toMatchObject({ kind: 'payout', status: 'linked', linkType: 'deposit_week', linkId: '2026-11-30|uber' });
  });

  it('a payout with no confirmed week waits for review', () => {
    const r = sortStatementLines([line('p', 'bank', '2026-12-02', 51204.75, 'U BER BV CREDIT VISA')], empty);
    expect(r.get('p')).toMatchObject({ kind: 'payout', status: 'to_review' });
  });

  it('pairs the two sides of a card payment as a transfer', () => {
    const r = sortStatementLines([line('b', 'bank', '2026-12-07', -40000, 'PAYMENT TO CARD ****1234')], {
      ...empty,
      otherLines: [{ ...line('c', 'visa', '2026-12-08', 40000, 'PAYMENT RECEIVED - THANK YOU'), status: 'to_review' }],
    });
    expect(r.get('b')).toMatchObject({ status: 'transfer', linkType: 'transfer_line', linkId: 'c' });
  });

  it('links a company-paid fuel fill on the same day', () => {
    const r = sortStatementLines([line('f', 'visa', '2026-12-09', -8200, 'TOTAL HALF WAY TREE')], {
      ...empty,
      fuel: [{ id: 'fuel-1', date: '2026-12-09', amount: 8200, plate: '5404LK' }],
    });
    expect(r.get('f')).toMatchObject({ status: 'linked', linkType: 'fuel_entry', linkId: 'fuel-1' });
  });

  it('one fuel fill is never linked to two payments', () => {
    const r = sortStatementLines(
      [line('f1', 'visa', '2026-12-09', -8200, 'TOTAL'), line('f2', 'visa', '2026-12-09', -8200, 'TOTAL')],
      { ...empty, fuel: [{ id: 'fuel-1', date: '2026-12-09', amount: 8200, plate: '5404LK' }] },
    );
    expect(r.get('f1')?.status).toBe('linked');
    expect(r.get('f2')?.status).toBe('to_review');
  });

  it('suggests a bill that is already in Expense Hub, with reasons', () => {
    const r = sortStatementLines([line('x', 'visa', '2026-12-08', -8500, 'ISLAND AUTO PARTS LTD')], {
      ...empty,
      bills: [{ id: 'doc-1', date: '2026-12-08', amount: 8500, vendorName: 'Island Auto Parts', description: 'Brake pads and rotors', paid: true }],
    });
    expect(r.get('x')).toMatchObject({
      status: 'suggested',
      suggestion: { type: 'link', linkType: 'expense_doc', linkId: 'doc-1', reasons: ['Same amount', 'Same day', 'Same vendor'] },
    });
  });

  it('bank charges are suggested as Bank fees', () => {
    const r = sortStatementLines([line('s', 'bank', '2026-12-04', -450, 'SERVICE CHARGE')], empty);
    expect(r.get('s')).toMatchObject({ kind: 'bank_fee', status: 'suggested', suggestion: { type: 'record', category: 'Bank fees' } });
  });

  it('interest is not fleet income; other money in waits for review', () => {
    const r = sortStatementLines(
      [line('i', 'bank', '2026-06-30', 387.25, 'Interest Gross Int: 516.34'), line('j', 'bank', '2026-06-25', 328326.64, 'ACH Clearing Deposit JMMB ADMIN')],
      empty,
    );
    expect(r.get('i')).toMatchObject({ status: 'not_business', reason: 'Bank interest, not fleet income', decidedByRoam: true });
    expect(r.get('j')?.status).toBe('to_review');
  });

  it('rule words must appear as whole words', () => {
    expect(ruleMatches({ matchWords: 'KFC' }, 'KFC NEW KINGSTON')).toBe(true);
    expect(ruleMatches({ matchWords: 'KFC' }, 'KFCX STORE')).toBe(false);
  });
});

describe('gas card (JAA) top-ups', () => {
  const jaa = 'FT2630742FY4\\ SBJ Outgoing RTGS via e-bank The Jamaica Automobile Association 301067259 SW- JNCBJMKX fuel';

  it('links to a saved top-up with the same money within 3 days', () => {
    const r = sortStatementLines([line('j', 'bank', '2026-11-03', -20000, jaa)], {
      ...empty,
      gasTopups: [{ id: 'g1', date: '2026-11-03', amount: 20000 }],
    });
    expect(r.get('j')).toMatchObject({ status: 'linked', linkType: 'fuel_topup', linkId: 'g1', decidedByRoam: true });
  });

  it('two fills with the same money: suggest the nearest, list the other, link nothing (RECON-01)', () => {
    const r = sortStatementLines([line('f', 'visa', '2026-12-09', -8200, 'TOTAL')], {
      ...empty,
      fuel: [
        { id: 'fuel-far', date: '2026-12-10', amount: 8200, plate: '1111AA' },
        { id: 'fuel-near', date: '2026-12-09', amount: 8200, plate: '5404LK' },
      ],
    });
    expect(r.get('f')).toMatchObject({
      status: 'suggested',
      linkType: null,
      suggestion: { type: 'link', linkType: 'fuel_entry', linkId: 'fuel-near', ambiguous: true, others: [{ linkId: 'fuel-far' }] },
    });
  });

  it('two confirmed weeks with the same money: the payout is suggested, not linked', () => {
    const r = sortStatementLines([line('p', 'bank', '2026-12-09', 50000, 'U BER BV CREDIT')], {
      ...empty,
      confirmedWeeks: [
        { weekStartYmd: '2026-11-30', platform: 'uber', amountReceived: 50000, bankDateYmd: null },
        { weekStartYmd: '2026-12-07', platform: 'uber', amountReceived: 50000, bankDateYmd: null },
      ],
    });
    expect(r.get('p')).toMatchObject({ status: 'suggested', suggestion: { ambiguous: true } });
  });

  it('one top-up links only one payment', () => {
    const r = sortStatementLines(
      [line('a', 'bank', '2026-11-03', -20000, jaa), line('b', 'bank', '2026-11-04', -20000, jaa)],
      { ...empty, gasTopups: [{ id: 'g1', date: '2026-11-03', amount: 20000 }] },
    );
    expect(r.get('a')).toMatchObject({ linkId: 'g1' });
    expect(r.get('b')).toMatchObject({ status: 'to_review', suggestion: null });
  });

  it('with no saved top-up it waits in To review and never suggests an expense', () => {
    const r = sortStatementLines([line('j', 'bank', '2026-11-03', -20000, jaa)], {
      ...empty,
      bills: [{ id: 'b1', date: '2026-11-03', amount: 20000, vendorId: null, vendorName: 'JAA', description: 'x', status: 'approved' } as never],
    });
    expect(r.get('j')).toMatchObject({ status: 'to_review', suggestion: null });
  });

  it('Sagicor interest with reference codes first is not fleet income', () => {
    const r = sortStatementLines([line('i', 'bank', '2026-11-30', 535.34, 'AAACT26334V2 9Y6KY3 Interest Gross Int: 713.79 / Tax: 178.45')], empty);
    expect(r.get('i')).toMatchObject({ status: 'not_business' });
  });
});

describe('rules use the payee, not the reference code', () => {
  it('a rule saved from one JAA transfer matches the next one', () => {
    const first = 'FT2630742FY4\\ SBJ Outgoing RTGS via e-bank The Jamaica Automobile Association 301067259 SW- JNCBJMKX fuel';
    const next = 'FT26321PY3XM\\ SBJ Outgoing RTGS via e-bank The Jamaica Automobile Association 301067259 SW- JNCBJMKX fuel';
    expect(ruleMatches({ matchWords: ruleWords(first) }, next)).toBe(true);
    expect(ruleWords(first)).toBe('SBJ OUTGOING RTGS VIA BANK JAMAICA AUTOMOBILE ASSOCIATION');
  });
  it('still matches card lines with codes in the middle', () => {
    expect(ruleMatches({ matchWords: ruleWords('POS DIGICEL TOPUP 4410 KINGSTON') }, 'POS DIGICEL TOPUP 9921 KINGSTON')).toBe(true);
  });
});
