import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseJaaStatementDetailsMatrix, isJaaStatementDetails } from './jaaStatementDetailsParser';

describe('parseJaaStatementDetailsMatrix', () => {
  it('extracts fuel lines from StatementDetails sample', () => {
    const rows = JSON.parse(
      readFileSync(join(__dirname, '_jaa_rows.json'), 'utf-8'),
    ) as unknown[][];
    expect(isJaaStatementDetails('Customer Statement Details - Tr', rows)).toBe(true);
    const result = parseJaaStatementDetailsMatrix(rows);
    expect(result.fuelLines.length).toBe(2);
    const byPlate = Object.fromEntries(result.fuelLines.map((l) => [l.vehiclePlate, l]));
    expect(byPlate['1482PA']?.quantity).toBeCloseTo(34.4, 1);
    expect(byPlate['1482PA']?.cost).toBeCloseTo(6390.4, 1);
    expect(byPlate['5462LB']?.quantity).toBeCloseTo(26.24, 1);
    expect(byPlate['5462LB']?.cost).toBeCloseTo(4757.3, 1);
    expect(byPlate['1482PA']?.driverName?.toUpperCase()).toContain('CAMILE');
  });
});
