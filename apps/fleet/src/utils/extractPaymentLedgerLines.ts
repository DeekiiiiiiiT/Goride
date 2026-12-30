/**
 * Extract transaction-grain payment ledger lines from Uber `payments_transaction.csv` rows.
 */
import type { PaymentLedgerLine, PaymentLedgerLineKind } from '@roam/types/paymentLedgerLine';
import { isUberTripFareAdjustOrderDescription } from './uberTripFareAdjustOrder';

function toNum(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const s = String(val).replace(/[^0-9.-]/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

/** Lowercase and drop whitespace. Colons stay, so fare tails still line up. */
export function normalizeUberHeader(key: string): string {
  return key.toLowerCase().replace(/\s+/g, '');
}

export function uberRowCell(row: Record<string, unknown>, ...keys: string[]): unknown {
  const wanted = new Set(keys.map(normalizeUberHeader));
  for (const [key, value] of Object.entries(row)) {
    if (value == null || String(value).trim() === '') continue;
    if (wanted.has(normalizeUberHeader(key))) return value;
  }
  return undefined;
}

function cell(row: Record<string, unknown>, ...keys: string[]): unknown {
  return uberRowCell(row, ...keys);
}

/** The day printed on the row, as written (Jamaica day). Null when the file's date cannot be read. */
export function uberReportingDay(raw: unknown): string | null {
  const text = String(raw ?? '').trim();
  const iso = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  // Day first, the way the toll upload reads the same column.
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?!\d)/);
  if (dmy) {
    const [day, month] = Number(dmy[2]) > 12 ? [dmy[2], dmy[1]] : [dmy[1], dmy[2]];
    if (Number(day) < 1 || Number(day) > 31 || Number(month) < 1 || Number(month) > 12) return null;
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  const parsed = new Date(text);
  if (!text || isNaN(parsed.getTime())) return null;
  // The day as printed: the UTC form of an evening time is already the next day.
  const two = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${two(parsed.getMonth() + 1)}-${two(parsed.getDate())}`;
}

function parseReporting(row: Record<string, unknown>): { at: string; day?: string } {
  const raw = cell(row, 'vs reporting', 'vs Reporting');
  const day = uberReportingDay(raw);
  if (!day) return { at: new Date().toISOString() };
  const exact = new Date(String(raw));
  const sameDay = !isNaN(exact.getTime()) && /^\d{4}-/.test(String(raw).trim());
  return { at: sameDay ? exact.toISOString() : `${day}T12:00:00.000Z`, day };
}

const KNOWN_FARE_HEADERS = [
  'fare:fare',
  'fare:surge',
  'fare:wait time at pickup',
  'fare:time at stop',
  'fare:cancellation',
  'fare:airport surcharge',
  'fare:uberx priority',
  'fare:priority',
];

const KNOWN_FARE_TAILS = new Set(KNOWN_FARE_HEADERS.map(normalizeUberHeader));

/** Unmapped `Your earnings:Fare:*` dollars, so a new Uber column is not dropped. */
export function otherFareFromUberRow(row: Record<string, unknown>): number {
  let sum = 0;
  for (const [key, value] of Object.entries(row)) {
    const norm = normalizeUberHeader(key);
    if (!norm.includes('yourearnings:fare:')) continue;
    const tail = norm.slice(norm.indexOf('fare:'));
    if (KNOWN_FARE_TAILS.has(tail)) continue;
    sum += toNum(value);
  }
  return sum;
}

export function uberFareComponentGap(earningsGross: number, parts: number, sawComponent: boolean): number | null {
  if (!sawComponent || Math.abs(earningsGross) < 0.009) return null;
  const gap = Math.round((earningsGross - parts) * 100) / 100;
  return Math.abs(gap) > 0.05 ? gap : null;
}

function inferLineKind(description: string, fareBreakdown: PaymentLedgerLine['fareBreakdown']): PaymentLedgerLineKind {
  const d = description.toLowerCase();
  const tipOnly = fareBreakdown.tip > 0
    && fareBreakdown.base === 0
    && fareBreakdown.surge === 0
    && fareBreakdown.cancellation === 0
    && (fareBreakdown.priority ?? 0) === 0
    && (fareBreakdown.timeAtStop ?? 0) === 0;
  if (d.includes('so.payout') || d.includes('payout')) return 'payout';
  if (tipOnly) return 'tip';
  if (isUberTripFareAdjustOrderDescription(description)) return 'prior_period_adjustment';
  if (d.startsWith('support adjustment')) return 'toll_refund';
  if (d.includes('cancellation')) return 'cancellation';
  if (Math.abs(fareBreakdown.tollRefund) > 0) return 'toll_refund';
  return 'fare_earning';
}

export interface ExtractPaymentLineContext {
  batchId?: string;
  /** Is this trip itself in the upload (its trip row or its own payment), not only a correction to it? */
  tripInUpload?: (tripId: string) => boolean;
}

export function extractPaymentLedgerLineFromUberRow(
  row: Record<string, unknown>,
  ctx: ExtractPaymentLineContext = {},
): PaymentLedgerLine | null {
  const transactionUuid = String(cell(row, 'transaction UUID', 'transaction uuid') || '').trim();
  const tripUuid = String(cell(row, 'Trip UUID', 'trip uuid') || '').trim() || undefined;
  const driverId = String(cell(row, 'Driver UUID', 'driver uuid') || '').trim() || undefined;
  const description = String(cell(row, 'Description') || '').trim() || 'Unknown';
  const orgName = String(cell(row, 'Organization name', 'Organization Name') || '').trim() || undefined;
  const orgAlias = String(cell(row, 'Org alias', 'Org Alias') || '').trim() || undefined;

  const paidToYou = toNum(cell(row, 'Paid to you', 'Paid To You'));
  const earningsGross = toNum(
    cell(row, 'Paid to you : Your earnings', 'Paid to you:Your earnings'),
  );
  const cashCollected = toNum(
    cell(
      row,
      'Paid to you : Trip balance : Payouts : Cash Collected',
      'Paid to you:Trip balance:Payouts:Cash Collected',
      'Cash Collected',
    ),
  );
  const bankTransferred = toNum(
    cell(
      row,
      'Paid to you:Trip balance:Payouts:Transferred To Bank Account',
      'Paid to you : Trip balance : Payouts : Transferred To Bank Account',
    ),
  );

  const fareBreakdown = {
    base: toNum(cell(row, 'Paid to you:Your earnings:Fare:Fare', 'Paid to you : Your earnings : Fare:Fare')),
    surge: toNum(cell(row, 'Paid to you:Your earnings:Fare:Surge', 'Paid to you : Your earnings : Fare:Surge')),
    waitPickup: toNum(
      cell(row, 'Paid to you:Your earnings:Fare:Wait Time at Pickup', 'Paid to you : Your earnings : Fare:Wait Time at Pickup'),
    ),
    timeAtStop: toNum(cell(row, 'Paid to you:Your earnings:Fare:Time at Stop', 'Paid to you : Your earnings : Fare:Time at Stop')),
    cancellation: toNum(
      cell(row, 'Paid to you:Your earnings:Fare:Cancellation', 'Paid to you : Your earnings : Fare:Cancellation'),
    ),
    priority: toNum(
      cell(
        row,
        'Paid to you:Your earnings:Fare:UberX Priority',
        'Paid to you : Your earnings : Fare:UberX Priority',
        'Paid to you:Your earnings:Fare:Priority',
      ),
    ),
    other: otherFareFromUberRow(row),
    taxes: toNum(cell(row, 'Paid to you:Your earnings:Taxes', 'Paid to you : Your earnings : Taxes')),
    tip: toNum(cell(row, 'Paid to you:Your earnings:Tip', 'Paid to you : Your earnings : Tip')),
    tollRefund: toNum(cell(row, 'Paid to you:Trip balance:Refunds:Toll', 'Paid to you : Trip balance : Refunds : Toll')),
    airportFees: toNum(
      cell(row, 'Paid to you:Your earnings:Fare:Airport Surcharge', 'Paid to you : Your earnings : Fare:Airport Surcharge'),
    ),
  };

  const componentSum = fareBreakdown.base + fareBreakdown.surge + fareBreakdown.waitPickup
    + fareBreakdown.timeAtStop + fareBreakdown.cancellation + (fareBreakdown.priority ?? 0)
    + (fareBreakdown.other ?? 0) + fareBreakdown.taxes + fareBreakdown.tip + (fareBreakdown.airportFees ?? 0);
  const sawComponent = Object.values(fareBreakdown).some((v) => Math.abs(Number(v) || 0) > 1e-9);
  const gap = uberFareComponentGap(earningsGross, componentSum, sawComponent);
  if (gap != null) {
    throw new Error(`Uber fare components do not add up to Your earnings (difference ${gap}).`);
  }

  const hasMoney =
    Math.abs(paidToYou) > 1e-9 ||
    Math.abs(earningsGross) > 1e-9 ||
    Math.abs(cashCollected) > 1e-9 ||
    Math.abs(bankTransferred) > 1e-9 ||
    sawComponent;

  if (!hasMoney && !description) return null;

  const lineKind = inferLineKind(description, fareBreakdown);
  const id = transactionUuid || `gen-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const correctsTrip = Boolean(tripUuid) && isUberTripFareAdjustOrderDescription(description);
  // A correction can count in pay, so without Uber's own id it needs the same key on every upload.
  const correctionKey = [tripUuid, cell(row, 'vs reporting', 'vs Reporting'), paidToYou, earningsGross, cashCollected]
    .map((v) => String(v ?? '').trim().toLowerCase())
    .join('|');
  const idempotencyKey = transactionUuid
    ? `uber_tx:${transactionUuid.toLowerCase()}`
    : correctsTrip
      ? `uber_fix:${correctionKey}`
      : `uber_row:${ctx.batchId || 'batch'}:${id}`;

  let paymentMethod: PaymentLedgerLine['paymentMethod'];
  if (Math.abs(cashCollected) > 0.0001) paymentMethod = 'Cash';
  else if (Math.abs(bankTransferred) > 0.0001) paymentMethod = 'Digital (card/Bank)';

  const reporting = parseReporting(row);
  const firstName = String(cell(row, 'Driver first name', 'Driver First Name') || '').trim();
  const lastName = String(cell(row, 'Driver last name', 'Driver Last Name') || '').trim();

  return {
    id,
    platform: 'Uber',
    tripId: tripUuid,
    driverId,
    driverFirstName: firstName || undefined,
    driverLastName: lastName || undefined,
    description,
    reportingAt: reporting.at,
    reportingDay: reporting.day,
    tripInUpload: correctsTrip && ctx.tripInUpload ? ctx.tripInUpload(tripUuid!) : undefined,
    paidToYou,
    earningsGross,
    cashCollected,
    bankTransferred,
    fareBreakdown,
    organizationName: orgName,
    organizationAlias: orgAlias,
    batchId: ctx.batchId,
    sourceType: 'uber_import',
    lineKind,
    idempotencyKey,
    externalTransactionId: transactionUuid || undefined,
    paymentMethod,
    currency: 'JMD',
    createdAt: new Date().toISOString(),
  };
}

export function applyPaymentLineRollupsToTrips<T extends Record<string, unknown>>(
  trips: T[],
  lines: PaymentLedgerLine[],
): T[] {
  const byTrip = new Map<string, PaymentLedgerLine[]>();
  for (const line of lines) {
    if (!line.tripId) continue;
    const key = line.tripId.toLowerCase();
    const arr = byTrip.get(key) || [];
    arr.push(line);
    byTrip.set(key, arr);
  }

  return trips.map((trip) => {
    const id = String(trip.id || '').toLowerCase();
    const tripLines = byTrip.get(id);
    if (!tripLines?.length) return trip;

    let paidToYouNet = 0;
    let bankTransferred = 0;
    let cancellationFare = 0;
    let reportingAt = '';
    const externalTransactionIds: string[] = [];

    for (const line of tripLines) {
      paidToYouNet += line.paidToYou;
      bankTransferred += line.bankTransferred;
      cancellationFare += line.fareBreakdown.cancellation;
      if (line.reportingAt && (!reportingAt || line.reportingAt > reportingAt)) {
        reportingAt = line.reportingAt;
      }
      if (line.externalTransactionId) externalTransactionIds.push(line.externalTransactionId);
    }

    const transactionTypes = [...new Set(tripLines.map((l) => l.description))].join(', ');

    return {
      ...trip,
      paidToYouNet,
      bankTransferred,
      cancellationFare,
      reportingAt: reportingAt || trip.reportingAt,
      paymentRowCount: tripLines.length,
      externalTransactionIds,
      transactionType: transactionTypes || trip.transactionType,
      paymentLineRollupMatch: trip.amount != null
        ? Math.abs(paidToYouNet - Number(trip.amount)) <= 0.05
        : true,
    };
  });
}
