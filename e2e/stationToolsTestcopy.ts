import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./stationChecksTestcopy";

/** Dominion Fuel S3 on the LOCAL TEST COPY only: put the fake "TC S3" stations back (supabase/seeds/testcopy_station_tools.sql). */
export function resetStationTools(): void {
  sql("delete from places.place where name like 'TC S3 Added%';");
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_station_tools.sql"), "utf8"));
}

export { sql };
