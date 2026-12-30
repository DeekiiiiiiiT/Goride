/** Before a week closes: every fuel money event must point at the two accounts it moved money between. */
import type { CloseBlocker } from "../../../packages/finance-core/src/closeInvariants.ts";
import { readActiveEvents, type ReconEvent } from "../_shared/financeReconReads.ts";

/** Events of 0 move no money (every finished fuel week leaves one), so they need no accounts. */
export function fuelEventsMissingAccounts(events: ReconEvent[]): ReconEvent[] {
  return events.filter((e) =>
    e.event_type.startsWith("fuel_") &&
    Number(e.amount_minor) !== 0 &&
    (!e.debit_account_key || !e.credit_account_key)
  );
}

/** Null when the week's fuel is fine. A check that could not run also holds the week: it proves nothing. */
export async function fuelAccountsBlocker(
  supabase: Parameters<typeof readActiveEvents>[0],
  driverId: string,
  week: string,
): Promise<CloseBlocker | null> {
  const blocker = (missing: number, message: string): CloseBlocker => ({
    code: "FUEL_EVENT_MISSING_ACCOUNTS",
    severity: "block",
    driverId,
    week,
    persisted: missing,
    expected: 0,
    delta: missing,
    message,
  });
  try {
    const missing = fuelEventsMissingAccounts(await readActiveEvents(supabase, [driverId], week, week));
    if (!missing.length) return null;
    return blocker(missing.length, `${missing.length} fuel amount(s) this week are not in the books properly.`);
  } catch (e) {
    console.error("[week_close] fuel accounts check failed", driverId, week, e);
    return blocker(0, "Could not check this week's fuel in the books. Try again.");
  }
}
