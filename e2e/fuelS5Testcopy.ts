import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./stationChecksTestcopy";

/** Dominion Fuel S5 on the LOCAL TEST COPY only: put the fake "TC S5" programs and sync runs back (supabase/seeds/testcopy_fuel_s5.sql). */
export function resetFuelS5(): void {
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_fuel_s5.sql"), "utf8"));
}

export { sql };
