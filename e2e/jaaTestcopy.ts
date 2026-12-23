import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./stationChecksTestcopy";

/**
 * A pretend JAA page for the LOCAL TEST COPY (docs/plans/dominion-jaa.md §10). The test copy's server reads
 * http://host.docker.internal:54990 instead of the real page, so the real one is never called.
 */
export type Mode = "ok" | "blocked" | "changed" | "mixed" | "short" | "down";
type Row = { id: string; company_name: string; station_name: string; address: string; region_name: string; fuel_type: string; fuel_price: string; price_date: string; batch_id: string; created_at: string };

export const jaaDay = (ago = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(new Date(Date.now() - ago * 86_400_000));

/** One upload. `tag` keeps this run's stations apart from an earlier run's. */
export function upload(tag: string, batch: string, extra: { rename?: boolean } = {}): Row[] {
  const rows: Row[] = [];
  const add = (company: string, name: string, address: string, parish: string, prices: Record<string, number | [number, number]>) => {
    for (const [fuel, p] of Object.entries(prices)) {
      const [price, ago] = Array.isArray(p) ? p : [p, 0];
      rows.push({ id: `${batch}-${rows.length}`, company_name: company, station_name: `${tag} ${name}`, address, region_name: parish, fuel_type: fuel, fuel_price: String(price), price_date: jaaDay(ago), batch_id: batch, created_at: `${jaaDay()} 05:22:51` });
    }
  };
  add("TOTAL JAMAICA", "TOTAL SPANISH TOWN", extra.rename ? "77 OLD HARBOUR ROAD  , SPANISH TOWN P.O." : "77 OLD HARBOUR ROAD, SPANISH TOWN", "St. Catherine", { "E10 - 87": 200.1, "E10 - 90": 210.2, Diesel: [205.3, 8], "OCTANE 93": 230.4 });
  add("TOTAL JAMAICA", "KEW ONE LIMITED", "22-24 KEW ROAD", "Kingston & St. Andrew", { "E10 - 87": 201 });
  add("TOTAL JAMAICA", "KEW TWO LIMITED", "22-24 KEW ROAD", "Kingston & St. Andrew", { "E10 - 87": 202 });
  add("TOTAL JAMAICA", "TOTAL GILMOUR DRIVE", "GILMOUR DRIVE", "Kingston & St. Andrew", { "E10 - 87": 220, "E10 - 90": 215 });
  add("RUBIS", "NOWHERE SERVICE CENTRE", "5 NOWHERE LANE", "Portland", { "E10 - 87": 199, "E10 - 90": 209 });
  add("INDEPENDENT", "FAR AWAY HOLDINGS", "FAR AWAY MAIN ROAD, YALLAHS", "St. Thomas", { "E10 - 87": 198, ULSD: 212 });
  for (let i = 1; i <= 50; i++) add("INDEPENDENT", `BULK ${String(i).padStart(2, "0")}`, `BULK DISTRICT ${i}`, "St. Mary", { "E10 - 87": 190 + i / 10 });
  return rows;
}

export class FakeJaa {
  mode: Mode = "ok";
  rows: Row[] = [];
  asked = 0;
  agents = new Set<string>();
  private server: Server | null = null;

  async start() {
    this.server = createServer((req, res) => {
      this.asked++;
      this.agents.add(String(req.headers["user-agent"]));
      if (this.mode === "down") return void res.writeHead(500).end();
      if (this.mode === "blocked") return void res.writeHead(403).end();
      if (req.method === "GET") return void res.writeHead(200, { "Content-Type": "text/html" }).end(this.mode === "changed" ? "<html>new site</html>" : '<script>var jaaFuel = {"ajax":"x","nonce":"abc123"};</script>');
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const q = new URLSearchParams(body);
        const all = this.rows.filter((r) => r.fuel_type === q.get("fuel_type"));
        const at = Number(q.get("offset"));
        let part = all.slice(at, at + Number(q.get("per_page")));
        if (this.mode === "mixed" && q.get("per_page") !== "1") part = part.map((r, i) => (i ? r : { ...r, batch_id: "another" }));
        if (this.mode === "short" && q.get("per_page") !== "1") part = part.slice(0, -1);
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ success: true, data: { rows: part, total: all.length } }));
      });
    });
    await new Promise<void>((ok, no) => this.server!.once("error", no).listen(54990, "0.0.0.0", ok));
  }
  stop() {
    this.server?.closeAllConnections();
    return new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}

/** Fake stations back, every earlier answer undone (an unanswered station that left JAA's list no longer shows). */
export function resetJaa() {
  sql(readFileSync(join(__dirname, "..", "supabase", "seeds", "testcopy_jaa.sql"), "utf8"));
  undoAll();
  sql("delete from places.place where name like 'TC JAA Added%';");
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
