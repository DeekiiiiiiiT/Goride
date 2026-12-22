import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./stationChecksTestcopy";

/** Dominion Fuel S4 on the LOCAL TEST COPY only: put the fake "TC S4" prices back (supabase/seeds/testcopy_prices.sql). */
export function resetPrices(): void {
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_prices.sql"), "utf8"));
}

/** The status of a fake fleet report, by its fake fill id (tc-s4-…). */
export function reportStatus(entry: string): string {
  return sql(`select k.status from places.price_report_check k join places.fleet_price_report f on f.id = k.report_id and k.source = 'fleet' where f.fuel_entry_id = '${entry}'`);
}

export { sql };
