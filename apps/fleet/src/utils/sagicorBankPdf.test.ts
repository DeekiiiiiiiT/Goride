import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  detectSagicorFormat,
  isUberVisaAchDeposit,
  parseDmYToYmd,
  parseDayMonToYmd,
  parseSagicorStatementText,
} from './sagicorBankPdf';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '__fixtures__', name), 'utf8');

describe('sagicorBankPdf', () => {
  it('detects Uber VISA ACH fingerprint with split U BER and B V', () => {
    expect(
      isUberVisaAchDeposit(
        'ACH Clearing Deposit VISA PAYMENTS LI 075DCOO26153 5379 U BER BV CREDIT',
      ),
    ).toBe(true);
    // Official/online PDFs sometimes insert a space inside BV
    expect(
      isUberVisaAchDeposit(
        'ACH Clearing Deposit VISA PAYMENTS LI 075DCOO26229 3568 U BER B V CREDIT',
      ),
    ).toBe(true);
    expect(isUberVisaAchDeposit('ACH Clearing Deposit JMMB ADMIN')).toBe(false);
    expect(isUberVisaAchDeposit('ACH Clearing Deposit JN Bank Sender TESTER')).toBe(false);
  });

  it('parses Jamaica DD/MM and DD-MON dates', () => {
    expect(parseDmYToYmd('25/06/2026')).toBe('2026-06-25');
    expect(parseDmYToYmd('02/06/2026')).toBe('2026-06-02');
    expect(parseDayMonToYmd('13-MAY', 2026)).toBe('2026-05-13');
  });

  it('extracts Uber credits from online history (June)', () => {
    const text = fixture('sagicor-june-online.txt');
    expect(detectSagicorFormat(text)).toBe('online_history');
    const { lines } = parseSagicorStatementText(text);
    expect(lines.map((l) => [l.dateYmd, l.amount])).toEqual([
      ['2026-06-02', 31150.2],
      ['2026-06-09', 27880.35],
      ['2026-06-16', 15405.65],
      ['2026-06-25', 22104.15],
      ['2026-06-30', 19650.9],
    ]);
  });

  it('extracts Uber credits from official statement (May)', () => {
    const text = fixture('sagicor-may-official.txt');
    expect(detectSagicorFormat(text)).toBe('official_statement');
    const { lines } = parseSagicorStatementText(text);
    expect(lines.map((l) => [l.dateYmd, l.amount])).toEqual([
      ['2026-05-13', 21450.1],
      ['2026-05-19', 18925.4],
      ['2026-05-26', 12380.6],
    ]);
  });

  it('does not treat non-Uber ACH as Uber', () => {
    const text = fixture('sagicor-june-online.txt');
    const { lines } = parseSagicorStatementText(text);
    expect(lines.some((l) => l.amount === 88500.25)).toBe(false);
    expect(lines.some((l) => l.amount === 101200.5)).toBe(false);
  });
});
