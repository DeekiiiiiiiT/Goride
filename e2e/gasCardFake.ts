import { sql } from "./jaaPullHelpers";

/** Pretend JAA reports for the gas card updates on the LOCAL TEST COPY, laid out like the real ones (seen 24 Dec 2026). */
export type Fill = { card: string; at: string; receipt: string; amount: number; litres?: number; answer?: string; vendor?: string; fuel?: string };
export type Pay = { receipt: string; on: string; amount: number; status?: string };
const us = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;

export const fee = (card: string, month: string, amount = 404.8): Fill =>
  ({ card, at: `${month}-01 00:00:00`, receipt: `${month.replace("-", "")}0000007${card}`, amount, litres: 0, vendor: "CARD SERVICE FEE                        ", fuel: "(None)" });

export function transactions(fills: Fill[]): string {
  const head = "textbox39,COMPANY_NAME,AMOUNT_1,DISPLAY_FUEL_QUANTITY,DISPLAY_FUEL_AMOUNT,TRANS_DATE,Month,LICENSE_NUMBER,CARD_CODE,VEHICLE_MODEL,TRANS_DATE_2,RECEIPT_NUMBER,VENDOR_NAME,DRIVER_NAME,RESPONSE,MILEAGE,FUEL_TYPE,AMOUNT,FUEL_QUANTITY,FUEL_AMOUNT";
  return [head, ...fills.map((f) => {
    const litres = f.litres ?? Math.round((f.amount / 221) * 100) / 100;
    return ["Please note 'Declined Transactions' are not included in Totals", "TEST CO", 50809.6, 227.31, "50000.0000", f.at.slice(0, 4), "November", "1234AB", f.card, "2019 TOYOTA ROOMY",
      `${us(f.at)} ${f.at.slice(11)}`, f.receipt, `"${f.vendor ?? "HALF WAY TREE SERVICE STATION"}"`, "SOMEBODY ELSE", f.answer ?? "APPROVAL", 1000, f.fuel ?? "E10-87", f.amount.toFixed(4), litres, (litres ? f.amount : 0).toFixed(4)].join(",");
  })].join("\r\n") + "\r\n";
}
export const payments = (rows: Pay[]) =>
  ["CustomerName,Receipt_Date,RECEIPT_NUMBER,Amount,PAYMENT_TYPE_NAME,BRANCH_NAME,Cheque_Number,Receipt_Status_Name,Lodgement_Number,Approval_Status_1,Currency_Name_1",
    ...rows.map((p) => `TEST CO,${us(p.on)},${p.receipt},${p.amount.toFixed(4)},Direct Deposit                ,,        ,${p.status ?? "ALLOCATED"},21,A,Jamaican Dollars`)].join("\r\n") + "\r\n";
export const limits = (cards: Array<{ card: string; limit: number; left: number; every?: string; status?: string }>) =>
  ["COMPANY_NAME,DriverName,CARD_CODE,LICENSE_NUMBER,STATUS_NAME,BUDGET_TOTAL,ACTUAL_EXPENDITURE,UNUSED_BUDGET,TOTAL_BUDGET_FREQUENCY,BUDGET_GAS,ACTUAL_GAS,UNUSED_GAS,FUEL_BUDGET_FRQUENCY",
    ...cards.map((c) => `TEST CO,X,${c.card},1234AB,${c.status ?? "Active"},0.0000,10000.0000,-10000.0000,MONTHLY,${c.limit.toFixed(4)},0,${c.left.toFixed(4)},${c.every ?? "WEEKLY"}`)].join("\r\n") + "\r\n";
export const balance = (amount: number, code = "00002920") => {
  const words = `"$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${amount < 0 ? "DR" : "CR"}"`;
  return `company_code,company_name,CREDIT_LIMIT,BALANCE,textbox7,CREDIT_PERCENTAGE,Textbox16,STATUS_NAME\r\n${code},TEST CO,N/A,${words},${words},"$20,000.00",$0.00,This company is currently Active\r\n`;
};

export const A = "00002920RN0001", B = "00002920RN0002";
/** The everyday month: opening 812.35, two payments, three fills (one is a driver's log of 22 Dec), four JAA fees, one refusal, one odd line. */
export const FILLS: Fill[] = [
  fee(A, "2026-11"), fee(B, "2026-11"), fee(A, "2026-12"), fee(B, "2026-12"),
  { card: A, at: "2026-11-10 16:19:49", receipt: "ZZ9000000001", amount: 5000 },
  { card: A, at: "2026-12-15 08:55:58", receipt: "ZZ9000000002", amount: 5000, answer: "APPR-NEAR COMPANY CREDIT LIMIT     " },
  { card: B, at: "2026-12-22 09:00:00", receipt: "ZZ9000000003", amount: 8166.2 },
  { card: A, at: "2026-12-16 07:35:03", receipt: "ZZ9000000004", amount: 5000, answer: "COMPANY LIMIT EXCEEDED" },
  { card: A, at: "2026-12-17 07:35:03", receipt: "ZZ9000000005", amount: 1000, answer: "PENDING REVIEW" },
];
export const PAYS: Pay[] = [{ receipt: "90001-1", on: "2026-11-03", amount: 20000 }, { receipt: "90002-1", on: "2026-12-14", amount: 30000 }];
/** 812.35 + 50,000 − 18,166.20 − 4 × 500 for the fleet; − 4 × 404.80 at JAA. */
export const FLEET_LEFT = 30646.15, JAA_LEFT = 31026.95;

export function everyday(jaa: { reports: Record<string, string> }) {
  jaa.reports = {
    "Company Transactions": transactions(FILLS), "Company Payments": payments(PAYS),
    "Vehicle Balance": limits([{ card: A, limit: 10000, left: 5000 }, { card: B, limit: 0, left: 0 }]), "Company Balance": balance(JAA_LEFT),
  };
}
/** The one-time start: what was on the account on 1 Nov, and Roam's own fee. */
export const openBooks = (org: string, roamFee = 500) => sql(`
  update fleet.gas_card_holder set from_at = '2026-10-01T05:00:00Z' where card_code in ('${A}', '${B}');
  insert into fleet.gas_card_opening (organization_id, opened_on, amount, created_by) values ('${org}', '2026-11-01', 812.35, 'testcopy');
  select public.gas_card_fee_save('00002920', '2026-11-01', ${roamFee}, 'testcopy');`);
