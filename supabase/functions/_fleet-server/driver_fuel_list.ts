/**
 * The fuel list a driver's phone reads. A gas card fill has two rows: the driver's own log and the charge from the card
 * company. A driver sees each fill once, as Fleet shows it: a charge only while no log answers it, never fees or refusals.
 */
import { isJaaStatementLedgerRow } from "../../../packages/roam-shared/src/fuel/jaaStatementLedger.ts";
import { isUnlinkedCardCharge } from "../../../packages/roam-shared/src/fuel/jaaUnlinkedCardCharge.ts";

export function driverFuelRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.filter((row) => !isJaaStatementLedgerRow(row) || isUnlinkedCardCharge(row));
}
