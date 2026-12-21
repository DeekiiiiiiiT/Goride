/**
 * Gas cards › Upload statement: turn the picked file into Raw CSV text for the server preview/save
 * (one engine on the server). Statement Summary has no fills: it is saved straight to Roam's JAA account.
 * Driver-log matching after a save stays in the browser, exactly as the old upload did.
 */
import {
  isJaaStatementDetailsSheet,
  isJaaStatementSummarySheet,
  jaaStatementDetailsToRawRows,
} from '@roam/platform-ops-ui/fleet-customer/jaaStatementDetailsXls.ts';
import { parseJaaStatementSummary } from '@roam/platform-ops-ui/fleet-customer/jaaStatementSummaryXls.ts';
import { fleetCustomerOpsApi } from '@roam/platform-ops-ui';
import { buildJaaMatchUpdates, isJaaStatementLedgerRow } from '../../utils/jaaFuelStatementMatcher';
import type { LateLine } from './gasCardsApi';

export type UploadKind = 'raw_csv' | 'statement_details' | 'statement_summary';

/** The JAA Raw CSV header, in JAA's own order. */
export const RAW_HEADER = [
  'COMPANY_CODE', 'COMPANY_NAME', 'DEPARTMENT_NAME', 'CARD_CODE', 'LICENSE_NUMBER', 'VEHICLE_MODEL', 'RECEIPT_NUMBER',
  'AMOUNT', 'TRANS_DATE', 'MILEAGE', 'FUEL_TYPE', 'DISPLAY_FUEL_AMOUNT', 'DISPLAY_FUEL_QUANTITY', 'DISPLAY_OIL_AMOUNT',
  'DISPLAY_BATTERY_AMOUNT', 'DISPLAY_LABOUR_AMOUNT', 'DISPLAY_OTHER_AMOUNT', 'DISPLAY_BODY_PARTS_AMOUNT',
  'DISPLAY_ENGINE_PARTS_AMOUNT', 'DISPLAY_TYRE_AMOUNT', 'VENDOR_NAME', 'DRIVER_REFERENCE_NUMBER', 'DRIVER_NAME', 'RESPONSE',
];

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function rowsToRawCsv(rows: Array<Record<string, unknown>>): string {
  return [RAW_HEADER.join(','), ...rows.map((r) => RAW_HEADER.map((h) => cell(r[h])).join(','))].join('\r\n') + '\r\n';
}

export type ReadFile =
  | { kind: 'csv'; fileText: string; statement?: Record<string, unknown> | null }
  | { kind: 'summary_saved'; message: string };

export class FileProblem extends Error {}

const money = (n: number) => `J$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Read the picked file for the chosen kind. Throws FileProblem with words for the person. */
export async function readStatementFile(file: File, kind: UploadKind): Promise<ReadFile> {
  const isExcel = /\.xlsx?$/i.test(file.name);
  if (kind === 'raw_csv') {
    if (isExcel || !/\.csv$/i.test(file.name)) throw new FileProblem(`${file.name} isn't a .csv file. Pick Transactions (.csv) from Advance Fleet Card.`);
    return { kind: 'csv', fileText: await file.text() };
  }
  if (!isExcel) throw new FileProblem(`${file.name} isn't an Excel file. Pick the ${kind === 'statement_details' ? 'Statement details' : 'Statement summary'} file from the JAA email.`);
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = wb.SheetNames[0] || '';
  const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' }) as unknown[][];
  const isSummary = isJaaStatementSummarySheet(sheetName, matrix);
  if (kind === 'statement_summary') {
    if (!isSummary) {
      throw new FileProblem(
        isJaaStatementDetailsSheet(sheetName, matrix)
          ? 'This file is the Statement details. Pick Statement details instead.'
          : 'This isn\'t a JAA Statement summary. Use StatementSummary.xls from the JAA email.',
      );
    }
    const sm = parseJaaStatementSummary(matrix);
    await fleetCustomerOpsApi.saveJaaStatement({
      companyCode: sm.companyCode,
      invoiceNo: sm.invoiceNo,
      periodStart: sm.periodStart,
      periodEnd: sm.periodEnd,
      summary: { ...sm, fileName: file.name },
    });
    return { kind: 'summary_saved', message: `Statement summary saved: closing balance ${money(sm.closingBalance ?? 0)}.` };
  }
  if (isSummary) throw new FileProblem('This file is the Statement summary. Pick Statement summary instead.');
  if (!isJaaStatementDetailsSheet(sheetName, matrix)) {
    throw new FileProblem("This isn't a JAA Statement details file. Use StatementDetails.xls from the JAA email.");
  }
  const details = jaaStatementDetailsToRawRows(matrix);
  const rows = details.rows.map((r) => ({ COMPANY_CODE: details.companyCode, ...r }));
  return {
    kind: 'csv',
    fileText: rowsToRawCsv(rows),
    statement: {
      companyCode: details.companyCode,
      invoiceNo: details.invoiceNo,
      periodStart: details.periodStart,
      periodEnd: details.periodEnd,
      details: {
        fileName: file.name,
        fuelTotal: details.statementTotals.fuel ?? details.cards.reduce((s, c) => s + c.fuelAmount, 0),
        feesTotal: details.cards.reduce((s, c) => s + c.jaaFee, 0),
        paymentsTotal: details.paymentsTotal,
        netCharge: details.statementTotals.netCharge ?? null,
        litres: details.statementTotals.litres ?? null,
        cards: details.cards,
      },
    },
  };
}

/** After Statement details saved: keep its month on Roam's JAA account, as the old upload did. */
export async function saveDetailsStatement(statement: Record<string, unknown>) {
  await fleetCustomerOpsApi.saveJaaStatement(statement);
}

/**
 * Link newly saved gas-card lines to drivers' fuel logs (same matcher and server step as before).
 * Lines in a closed week are not linked; they come back as "waiting in week recon".
 */
export async function matchToDriverLogs(saved: Array<Record<string, unknown>>): Promise<LateLine[]> {
  const scope = saved.filter((e) => isJaaStatementLedgerRow(e as never));
  if (!scope.length) return [];
  const [all, inventory] = await Promise.all([
    fleetCustomerOpsApi.getFuelEntriesForJaaMatch(5000),
    fleetCustomerOpsApi.getFuelCards().catch(() => []),
  ]);
  const { pairs } = buildJaaMatchUpdates(scope as never[], all as never[], inventory as never);
  const toApply = pairs.filter(
    (p: { status: string; notes?: string; statementEntry?: unknown; driverEntry?: unknown }) =>
      (p.status === 'matched' || p.status === 'amount_mismatch') && p.notes !== 'Already linked' && p.statementEntry && p.driverEntry,
  );
  if (!toApply.length) return [];
  const applied = await fleetCustomerOpsApi.applyJaaFuelMatches(toApply);
  const byId = new Map(scope.map((e) => [String(e.id), e]));
  return (applied.results || [])
    .filter((r) => r.ok === false && r.code === 'week_sealed' && r.statementId)
    .map((r) => {
      const e = byId.get(String(r.statementId)) || {};
      return { organizationId: String(e.organizationId || ''), date: String(e.date || ''), amount: Number(e.amount) || 0 };
    });
}
