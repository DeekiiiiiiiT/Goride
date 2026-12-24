import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./stationChecksTestcopy";

/** Pretend JAA Fuel Prices files for the LOCAL TEST COPY (docs/plans/dominion-jaa.md §15), laid out like the real one. */
type Row = { company: string; station: string; address: string; parish: string; fuel: string; price: number; date: string };

export const jaaDay = (ago = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(new Date(Date.now() - ago * 86_400_000));

/** One file's rows. `tag` keeps this run's stations apart from an earlier run's; `bump` makes it another file. */
export function report(tag: string, bump = 0): Row[] {
  const rows: Row[] = [];
  const add = (company: string, name: string, address: string, parish: string, prices: Record<string, number | [number, number]>) => {
    for (const [fuel, p] of Object.entries(prices)) {
      const [price, ago] = Array.isArray(p) ? p : [p, 0];
      rows.push({ company, station: `${tag} ${name}`, address, parish, fuel, price: Math.round((price + bump) * 100) / 100, date: jaaDay(ago) });
    }
  };
  add("TOTAL JAMAICA", "TOTAL SPANISH TOWN", "77 OLD HARBOUR ROAD, SPANISH TOWN", "St. Catherine", { "E10 - 87": 200.1, "E10 - 90": 210.2, Diesel: [205.3, 8], "OCTANE 93": 230.4 });
  add("TOTAL JAMAICA", "KEW ONE LIMITED", "22-24 KEW ROAD", "Kingston & St. Andrew", { "E10 - 87": 201 });
  add("TOTAL JAMAICA", "KEW TWO LIMITED", "22-24 KEW ROAD", "Kingston & St. Andrew", { "E10 - 87": 202 });
  add("TOTAL JAMAICA", "TOTAL GILMOUR DRIVE", "GILMOUR DRIVE", "Kingston & St. Andrew", { "E10 - 87": 220, "E10 - 90": 215 });
  add("RUBIS", "NOWHERE SERVICE CENTRE", "5 NOWHERE LANE", "Portland", { "E10 - 87": 199, "E10 - 90": 209 });
  add("INDEPENDENT", "FAR AWAY HOLDINGS", "FAR AWAY MAIN ROAD, YALLAHS", "St. Thomas", { "E10 - 87": 198, ULSD: 212 });
  for (let i = 1; i <= 50; i++) add("INDEPENDENT", `BULK ${String(i).padStart(2, "0")}`, `BULK DISTRICT ${i}`, "St. Mary", { "E10 - 87": 190 + i / 10 });
  return rows;
}

/** The file as JAA writes it: padded words, the address on separate lines, month first. */
export function reportCsv(rows: Row[]): string {
  const head = "region_name,market_company_name,fuel_vendor_name,address,fuel_type_name,fuel_price,fuel_price_date,fuel_vendor_avg_price,report_avg_price";
  return [head, ...rows.map((r) => {
    const [y, m, d] = r.date.split("-");
    return [r.parish.padEnd(15), r.company.padEnd(40), r.station.padEnd(40), `"${r.address.split(", ").map((l) => l.padEnd(35)).join("\r\n")}\r\n"`, r.fuel, r.price.toFixed(4), `${m}/${d}/${y} 00:00:00`, "1.0000", "1.0000"].join(",");
  })].join("\r\n") + "\r\n";
}
export const reportFile = (rows: Row[], name = "Fuel Prices.csv") => ({ name, mimeType: "text/csv", buffer: Buffer.from(reportCsv(rows)) });
/** Straight into the database, as if staff had saved this file. */
export function saveReport(rows: Row[]) {
  const json = JSON.stringify(rows.map(({ date, price, ...r }) => ({ ...r, price: String(price), price_date: date })));
  return sql(`select places.jaa_import_report($j$${json}$j$::jsonb, 'Fuel Prices.csv', 'testcopy', true)->>'outcome';`);
}

/** Fake stations back, every earlier answer undone (an unanswered station that left JAA's list no longer shows). */
export function resetJaa() {
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_jaa.sql"), "utf8"));
  undoAll();
  sql("delete from places.jaa_site; delete from places.jaa_batch;");
  sql("delete from places.jaa_pull_run; select places.jaa_login_forget('testcopy'); update places.jaa_pull set schedule_on = false, days = '{0,1,2,3,4,5,6}', at_time = '07:00', skip_fuels = '{}', skip_parishes = '{}', skip_companies = '{}', tell_failed = true; select private.jaa_schedule();");
  sql("delete from places.place where name like 'TC JAA Added%';");
  // Pretend parishes left by the price checks (stationChecksTestcopy.ts): without a map, Jamaica's box decides a pin.
  sql("delete from geo.boundaries where admin_level = 1 and current_version_id is null and pcode in ('JM14', 'JM12');");
}
export const undoAll = () => sql("select places.jaa_decide(id, 'undo', null, null, null, 'testcopy') from places.jaa_site where place_id is not null or skipped_reason is not null;");

/** Everything of ours as one fingerprint: must never change because of JAA. */
export const ours = () =>
  sql(`select md5(concat_ws('|',
    (select string_agg(t::text, ',' order by t.id) from places.place t),
    (select string_agg(t::text, ',' order by t.id::text) from places.place_facility t),
    (select string_agg(t::text, ',' order by t.id::text) from places.place_alias t),
    (select string_agg(t::text, ',' order by t.station_id, t.grade) from places.price_current t),
    (select string_agg(t::text, ',' order by t::text) from places.published_fuel_price t),
    (select string_agg(t::text, ',' order by t::text) from places.fleet_price_report t),
    (select string_agg(t::text, ',' order by t::text) from places.plug_price_report t),
    (select string_agg(t::text, ',' order by t::text) from places.price_reporter t),
    (select string_agg(t::text, ',' order by t.id) from places.public_place t)))`);
export { sql };
