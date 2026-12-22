import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_SLOT } from "./testcopySlot";

/**
 * Station checks (Dominion Fuel S1) on the LOCAL TEST COPY only: put the three fake held fills back
 * (supabase/seeds/testcopy_station_checks.sql), then run the same backfill job live uses.
 * Talks only to the chosen slot's local Docker database and API (TESTCOPY_SLOT, default a). Never live.
 */
const DB = TESTCOPY_DB_CONTAINER;
const EDGE = TESTCOPY_SLOT === "a" ? "supabase_edge_runtime_Goride" : `supabase_edge_runtime_Goride_${TESTCOPY_SLOT}`;
const env = { ...process.env, MSYS_NO_PATHCONV: "1" };

export function sql(query: string): string {
  return execFileSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tAq"], {
    input: query,
    env,
    encoding: "utf8",
  }).trim();
}

function cronSecret(): string {
  for (const name of ["FLEET_CRON_SECRET", "CRON_SECRET"]) {
    try {
      const v = execFileSync("docker", ["exec", EDGE, "printenv", name], { env, encoding: "utf8" }).trim();
      if (v) return v;
    } catch {
      /* next */
    }
  }
  throw new Error("The test copy's job secret is missing. Is the test copy running?");
}

export async function runJob(path: "station-check-backfill" | "station-check-release"): Promise<Record<string, unknown>> {
  const res = await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/fuel/${path}/run`, {
    method: "POST",
    headers: { "x-fleet-cron-secret": cronSecret(), "Content-Type": "application/json" },
    body: "{}",
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

export async function resetStationChecks(): Promise<void> {
  sql(`
    delete from places.station_check c
      where exists (select 1 from places.station_check_item i where i.check_id = c.id and i.ref_id like 'tc-fuel-held-%');
    -- Driver app suites leave fuel fills waiting: their checks go, and the fills are closed so the count stays exact.
    delete from places.station_check c
      where exists (select 1 from places.station_check_item i where i.check_id = c.id and i.source = 'fleet_fill' and i.ref_id not like 'tc-%');
    update fleet.transactions set status = 'Rejected', payload_json = payload_json || '{"status":"Rejected"}'::jsonb
      where status = 'Pending' and category in ('Fuel', 'Fuel Reimbursement') and id not like 'tc-%'
        and payload_json->'metadata' ? 'captureId';
    -- Other suites (Prices) leave price reports waiting on a station: their checks, and any empty check, go too.
    delete from places.station_check c
      where exists (select 1 from places.station_check_item i where i.check_id = c.id and i.source = 'price_report');
    delete from places.station_check c
      where not exists (select 1 from places.station_check_item i where i.check_id = c.id);
    -- The Prices fake data adds two parish names with no map shape; with them the "Pin inside Jamaica"
    -- rule thinks a parish map is loaded. Station checks run without a map (Jamaica's box).
    delete from geo.boundaries where admin_level = 1 and current_version_id is null and pcode in ('JM14', 'JM12');
    delete from places.place_facility where place_id in (select id from places.place where name like 'TC Added %');
    delete from places.place where name like 'TC Added %';
    delete from places.place_alias where place_id = 'tc-station-buds';
    update places.place set geofence_m = 150, lat = 17.9474, lng = -77.0712 where id = 'tc-station-buds';
    update places.place set status = 'pending', brand_id = null, pin_state = 'unchecked', verified_at = null, verified_by = null
      where id = 'tc-station-total';
    delete from fleet.transactions where id like 'tc-fuel-held-%';
  `);
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_station_checks.sql"), "utf8"));
  const r = await runJob("station-check-backfill");
  if (r.held !== 3) throw new Error(`Backfill held ${String(r.held)} fills, expected 3`);
}

export function checkIdFor(ref: string): string {
  return sql(`select check_id from places.station_check_item where ref_id = '${ref.replace(/'/g, "")}'`);
}

export function fill(ref: string): Record<string, unknown> {
  return JSON.parse(sql(`select payload_json from fleet.transactions where id = '${ref.replace(/'/g, "")}'`) || "{}");
}

/** Words that must never show in Dominion (plan Rule 8): the fake drivers, plates, amounts. */
export const CUSTOMER_WORDS = [/Andre Campbell/, /Keisha Brown/, /Devon Williams/, /4101TC|4102TC|4103TC/, /3,?500|4,?200|2,?800/, /Harbour Test Fleet/];
