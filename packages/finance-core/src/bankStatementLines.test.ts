import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkBalance,
  csvToStatement,
  fingerprintAll,
  friendlyDescription,
  guessCsvColumns,
  guessKind,
  matchWords,
  parseDateInOrder,
  parseSignedAmount,
  parseStatementPdfText,
  splitCsv,
} from './bankStatementLines.ts';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '../../../apps/fleet/src/utils/__fixtures__', name), 'utf8');

describe('Sagicor online history keeps every line, signed', () => {
  const s = parseStatementPdfText(fixture('sagicor-june-online.txt'));

  it('reads the header', () => {
    expect(s.format).toBe('sagicor_online');
    expect(s.periodFrom).toBe('2026-06-01');
    expect(s.periodTo).toBe('2026-06-30');
    expect(s.openingBalance).toBe(173251.85);
    expect(s.closingBalance).toBe(260222.85);
    expect(s.accountLast4).toBe('4321');
  });

  it('reads all 15 lines, money out negative', () => {
    expect(s.lines).toHaveLength(15);
    expect(s.lines[0]).toMatchObject({ postedOn: '2026-06-02', amount: 31150.2, runningBalance: 204402.05 });
    expect(s.lines[1]).toMatchObject({ postedOn: '2026-06-05', amount: -25000 });
    expect(s.lines.find((l) => /RTGS Charge/.test(l.description))?.amount).toBe(-175.25);
    expect(s.lines[s.lines.length - 1]).toMatchObject({ postedOn: '2026-06-30', amount: 180.3 });
  });

  it('adds up to the closing balance', () => {
    expect(checkBalance(s)).toEqual({ state: 'ok', offBy: 0 });
  });
});

describe('Sagicor official statement keeps every line, signed', () => {
  const s = parseStatementPdfText(fixture('sagicor-may-official.txt'));

  it('reads the header and every line across the page break', () => {
    expect(s.format).toBe('sagicor_official');
    expect(s.periodFrom).toBe('2026-04-30');
    expect(s.periodTo).toBe('2026-05-31');
    expect(s.openingBalance).toBe(210400.25);
    expect(s.closingBalance).toBe(173251.85);
    expect(s.lines).toHaveLength(15);
    expect(s.lines[0]).toMatchObject({ postedOn: '2026-05-13', amount: 21450.1 });
    expect(s.lines.find((l) => l.amount === -260000)?.postedOn).toBe('2026-05-26');
    expect(s.lines.find((l) => l.postedOn === '2026-05-28' && l.amount === -80000)).toBeTruthy();
    expect(s.lines[s.lines.length - 1]).toMatchObject({ postedOn: '2026-05-29', amount: 310.5 });
  });

  it('adds up to the closing balance', () => {
    expect(checkBalance(s)).toEqual({ state: 'ok', offBy: 0 });
  });

  it('a missing line shows as "off by"', () => {
    const missing = { ...s, lines: s.lines.slice(1) };
    expect(checkBalance(missing)).toEqual({ state: 'off_by', offBy: 21450.1 });
  });
});

describe('CSV keeps the sign (BC-03) and reads day-first dates (BC-07)', () => {
  const text = [
    'Txn Date,Narrative,Debit,Credit,Balance',
    '02/11/2026,POS PURCHASE TOTAL CONSTANT SPRING,"6,800.00",,10000.00',
    '03/11/2026,T-TAG TOP UP,5000.00,,5000.00',
    '05/11/2026,REFUND ISLAND AUTO PARTS,,1200.00,6200.00',
    ',,,,',
  ].join('\n');
  const rows = splitCsv(text);
  const cols = guessCsvColumns(rows[0]);

  it('guesses Debit / Credit columns', () => {
    expect(cols).toMatchObject({ date: 0, description: 1, moneyOut: 2, moneyIn: 3, amount: null, balance: 4 });
  });

  it('money out is negative, money in positive, day first', () => {
    const s = csvToStatement(rows, cols, { hasHeader: true, dateOrder: 'dmy' });
    expect(s.lines.map((l) => [l.postedOn, l.amount])).toEqual([
      ['2026-11-02', -6800],
      ['2026-11-03', -5000],
      ['2026-11-05', 1200],
    ]);
    expect(s.periodFrom).toBe('2026-11-02');
    expect(s.periodTo).toBe('2026-11-05');
  });

  it('one signed amount column works too', () => {
    const one = splitCsv('Date,Description,Amount\n2026-12-01,DIGICEL,-3500\n2026-12-02,UBER BV PAYOUT,(12.50)');
    const s = csvToStatement(one, guessCsvColumns(one[0]), { hasHeader: true, dateOrder: 'dmy' });
    expect(s.lines.map((l) => l.amount)).toEqual([-3500, -12.5]);
  });
});

describe('small readers', () => {
  it('parses amounts with signs, brackets, DR and CR', () => {
    expect(parseSignedAmount('1,234.50')).toBe(1234.5);
    expect(parseSignedAmount('(1,234.50)')).toBe(-1234.5);
    expect(parseSignedAmount('-12')).toBe(-12);
    expect(parseSignedAmount('450.00 DR')).toBe(-450);
    expect(parseSignedAmount('450.00CR')).toBe(450);
    expect(parseSignedAmount('abc')).toBeNull();
  });

  it('reads dates in the picked order and refuses impossible days', () => {
    expect(parseDateInOrder('05/11/2026', 'dmy')).toBe('2026-11-05');
    expect(parseDateInOrder('05/11/2026', 'mdy')).toBe('2026-05-11');
    expect(parseDateInOrder('31/02/2026', 'dmy')).toBeNull();
    expect(parseDateInOrder('7-Dec-2026', 'dmy')).toBe('2026-12-07');
  });

  it('two identical lines on one day stay two lines', () => {
    const line = { postedOn: '2026-12-01', amount: -1500, description: 'SPARKLE WASH LTD', runningBalance: null };
    const [a, b] = fingerprintAll([line, line]);
    expect(a).not.toBe(b);
    expect(fingerprintAll([line])[0]).toBe(a);
  });

  it('match words drop codes and numbers', () => {
    expect(matchWords('POS PURCHASE DIGICEL TOPUP 12345 KINGSTON')).toBe('DIGICEL TOPUP KINGSTON');
  });

  it('guesses the kind', () => {
    expect(guessKind({ amount: 31150.2, description: 'ACH Clearing Deposit VISA PAYMENTS LI 2683 U BER BV CREDIT' })).toBe('payout');
    expect(guessKind({ amount: -175.25, description: 'Outgoing RTGS Charge AC-5500004321' })).toBe('bank_fee');
    expect(guessKind({ amount: -40000, description: 'PAYMENT TO CARD ****1234' })).toBe('card_payment');
    expect(guessKind({ amount: 40000, description: 'PAYMENT RECEIVED - THANK YOU' })).toBe('card_payment');
    expect(guessKind({ amount: -3500, description: 'DIGICEL TOPUP' })).toBe('spending');
    expect(guessKind({ amount: 900, description: 'REFUND ISLAND AUTO' })).toBe('refund');
  });

  it('friendly words', () => {
    expect(friendlyDescription('ACH Clearing Deposit VISA PAYMENTS LI 075DCOO26153 5379 U BER BV CREDIT')).toBe('Uber BV payout');
    expect(friendlyDescription('Outgoing RTGS Charge AC-5500004321')).toBe('RTGS transfer charge');
    expect(friendlyDescription('POS PURCHASE DIGICEL TOPUP 4421990 KINGSTON')).toBe('Digicel Topup Kingston');
  });
});

describe('friendlyDescription with Sagicor reference codes', () => {
  it('skips the reference codes Sagicor puts first', () => {
    expect(friendlyDescription('AAACT26334D2 0B0NW2 Interest Gross Int: 480.6 / Tax: 120.15')).toBe('Interest');
    expect(friendlyDescription('ACH2IN-11-27- 202619313195 ACH Clearing Deposit JMMB S. Tester/ ADMIN')).toBe('Deposit · JMMB S. Tester/ Admin');
    expect(friendlyDescription('ACH2IN-11-03- 202698887000 ACH Clearing Deposit VISA PAYMENTS LI 075DC')).not.toMatch(/^Ach2in/);
    expect(friendlyDescription('7ELEVEN KINGSTON')).toBe('7eleven Kingston');
  });
  it('says who money went to or came from', () => {
    const out = 'FT2630717TK0\\ SBJ Outgoing RTGS via e-bank The Jamaica Automobile Association';
    expect(friendlyDescription(out, -20000)).toBe('Sent to The Jamaica Automobile Association');
    const inn = 'FT26331SJMSZ\\ SBJ Funds Transfer via e-bank WINSTON SAMPLE T/A PREMIER';
    expect(friendlyDescription(inn, 62000)).toBe('Received from Winston Sample T/A Premier');
    expect(friendlyDescription(out)).toBe('Transfer · The Jamaica Automobile Association');
  });
});

describe('friendlyDescription keeps the transfer note', () => {
  it('adds the words typed after the SWIFT code', () => {
    expect(friendlyDescription('FT2630717TK0\\ SBJ Outgoing RTGS via e-bank The Jamaica Automobile Association 300000777 SW- JNCBJMKX fuel', -20000))
      .toBe('Sent to The Jamaica Automobile Association · fuel');
    expect(friendlyDescription('FT26334Q9RGD\\ SBJ Outgoing RTGS via e-bank Marlon Tester 1000005555 SW-FCIBJMKN build', -145000.25))
      .toBe('Sent to Marlon Tester · build');
  });
});

describe('friendlyDescription interest with a short code first', () => {
  it('reads Sagicor interest even when the code has few digits', () => {
    expect(friendlyDescription('AAACT26303F8 C9FGN2 Interest Gross Int: 590.4 / Tax: 147.6')).toBe('Interest');
  });
});
