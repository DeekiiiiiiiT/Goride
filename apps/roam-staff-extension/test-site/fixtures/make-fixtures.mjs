#!/usr/bin/env node
/**
 * Writes the fake JAA CSV fixtures. Everything is made up: Jamaican-style plates,
 * invented stations and drivers, and the contract's company 00002920 DIGITAL GOODYS.
 *
 *   node apps/roam-staff-extension/test-site/fixtures/make-fixtures.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

const HEADER = 'COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE';

const q = (v) => (/[",\r\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));

function line({
  card, plate = '5501HT', model = '2019 TOYOTA ROOMY', key, amount, trans, mileage = '0',
  fuelType = 'E10-90', fuelAmt = null, qty = '0', vendor, ref = '00000259', driver = 'MADEUP DRIVER ONE',
  response = 'APPR-NEAR GAS BUDGET LIMIT', dept = 'UNKNOWN', company = '00002920', name = 'DIGITAL GOODYS',
}) {
  const isFuel = response.startsWith('APPR') && fuelType !== '(None)' && Number(qty) > 0;
  return [
    company, name, dept, card, plate, model, key, amount, trans, mileage, fuelType,
    fuelAmt ?? (isFuel ? amount : '0'), qty, '0', '0', '0.0000', '0.0000', '0.0000', '0.0000', '0',
    vendor, ref, driver, response,
  ].map(q).join(',');
}

const fill = (card, key, amount, trans, vendor, extra = {}) =>
  line({ card, key, amount: Number(amount).toFixed(4), trans, vendor, qty: extra.qty ?? '10.00', ...extra });
const declined = (card, key, amount, trans, vendor, extra = {}) =>
  line({ card, key, amount: Number(amount).toFixed(4), trans, vendor, qty: '0', fuelAmt: '0', response: 'COMPANY LIMIT EXCEEDED', ...extra });
const fee = (card, key, amount, trans, extra = {}) =>
  line({ card, key, amount: Number(amount).toFixed(4), trans, vendor: 'CARD SERVICE FEE', fuelType: '(None)', qty: '0', fuelAmt: '0', response: 'APPROVAL', ...extra });

function write(name, rows, { bom = false, eol = '\r\n' } = {}) {
  writeFileSync(join(HERE, `${name}.csv`), (bom ? '\uFEFF' : '') + [HEADER, ...rows].join(eol) + eol, 'utf8');
  console.log(`${name}.csv: ${rows.length} rows`);
}

/* ── basic: the main 7–20 Dec pull ─────────────────────────────────────────────
 * 5 approved fills (J$20,100) on RN0001 + RN0002, across the weeks of 7 and 14 Dec,
 * 1 declined, 1 card fee (Roam cost), 1 card not in Roam (RN7777). 8 rows. */
write('basic', [
  fill('00002920RN0001', 'ZZ8A00000001', '5000.0000', '12/08/2026 08:55', 'HALF WAY TREE SERVICE', { plate: '5501HT', qty: '22.34' }),
  fill('00002920RN0002', 'ZZ8A00000002', '4200.0000', '12/09/2026 09:00', 'PORTMORE PUMPS', { plate: '5502HT', qty: '18.00', driver: 'MADEUP DRIVER TWO' }),
  declined('00002920RN0001', 'ZZ8A00000003', '4000.0000', '12/10/2026 09:00', 'PORTMORE PUMPS', { plate: '5501HT' }),
  fee('00002920RN0001', '20261200000700002920RN0001', '404.8000', '12/01/2026 00:00', { plate: '5501HT' }),
  fill('00002920RN7777', 'ZZ8A00000004', '3000.0000', '12/11/2026 12:00', 'MAY PEN FUELS', { plate: '7777JM', qty: '13.10', driver: 'MADEUP DRIVER THREE' }),
  fill('00002920RN0001', 'ZZ8A00000005', '4800.0000', '12/15/2026 08:05', 'HALF WAY TREE SERVICE', { plate: '5501HT', qty: '21.10' }),
  fill('00002920RN0002', 'ZZ8A00000006', '3600.0000', '12/16/2026 08:10', 'SPANISH TOWN ROAD', { plate: '5502HT', qty: '15.20', driver: 'MADEUP DRIVER TWO' }),
  fill('00002920RN0001', 'ZZ8A00000007', '2500.0000', '12/18/2026 07:40', 'OCHO RIOS FUELS', { plate: '5501HT', qty: '11.00' }),
]);

/* ── week1only: fills only in the week of 7 Dec; the week of 14 Dec is empty ─ */
write('week1only', [
  fill('00002920RN0001', 'ZZ8B00000001', '1100.0000', '12/08/2026 10:00', 'HALF WAY TREE SERVICE'),
  fill('00002920RN0002', 'ZZ8B00000002', '1200.0000', '12/09/2026 10:00', 'PORTMORE PUMPS', { plate: '5502HT', driver: 'MADEUP DRIVER TWO' }),
]);

/* ── many: 450 fills over 92 days (21 Sep – 20 Dec 2026) for 3 parts ───────── */
{
  const rows = [];
  const start = Date.UTC(2026, 8, 21);
  for (let i = 0; i < 450; i++) {
    const d = new Date(start + Math.floor(i / 5) * 86_400_000);
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const card = i % 2 === 0 ? '00002920RN0001' : '00002920RN0002';
    rows.push(fill(card, `ZZ8M${String(i + 1).padStart(8, '0')}`, String(1000 + (i % 7) * 100), `${mm}/${dd}/${d.getUTCFullYear()} 09:${String(i % 60).padStart(2, '0')}`,
      ['HALF WAY TREE SERVICE', 'PORTMORE PUMPS', 'SPANISH TOWN ROAD'][i % 3],
      { plate: i % 2 === 0 ? '5501HT' : '5502HT', qty: (5 + (i % 10) * 0.5).toFixed(2), driver: i % 2 === 0 ? 'MADEUP DRIVER ONE' : 'MADEUP DRIVER TWO' }));
  }
  write('many', rows);
}

/* ── secondfleet: a card in another fleet + one in Harbour Test Fleet ──────── */
write('secondfleet', [
  fill('00002920RN9001', 'ZZ8C00000001', '2100.0000', '12/09/2026 10:00', 'HALF WAY TREE SERVICE', { plate: '9901JM', qty: '10.00', driver: 'MADEUP DRIVER NINE' }),
  fill('00002920RN0001', 'ZZ8C00000002', '2200.0000', '12/09/2026 11:00', 'PORTMORE PUMPS', { plate: '5501HT', qty: '10.50' }),
]);

/* ── edge: quoted commas, BOM, mixed money/date shapes, receipt 0 ─────────── */
{
  const rows = [
    line({ card: '00002920RN0001', plate: '5501HT', key: 'ZZ8E00000001', amount: 'J$5,000.00', trans: '12/12/2026 6:05', vendor: 'HALF WAY, TREE SERVICE', qty: '20.00', fuelAmt: '5000.00' }),
    line({ card: '00002920RN0002', plate: '5502HT', key: 'ZZ8E00000002', amount: '4,200.00', trans: '2026-12-13T08:10:00', vendor: 'PORTMORE PUMPS', qty: '15.00', fuelAmt: '4200.00', driver: 'MADEUP DRIVER TWO' }),
    declined('00002920RN0001', '0', '1500.0000', '12/14/2026 10:00', 'PORTMORE PUMPS', { plate: '5501HT' }),
    fee('00002920RN0001', '20261200000700002920RN0001', '404.8000', '12/01/2026 00:00', { plate: '5501HT' }),
  ];
  // quoted comma values must stay quoted exactly as written
  write('edge', rows, { bom: true });
}

/* ── dupes: fee/declined receipt shapes and repeated receipts ──────────────── */
write('dupes', [
  declined('00002920RN0001', '0', '900.0000', '12/12/2026 09:00', 'PORTMORE PUMPS', { plate: '5501HT' }),
  fee('00002920RN0001', '20261200000700002920RN0001', '404.8000', '12/01/2026 00:00', { plate: '5501HT' }),
  fee('00002920RN0001', '20261200000700002920RN9999', '300.0000', '12/01/2026 00:00', { plate: '5501HT' }),
  fill('00002920RN0001', 'ZZ8D00000001', '1234.0000', '12/09/2026 08:00', 'HALF WAY TREE SERVICE', { plate: '5501HT' }),
  fill('00002920RN0002', 'ZZ8D00000001', '1234.0000', '12/09/2026 08:00', 'HALF WAY TREE SERVICE', { plate: '5502HT', driver: 'MADEUP DRIVER TWO' }),
  fill('00002920RN0002', 'ZZ8D00000002', '2000.0000', '12/10/2026 08:00', 'PORTMORE PUMPS', { plate: '5502HT', driver: 'MADEUP DRIVER TWO' }),
  fill('00002920RN0002', 'ZZ8D00000002', '2000.0000', '12/10/2026 08:00', 'PORTMORE PUMPS', { plate: '5502HT', driver: 'MADEUP DRIVER TWO' }),
  fill('00002920RN0001', 'ZZ8D00000003', '2050.0000', '12/11/2026 08:00', 'OCHO RIOS FUELS', { plate: '5501HT' }),
]);

/* ── departments: rows in two departments ──────────────────────────────────── */
write('departments', [
  fill('00002920RN0001', 'ZZ8F00000001', '1300.0000', '12/08/2026 08:00', 'HALF WAY TREE SERVICE', { dept: 'OPERATIONS' }),
  fill('00002920RN0002', 'ZZ8F00000002', '1400.0000', '12/09/2026 08:00', 'PORTMORE PUMPS', { dept: 'FUEL', plate: '5502HT', driver: 'MADEUP DRIVER TWO' }),
]);

/* ── empty: header only ────────────────────────────────────────────────────── */
write('empty', []);
