import { describe, expect, it } from 'vitest';
import {
  isJaaStatementDetailsSheet,
  isJaaStatementSummarySheet,
  jaaStatementDetailsToRawRows,
} from './jaaStatementDetailsXls';

// JAA Statement Details layout (Nov 2026). Every name, plate and amount is made up; the card fee is JAA's price.
// [row index, { column: value }]
const CELLS: Array<[number, Record<string, string | number>]> = [[2,{"8":"TEST FLEET 00001234"}],[3,{"19":"TAX INVOICE"}],[5,{"8":"TRANSACTION REPORT BY VEHICLES"}],[10,{"8":"For","10":46327,"12":"TO","14":46356}],[11,{"19":"JAA Invoice No. 01000001"}],[16,{"1":"TRAN. DATE","2":"RECEIPT NUMBER","3":"VENDOR","11":"MILEAGE","12":"DESCRIPTION","15":"QUANTITY","17":"COST","20":"RECEIPT TOTAL","21":"PROC. DATE"}],[17,{"2":"VEHICLE LIC#","3":"MODEL","4":"DESCRIPTION"}],[19,{"2":"_PAYMENTS","3":0}],[20,{"1":46329,"2":"400001-1","11":0,"12":"TOTAL","20":-20000,"21":46330}],[21,{"12":"PAYMENT ","15":0,"17":-20000}],[22,{"1":46343,"2":"400002-1","11":0,"12":"TOTAL","20":-20000,"21":46343}],[23,{"12":"PAYMENT ","15":0,"17":-20000}],[24,{"12":"PAYMENT TOTAL","15":0,"17":-40000}],[25,{"2":"RN1111","3":2026,"4":"RENTAL CARD"}],[26,{"2":"FUEL BUDGET","3":10000}],[27,{"1":46327,"3":"CARD SERVICE FEE                        ","11":0,"12":"TOTAL","20":404.8,"21":46327}],[28,{"12":"FEE ","15":0,"17":352}],[29,{"12":"G.C.T. ","15":0,"17":52.8}],[30,{"1":46330,"2":"ZZ0029295168","3":"FESCO OVAL SPANISH TOWN ROAD","11":121430,"12":"TOTAL","20":4600,"21":46330}],[31,{"2":"1234AB"}],[32,{"12":"FUEL E10-87","15":20.43,"17":4600}],[33,{"1":46331,"2":"ZZ0029300053","3":"SUPER LUBE SERVICE CENTRE               ","11":121670,"12":"TOTAL","20":4600,"21":46331}],[34,{"2":"1234AB"}],[35,{"12":"FUEL E10-87","15":21.16,"17":4600}],[36,{"1":46336,"2":"ZZ0029316639","3":"FESCO BEECHWOOD","11":122800,"12":"TOTAL","20":4600,"21":46336}],[37,{"2":"1234AB"}],[38,{"12":"FUEL E10-87","15":22.05,"17":4600}],[39,{"1":46337,"2":"ZZ0029319827","3":"FESCO BEECHWOOD","11":123060,"12":"TOTAL","20":4600,"21":46337}],[40,{"2":"1234AB"}],[41,{"12":"FUEL E10-90","15":20.95,"17":4600}],[42,{"1":46344,"2":"ZZ0029345411","3":"SUPER LUBE SERVICE CENTRE               ","11":124750,"12":"TOTAL","20":4600,"21":46344}],[43,{"2":"1234AB"}],[44,{"12":"FUEL Diesel","15":18.12,"17":4600}],[45,{"1":46345,"2":"ZZ0029349821","3":"FESCO BEECHWOOD","11":125000,"12":"TOTAL","20":4600,"21":46345}],[46,{"2":"1234AB"}],[47,{"12":"FUEL E10-87","15":21.84,"17":4600}],[48,{"1":46351,"2":"ZZ0029370408","3":"FESCO BEECHWOOD","11":126470,"12":"TOTAL","20":4600,"21":46351}],[49,{"2":"1234AB"}],[50,{"12":"FUEL E10-87","15":22.31,"17":4600}],[51,{"1":46352,"2":"ZZ0029373699","3":"FESCO BEECHWOOD","11":126705,"12":"TOTAL","20":4600,"21":46352}],[52,{"2":"1234AB"}],[53,{"12":"FUEL E10-87","15":22.78,"17":4600}],[54,{"12":"CARD TOTAL","15":169.64,"17":37204.8}],[55,{"12":"Fuel Total","15":36800,"17":"Non-Fuel Total","20":404.8}],[59,{"1":"COMPANY TRANSACTION TOTAL","15":169.64,"17":-2795.199999999997}],[60,{"12":"CHARGE TOTAL","17":37204.8}],[61,{"12":"REFUND TOTAL","17":0}],[62,{"12":"NET CHARGE TOTAL","17":37204.8}],[64,{"12":"'NO' CHARGE TOTAL","17":0}],[65,{"12":"PAYMENT TOTAL","17":-40000}],[66,{"12":"Summary"}],[67,{"12":"Fuel Total","17":36800}],[68,{"12":"Fee Totals","17":352}],[69,{"12":"GCT Totals","17":52.8}],[70,{"12":"Fuel Qty (Litres) Totals","17":169.64}],[71,{"12":"Non-Fuel Total","17":0}]];

function matrix(): unknown[][] {
  const rows: unknown[][] = [];
  for (const [i, o] of CELLS) {
    const r: unknown[] = Array(23).fill('');
    for (const [k, v] of Object.entries(o)) r[Number(k)] = v;
    rows[i] = r;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = Array(23).fill('');
  return rows;
}

describe('jaaStatementDetailsToRawRows', () => {
  const r = jaaStatementDetailsToRawRows(matrix());
  const fuel = r.rows.filter((x) => Number(x.DISPLAY_FUEL_QUANTITY) > 0);
  const fees = r.rows.filter((x) => Number(x.DISPLAY_FUEL_QUANTITY) === 0);

  it('reads the account, invoice and period', () => {
    expect(r.companyCode).toBe('00001234');
    expect(r.invoiceNo).toBe('01000001');
    expect(r.periodStart).toBe('2026-11-01');
    expect(r.periodEnd).toBe('2026-11-30');
  });

  it('turns every fill into a JAA Raw row on the card', () => {
    expect(fuel).toHaveLength(8);
    expect(new Set(r.rows.map((x) => x.CARD_CODE))).toEqual(new Set(['00001234RN1111']));
    expect(fuel[0]).toMatchObject({
      RECEIPT_NUMBER: 'ZZ0029295168',
      TRANS_DATE: '11/04/2026',
      AMOUNT: 4600,
      DISPLAY_FUEL_QUANTITY: 20.43,
      DISPLAY_FUEL_AMOUNT: 4600,
      VENDOR_NAME: 'FESCO OVAL SPANISH TOWN ROAD',
      FUEL_TYPE: 'E10-87',
      LICENSE_NUMBER: '1234AB',
      MILEAGE: 121430,
      RESPONSE: 'APPROVED',
    });
    expect(fuel[1].VENDOR_NAME).toBe('SUPER LUBE SERVICE CENTRE');
    expect(fuel.find((x) => x.TRANS_DATE === '11/18/2026')?.FUEL_TYPE).toBe('Diesel');
    expect(fuel.every((x) => x.LICENSE_NUMBER === '1234AB')).toBe(true);
  });

  it('keeps the card fee, skips Roam payments, and adds up to the statement', () => {
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({ VENDOR_NAME: 'CARD SERVICE FEE', AMOUNT: 404.8, FUEL_TYPE: '(None)' });
    expect(String(fees[0].RECEIPT_NUMBER)).toMatch(/^FEE-/);
    expect(r.paymentsTotal).toBe(40000);
    expect(r.otherCharges).toEqual([]);
    const fuelSum = fuel.reduce((s, x) => s + Number(x.AMOUNT), 0);
    expect(fuelSum).toBe(r.statementTotals.fuel);
    expect(fuelSum + Number(fees[0].AMOUNT)).toBeCloseTo(r.statementTotals.netCharge ?? 0, 2);
  });

  it('tells Details from Summary', () => {
    expect(isJaaStatementDetailsSheet('Customer Statement Details - Tr', matrix())).toBe(true);
    expect(isJaaStatementSummarySheet('Customer Statement Summary - Tr', [])).toBe(true);
    expect(isJaaStatementSummarySheet('Sheet1', [['Date', 'Net Vendor Charges', 'JAA Fees']])).toBe(true);
  });
});

describe('jaaStatementDetailsToRawRows per-card totals', () => {
  it('adds up each card: fuel, litres, fills, budget and JAA fee', () => {
    const { cards } = jaaStatementDetailsToRawRows(matrix());
    expect(cards).toEqual([
      {
        cardCode: '00001234RN1111',
        reg: 'RN1111',
        description: 'RENTAL CARD',
        fuelBudget: 10000,
        fuelAmount: 36800,
        litres: 169.64,
        fills: 8,
        jaaFee: 404.8,
      },
    ]);
  });
});
